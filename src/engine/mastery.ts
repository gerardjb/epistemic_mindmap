import {
  sanitizePrerequisiteEdges,
  type CandidateNode,
  type CartographerDiff,
  type ChallengeFormat,
  type ChatMessage,
  type KnowledgeEdge,
  type KnowledgeGraph,
  type KnowledgeNode,
  type PracticeAttemptSummary,
  type PracticeFluency,
  type ProficiencyState,
} from '../schema';

export const RETENTION_REVIEW_THRESHOLD = 0.8;
export const MASTERY_THRESHOLD = 0.8;
export const NON_CAUSAL_SCORE_CAP = 0.79;
export const MIN_CAUSAL_LEARNER_CHARS = 15;
export const HIGH_RETENTION_DAMPING_THRESHOLD = 0.95;
export const MCQ_MAX_STABILITY_DAYS = 7;
export const DRILL_MAX_STABILITY_DAYS = 21;

// Standard FSRS power-law forgetting curve constants:
// R(t, S) = (1 + F * (t / S))^(-C), yielding R(S, S) = 0.90.
const FSRS_FACTOR = 19 / 81;
const FSRS_DECAY = 0.5;
const MS_PER_DAY = 86_400_000;

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function roundTo(value: number, decimals = 4): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Pure FSRS retention probability R(t, S) in [0, 1].
 * Returns 0 when a node has never been reviewed or has non-positive stability.
 */
export function computeRetentionProbability(
  proficiency: ProficiencyState,
  now: Date = new Date(),
): number {
  if (!proficiency.lastReviewed || proficiency.stabilityDays <= 0) {
    return 0;
  }

  const reviewedAtMs = Date.parse(proficiency.lastReviewed);
  if (Number.isNaN(reviewedAtMs)) {
    return 0;
  }

  const elapsedDays = Math.max(0, (now.getTime() - reviewedAtMs) / MS_PER_DAY);
  if (elapsedDays === 0) {
    return 1;
  }

  const retention = Math.pow(1 + FSRS_FACTOR * (elapsedDays / proficiency.stabilityDays), -FSRS_DECAY);
  return roundTo(clamp01(retention), 4);
}

export function needsReview(node: KnowledgeNode, now: Date = new Date()): boolean {
  if (node.status !== 'VISITED') {
    return false;
  }
  return computeRetentionProbability(node.proficiency, now) < RETENTION_REVIEW_THRESHOLD;
}

export function isMastered(node: KnowledgeNode): boolean {
  return (
    node.status === 'VISITED' &&
    node.proficiency.hasCausalExplanation &&
    node.proficiency.score >= MASTERY_THRESHOLD
  );
}

const SCORE_DELTA_BY_QUALITY: Record<1 | 2 | 3 | 4, number> = {
  1: -0.12,
  2: 0.06,
  3: 0.18,
  4: 0.28,
};

function computeNextStabilityDays(
  currentStabilityDays: number,
  quality: 1 | 2 | 3 | 4,
  retentionAtReview: number,
  format: ChallengeFormat = 'socratic',
  hasPriorCausal = false,
  fluencyPassed = quality >= 3,
): number {
  // Retrieving a concept closer to the forgetting boundary strengthens stability more
  // (classic spacing effect).
  const spacingBonus = 1 + (1 - clamp01(retentionAtReview)) * 0.5;

  if (quality === 1) {
    return roundTo(Math.max(1, currentStabilityDays > 0 ? currentStabilityDays * 0.55 : 1), 2);
  }

  // High-retention same-day damping guard: prevents rapid-fire repeats within minutes
  // from compounding stability while preserving gentle positive drift on multi-day reviews.
  if (retentionAtReview > HIGH_RETENTION_DAMPING_THRESHOLD && currentStabilityDays > 0) {
    if (format === 'mcq' || format === 'drill') {
      return roundTo(currentStabilityDays, 2);
    }

    const rawNext =
      quality === 2
        ? Math.max(2, currentStabilityDays * 1.05)
        : quality === 3
          ? Math.min(365, Math.max(4, currentStabilityDays * 1.45 * spacingBonus))
          : Math.min(365, Math.max(7, currentStabilityDays * 1.85 * spacingBonus));
    const dampingWeight =
      0.15 * ((1 - clamp01(retentionAtReview)) / (1 - HIGH_RETENTION_DAMPING_THRESHOLD));
    return roundTo(
      currentStabilityDays + Math.max(0, rawNext - currentStabilityDays) * dampingWeight,
      2,
    );
  }

  if (format === 'mcq') {
    if (currentStabilityDays === 0) {
      return fluencyPassed ? 2 : 1.5;
    }
    if (currentStabilityDays >= MCQ_MAX_STABILITY_DAYS) {
      return roundTo(currentStabilityDays, 2);
    }
    return roundTo(
      Math.min(MCQ_MAX_STABILITY_DAYS, currentStabilityDays * (fluencyPassed ? 1.12 : 1.05)),
      2,
    );
  }

  if (format === 'drill') {
    // Allow acing a procedural drill to rescue retention on already-mastered decayed nodes.
    if (hasPriorCausal && retentionAtReview < RETENTION_REVIEW_THRESHOLD && fluencyPassed) {
      return roundTo(
        Math.min(365, Math.max(currentStabilityDays, currentStabilityDays * 1.25)),
        2,
      );
    }
    if (currentStabilityDays === 0) {
      return fluencyPassed ? 3.5 : 2;
    }
    if (currentStabilityDays >= DRILL_MAX_STABILITY_DAYS) {
      return roundTo(currentStabilityDays, 2);
    }
    return roundTo(
      Math.min(DRILL_MAX_STABILITY_DAYS, currentStabilityDays * (fluencyPassed ? 1.25 : 1.08)),
      2,
    );
  }

  if (quality === 2) {
    return roundTo(Math.max(2, currentStabilityDays > 0 ? currentStabilityDays * 1.05 : 2), 2);
  }
  if (quality === 3) {
    const base = currentStabilityDays > 0 ? currentStabilityDays * 1.45 * spacingBonus : 5;
    return roundTo(Math.min(365, Math.max(4, base)), 2);
  }
  // quality === 4
  const base = currentStabilityDays > 0 ? currentStabilityDays * 1.85 * spacingBonus : 8;
  return roundTo(Math.min(365, Math.max(7, base)), 2);
}

/**
 * Pure deterministic floor guarding against empty or trivial Socratic transcripts bypassing the
 * Mastery Gate (e.g., via Cartographer hallucination or prompt injection).
 * Skipped for `mcq` and `drill` practice formats so short numeric answers are graded deterministically.
 */
export function enforceTranscriptMasteryFloor(
  diff: CartographerDiff,
  messages: readonly ChatMessage[],
  format: ChallengeFormat = 'socratic',
): CartographerDiff {
  if (format !== 'socratic') {
    return diff;
  }

  const learnerMessages = messages.filter((m) => m.role === 'user');
  const totalNonWhitespaceChars = learnerMessages.reduce(
    (sum, msg) => sum + msg.content.replace(/\s+/g, '').length,
    0,
  );

  if (learnerMessages.length === 0 || totalNonWhitespaceChars < MIN_CAUSAL_LEARNER_CHARS) {
    return {
      ...diff,
      reasoningQuality: Math.min(diff.reasoningQuality, 2) as 1 | 2 | 3 | 4,
      demonstratedCausalReasoning: false,
    };
  }

  return diff;
}

export type ApplyCartographerDiffOptions = {
  format?: ChallengeFormat;
  practiceSummary?: PracticeAttemptSummary;
};

/**
 * Deterministically applies structured Cartographer rubric signals to a KnowledgeNode.
 * Enforces the Mastery Gate: proficiency.score CANNOT cross 0.80 without at least one
 * Socratic free-text causal explanation (`format === 'socratic' && demonstratedCausalReasoning && !usedMultipleChoiceOnly && reasoningQuality >= 3`).
 */
export function applyCartographerDiff(
  node: KnowledgeNode,
  diff: CartographerDiff,
  now: Date = new Date(),
  options?: ApplyCartographerDiffOptions,
): KnowledgeNode {
  if (diff.targetNodeId !== node.id) {
    throw new Error(
      `CartographerDiff targetNodeId "${diff.targetNodeId}" does not match node "${node.id}"`,
    );
  }

  const format: ChallengeFormat = options?.format ?? 'socratic';
  const practiceSummary = options?.practiceSummary;
  const fluencyPassed = practiceSummary?.fluencyPassed ?? diff.reasoningQuality >= 3;
  const retentionBefore = computeRetentionProbability(node.proficiency, now);
  const earnedCausalCredit =
    format === 'socratic' &&
    diff.demonstratedCausalReasoning &&
    !diff.usedMultipleChoiceOnly &&
    diff.reasoningQuality >= 3;
  const hasCausalExplanation = node.proficiency.hasCausalExplanation || earnedCausalCredit;

  let nextScore: number;
  if (format === 'mcq') {
    const baseScore = node.status === 'UNVISITED' ? 0.2 : node.proficiency.score;
    const delta = diff.reasoningQuality === 1 ? -0.05 : fluencyPassed ? 0.08 : 0.04;
    nextScore = clamp01(baseScore + delta);
    if (node.proficiency.hasCausalExplanation && diff.reasoningQuality >= 2) {
      nextScore = Math.min(nextScore, node.proficiency.score);
    }
  } else if (format === 'drill') {
    const baseScore = node.status === 'UNVISITED' ? 0.25 : node.proficiency.score;
    const delta = diff.reasoningQuality === 1 ? -0.08 : fluencyPassed ? 0.14 : 0.06;
    nextScore = clamp01(baseScore + delta);
    if (node.proficiency.hasCausalExplanation && diff.reasoningQuality >= 2) {
      nextScore = Math.min(nextScore, node.proficiency.score);
    }
  } else {
    // Baseline for newly visited nodes starts from 0.25 on initial illumination so quality 3/4
    // moves a frontier node smoothly into working knowledge without instant mastery.
    const baseScore = node.status === 'UNVISITED' ? 0.25 : node.proficiency.score;
    nextScore = clamp01(baseScore + SCORE_DELTA_BY_QUALITY[diff.reasoningQuality]);
  }

  if (!hasCausalExplanation) {
    nextScore = Math.min(nextScore, NON_CAUSAL_SCORE_CAP);
  }

  const nextStabilityDays = computeNextStabilityDays(
    node.proficiency.stabilityDays,
    diff.reasoningQuality,
    retentionBefore,
    format,
    node.proficiency.hasCausalExplanation,
    fluencyPassed,
  );

  let nextPracticeFluency: PracticeFluency | undefined = node.proficiency.practiceFluency;
  if (format === 'mcq' || format === 'drill') {
    const prev = node.proficiency.practiceFluency;
    const runStreak = practiceSummary?.bestStreak ?? 0;
    nextPracticeFluency = {
      mcqPassed: Boolean(prev?.mcqPassed) || (format === 'mcq' && fluencyPassed),
      drillPassed: Boolean(prev?.drillPassed) || (format === 'drill' && fluencyPassed),
      bestStreak: Math.max(prev?.bestStreak ?? 0, runStreak),
      lastPracticedAt: now.toISOString(),
    };
  }

  const resolvedSet = new Set(diff.resolvedMisconceptions.map((m) => m.trim().toLowerCase()));
  const retainedMisconceptions = node.misconceptions.filter(
    (m) => !resolvedSet.has(m.trim().toLowerCase()),
  );
  const mergedMisconceptions = [...retainedMisconceptions];
  for (const detected of diff.misconceptionsDetected) {
    const normalized = detected.trim();
    if (
      normalized.length > 0 &&
      !mergedMisconceptions.some((existing) => existing.toLowerCase() === normalized.toLowerCase())
    ) {
      mergedMisconceptions.push(normalized);
    }
  }

  return {
    ...node,
    status: 'VISITED',
    proficiency: {
      score: roundTo(nextScore, 4),
      stabilityDays: nextStabilityDays,
      lastReviewed: now.toISOString(),
      evidenceCount: node.proficiency.evidenceCount + 1,
      hasCausalExplanation,
      ...(nextPracticeFluency ? { practiceFluency: nextPracticeFluency } : {}),
    },
    misconceptions: mergedMisconceptions,
  };
}

export const DEFAULT_CANDIDATE_EDGE_WEIGHT = 0.72;

/**
 * Pure helper that appends proposed adjacent CandidateNodes as UNVISITED nodes
 * connected to `targetNodeId`, deduplicating against existing node IDs and edges.
 */
export function addCandidateNodesToGraph(
  graph: KnowledgeGraph,
  targetNodeId: string,
  candidates: readonly CandidateNode[],
): KnowledgeGraph {
  const targetNode = graph.nodes.find((node) => node.id === targetNodeId);
  if (!targetNode || candidates.length === 0) {
    return graph;
  }

  const existingIds = new Set(graph.nodes.map((node) => node.id));
  const nextNodes: KnowledgeNode[] = [...graph.nodes];
  const nextEdges: KnowledgeEdge[] = [...graph.edges];

  const hasEdge = (a: string, b: string) =>
    nextEdges.some(
      (edge) =>
        (edge.source === a && edge.target === b) || (edge.source === b && edge.target === a),
    );

  for (const candidate of candidates) {
    const cleanId = candidate.id.trim();
    if (!cleanId) continue;

    if (!existingIds.has(cleanId)) {
      existingIds.add(cleanId);
      nextNodes.push({
        id: cleanId,
        label: candidate.label.trim(),
        summary: candidate.summary.trim(),
        ...(candidate.domain ?? targetNode.domain
          ? { domain: candidate.domain ?? targetNode.domain }
          : {}),
        status: 'UNVISITED',
        proficiency: {
          score: 0,
          stabilityDays: 0,
          lastReviewed: null,
          evidenceCount: 0,
          hasCausalExplanation: false,
        },
        misconceptions: [],
      });
    }

    if (cleanId !== targetNodeId && !hasEdge(targetNodeId, cleanId)) {
      const isPrerequisite = candidate.relationToTarget === 'prerequisite';
      nextEdges.push({
        source: isPrerequisite ? cleanId : targetNodeId,
        target: isPrerequisite ? targetNodeId : cleanId,
        relation: candidate.relationToTarget,
        weight: isPrerequisite ? 0.78 : DEFAULT_CANDIDATE_EDGE_WEIGHT,
      });
    }
  }

  const { edges: sanitizedEdges } = sanitizePrerequisiteEdges(nextEdges);

  return {
    ...graph,
    nodes: nextNodes,
    edges: sanitizedEdges,
  };
}

export type ApplyGraphDiffOptions = {
  now?: Date;
  acceptedCandidateIds?: readonly string[];
  format?: ChallengeFormat;
  practiceSummary?: PracticeAttemptSummary;
};

/**
 * Deterministically applies a CartographerDiff to a KnowledgeGraph:
 * updates the target node via `applyCartographerDiff` and optionally adds
 * selected `proposedAdjacentNodes` onto the frontier.
 */
export function applyCartographerDiffToGraph(
  graph: KnowledgeGraph,
  diff: CartographerDiff,
  options?: ApplyGraphDiffOptions,
): KnowledgeGraph {
  const now = options?.now ?? new Date();
  let matched = false;

  const updatedNodes = graph.nodes.map((node) => {
    if (node.id !== diff.targetNodeId) return node;
    matched = true;
    return applyCartographerDiff(node, diff, now, {
      format: options?.format,
      practiceSummary: options?.practiceSummary,
    });
  });

  if (!matched) {
    throw new Error(`Target node "${diff.targetNodeId}" not found in graph "${graph.id}".`);
  }

  const graphWithUpdatedNode: KnowledgeGraph = {
    ...graph,
    nodes: updatedNodes,
  };

  if (!options?.acceptedCandidateIds || options.acceptedCandidateIds.length === 0) {
    return graphWithUpdatedNode;
  }

  const acceptedSet = new Set(options.acceptedCandidateIds);
  const selectedCandidates = diff.proposedAdjacentNodes.filter((candidate) =>
    acceptedSet.has(candidate.id),
  );

  return addCandidateNodesToGraph(graphWithUpdatedNode, diff.targetNodeId, selectedCandidates);
}
