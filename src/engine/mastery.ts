import type {
  CandidateNode,
  CartographerDiff,
  ChatMessage,
  KnowledgeEdge,
  KnowledgeGraph,
  KnowledgeNode,
  ProficiencyState,
} from '../schema';

export const RETENTION_REVIEW_THRESHOLD = 0.8;
export const MASTERY_THRESHOLD = 0.8;
export const NON_CAUSAL_SCORE_CAP = 0.79;
export const MIN_CAUSAL_LEARNER_CHARS = 15;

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
): number {
  // Retrieving a concept closer to the forgetting boundary strengthens stability more
  // (classic spacing effect).
  const spacingBonus = 1 + (1 - clamp01(retentionAtReview)) * 0.5;

  if (quality === 1) {
    return roundTo(Math.max(1, currentStabilityDays > 0 ? currentStabilityDays * 0.55 : 1), 2);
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
 * Pure deterministic floor guarding against empty or trivial transcripts bypassing the
 * Mastery Gate (e.g., via Cartographer hallucination or prompt injection).
 */
export function enforceTranscriptMasteryFloor(
  diff: CartographerDiff,
  messages: readonly ChatMessage[],
): CartographerDiff {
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

/**
 * Deterministically applies structured Cartographer rubric signals to a KnowledgeNode.
 * Enforces the Mastery Gate: proficiency.score CANNOT cross 0.80 without at least one
 * free-text causal explanation (`demonstratedCausalReasoning && !usedMultipleChoiceOnly && reasoningQuality >= 3`).
 */
export function applyCartographerDiff(
  node: KnowledgeNode,
  diff: CartographerDiff,
  now: Date = new Date(),
): KnowledgeNode {
  if (diff.targetNodeId !== node.id) {
    throw new Error(
      `CartographerDiff targetNodeId "${diff.targetNodeId}" does not match node "${node.id}"`,
    );
  }

  const retentionBefore = computeRetentionProbability(node.proficiency, now);
  const earnedCausalCredit =
    diff.demonstratedCausalReasoning && !diff.usedMultipleChoiceOnly && diff.reasoningQuality >= 3;
  const hasCausalExplanation = node.proficiency.hasCausalExplanation || earnedCausalCredit;

  // Baseline for newly visited nodes starts from 0.25 on initial illumination so quality 3/4
  // moves a frontier node smoothly into working knowledge without instant mastery.
  const baseScore = node.status === 'UNVISITED' ? 0.25 : node.proficiency.score;
  let nextScore = clamp01(baseScore + SCORE_DELTA_BY_QUALITY[diff.reasoningQuality]);

  if (!hasCausalExplanation) {
    nextScore = Math.min(nextScore, NON_CAUSAL_SCORE_CAP);
  }

  const nextStabilityDays = computeNextStabilityDays(
    node.proficiency.stabilityDays,
    diff.reasoningQuality,
    retentionBefore,
  );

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

  return {
    ...graph,
    nodes: nextNodes,
    edges: nextEdges,
  };
}

export type ApplyGraphDiffOptions = {
  now?: Date;
  acceptedCandidateIds?: readonly string[];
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
    return applyCartographerDiff(node, diff, now);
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
