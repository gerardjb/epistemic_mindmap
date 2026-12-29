import type {
  CalibrationSummary,
  DomainMasteryStatus,
  EpistemicMedal,
  FogVisibility,
  GamificationLevel,
  GamificationSummary,
  KnowledgeGraph,
  NextQuestRecommendation,
  ProfileMetadata,
  SelfConfidence,
  SessionRecord,
  SpaceLink,
  StreakSummary,
} from '../schema';
import { MASTERY_THRESHOLD } from './mastery';
import type { ComputedNodeMetrics } from './topology';

const MS_PER_DAY = 86_400_000;

/**
 * Resolves the effective gamification intensity for a learner profile:
 * youth/elementary profiles default to `'full'`, adult profiles default to `'subtle'`,
 * and any explicit user override (`'full' | 'subtle' | 'off'`) takes precedence.
 */
export function resolveEffectiveGamificationLevel(
  profile: Pick<ProfileMetadata, 'audienceLevel' | 'gamificationLevel'>,
): GamificationLevel {
  if (profile.gamificationLevel) {
    return profile.gamificationLevel;
  }
  return profile.audienceLevel === 'child_elementary' ||
    profile.audienceLevel === 'youth_middle_high'
    ? 'full'
    : 'subtle';
}

function toUtcDayIndex(isoOrDate: string | Date): number {
  const date = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  const utcMidnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  return Math.floor(utcMidnight / MS_PER_DAY);
}

/**
 * Computes a forgiving, epistemically honest daily thinking streak across completed
 * Challenge sessions (opening expository Primers never increments streaks).
 * Grants 1 automatic Grace Day per 5 active study days so a missed weekend day
 * doesn't punish consistent learners.
 */
export function computeStreakSummary(
  sessions: readonly SessionRecord[],
  now: Date = new Date(),
): StreakSummary {
  const dayIndices = Array.from(
    new Set(
      sessions
        .map((s) => toUtcDayIndex(s.completedAt))
        .filter((d) => Number.isFinite(d)),
    ),
  ).sort((a, b) => a - b);

  const activeDaysTotal = dayIndices.length;
  const todayIndex = toUtcDayIndex(now);
  const completedToday = dayIndices.includes(todayIndex);

  if (dayIndices.length === 0) {
    return {
      currentStreakDays: 0,
      bestStreakDays: 0,
      activeDaysTotal: 0,
      completedToday: false,
      graceDaysAvailable: 0,
    };
  }

  // Earned grace allowance: 1 grace gap per 5 active study days (capped at 2)
  const earnedGrace = Math.min(2, Math.floor(activeDaysTotal / 5));

  // Best streak across history (allowing up to 1 single-day gap per 5 active days)
  let bestStreak = 1;
  let runningStreak = 1;
  let graceUsedInRun = 0;
  for (let i = 1; i < dayIndices.length; i += 1) {
    const gap = dayIndices[i]! - dayIndices[i - 1]!;
    if (gap === 1) {
      runningStreak += 1;
    } else if (gap === 2 && graceUsedInRun < earnedGrace) {
      graceUsedInRun += 1;
      runningStreak += 1;
    } else {
      runningStreak = 1;
      graceUsedInRun = 0;
    }
    if (runningStreak > bestStreak) {
      bestStreak = runningStreak;
    }
  }

  // Current streak anchored at today (or yesterday, or 2 days ago if a grace day is available)
  const latestDay = dayIndices[dayIndices.length - 1]!;
  const daysSinceLatest = todayIndex - latestDay;
  let currentStreak = 0;
  let graceUsedInCurrent = 0;

  if (daysSinceLatest <= 1 || (daysSinceLatest === 2 && earnedGrace > 0)) {
    if (daysSinceLatest === 2) {
      graceUsedInCurrent += 1;
    }
    currentStreak = 1;
    for (let i = dayIndices.length - 1; i > 0; i -= 1) {
      const gap = dayIndices[i]! - dayIndices[i - 1]!;
      if (gap === 1) {
        currentStreak += 1;
      } else if (gap === 2 && graceUsedInCurrent < earnedGrace) {
        graceUsedInCurrent += 1;
        currentStreak += 1;
      } else {
        break;
      }
    }
  }

  return {
    currentStreakDays: currentStreak,
    bestStreakDays: Math.max(bestStreak, currentStreak),
    activeDaysTotal,
    completedToday,
    graceDaysAvailable: Math.max(0, earnedGrace - graceUsedInCurrent),
  };
}

/**
 * Evaluates whether a learner's pre-turn self-assessed confidence honestly matched
 * the Cartographer's deterministic rubric outcome.
 */
export function isConfidenceCalibrated(
  confidence: SelfConfidence,
  reasoningQuality: 1 | 2 | 3 | 4,
): boolean {
  switch (confidence) {
    case 'guessing':
      return reasoningQuality <= 2;
    case 'intuition':
      return reasoningQuality === 2 || reasoningQuality === 3;
    case 'solid':
      return reasoningQuality >= 3;
  }
}

export function computeCalibrationSummary(
  sessions: readonly SessionRecord[],
): CalibrationSummary {
  let ratedSessions = 0;
  let calibratedSessions = 0;

  for (const session of sessions) {
    if (!session.selfConfidence) continue;
    ratedSessions += 1;
    if (isConfidenceCalibrated(session.selfConfidence, session.diff.reasoningQuality)) {
      calibratedSessions += 1;
    }
  }

  return {
    ratedSessions,
    calibratedSessions,
    calibrationRate:
      ratedSessions > 0 ? Number((calibratedSessions / ratedSessions).toFixed(2)) : null,
  };
}

/**
 * Computes per-domain mastery progress for the active graph so learners can
 * "chart" complete thematic clusters.
 */
export function computeDomainMastery(
  graph: KnowledgeGraph,
  nodeMetrics: ReadonlyMap<string, ComputedNodeMetrics>,
): DomainMasteryStatus[] {
  const buckets = new Map<
    string,
    { masteredCount: number; visitedCount: number; totalCount: number }
  >();

  for (const node of graph.nodes) {
    const domain = node.domain?.trim() || 'General';
    const entry = buckets.get(domain) ?? {
      masteredCount: 0,
      visitedCount: 0,
      totalCount: 0,
    };
    entry.totalCount += 1;
    if (node.status === 'VISITED') {
      entry.visitedCount += 1;
      const metrics = nodeMetrics.get(node.id);
      const isMastered =
        metrics !== undefined
          ? metrics.visualCategory === 'VISITED_MASTERED' ||
            (node.proficiency.score >= MASTERY_THRESHOLD &&
              node.proficiency.hasCausalExplanation)
          : node.proficiency.score >= MASTERY_THRESHOLD &&
            node.proficiency.hasCausalExplanation;
      if (isMastered) {
        entry.masteredCount += 1;
      }
    }
    buckets.set(domain, entry);
  }

  return Array.from(buckets.entries())
    .map(([domain, counts]) => ({
      domain,
      ...counts,
      isCharted: counts.totalCount > 0 && counts.masteredCount === counts.totalCount,
    }))
    .sort(
      (a, b) =>
        Number(b.isCharted) - Number(a.isCharted) ||
        b.masteredCount / b.totalCount - a.masteredCount / a.totalCount ||
        a.domain.localeCompare(b.domain),
    );
}

/**
 * Identifies true foundational entry-point roots within a Knowledge Space:
 * nodes that have ZERO incoming `"prerequisite"` edges and at least ONE outgoing
 * `"prerequisite"` edge (i.e. concepts that unlock downstream dependencies).
 *
 * Returns an empty set when the graph has no `"prerequisite"` edges at all
 * (e.g. non-hierarchical cultural/survey spaces where learners can begin anywhere).
 */
export function computePrerequisiteEntryRoots(graph: KnowledgeGraph): Set<string> {
  const incomingPrereqs = new Map<string, number>();
  const outgoingPrereqs = new Map<string, number>();
  let totalPrereqEdges = 0;

  for (const node of graph.nodes) {
    incomingPrereqs.set(node.id, 0);
    outgoingPrereqs.set(node.id, 0);
  }

  for (const edge of graph.edges) {
    if (edge.relation !== 'prerequisite') continue;
    totalPrereqEdges += 1;
    outgoingPrereqs.set(edge.source, (outgoingPrereqs.get(edge.source) ?? 0) + 1);
    incomingPrereqs.set(edge.target, (incomingPrereqs.get(edge.target) ?? 0) + 1);
  }

  if (totalPrereqEdges === 0) {
    return new Set();
  }

  const roots = new Set<string>();
  for (const node of graph.nodes) {
    if ((incomingPrereqs.get(node.id) ?? 0) === 0 && (outgoingPrereqs.get(node.id) ?? 0) > 0) {
      roots.add(node.id);
    }
  }

  // Fallback for legacy cyclic prerequisite graphs: pick node(s) with fewest incoming prereqs
  // among nodes that have outgoing prerequisites.
  if (roots.size === 0) {
    let minIncoming = Number.POSITIVE_INFINITY;
    for (const node of graph.nodes) {
      if ((outgoingPrereqs.get(node.id) ?? 0) === 0) continue;
      const incoming = incomingPrereqs.get(node.id) ?? 0;
      if (incoming < minIncoming) {
        minIncoming = incoming;
      }
    }
    if (Number.isFinite(minIncoming)) {
      for (const node of graph.nodes) {
        if (
          (outgoingPrereqs.get(node.id) ?? 0) > 0 &&
          (incomingPrereqs.get(node.id) ?? 0) === minIncoming
        ) {
          roots.add(node.id);
        }
      }
    }
  }

  return roots;
}

/**
 * Deterministically selects the highest-value next epistemic quest in the active graph:
 * 1. Urgent Memory Rescue (most decayed `REVIEW` node)
 * 2. Closest Scaffold (nearest unvisited node within analogical reach)
 * 3. Frontier Expedition (unvisited prerequisite entry roots on naive spaces, else edge-adjacent entries)
 */
export function selectNextQuest(
  graph: KnowledgeGraph,
  nodeMetrics: ReadonlyMap<string, ComputedNodeMetrics>,
): NextQuestRecommendation | null {
  const decayedReviews: Array<{
    nodeId: string;
    label: string;
    retention: number;
    distance: number;
  }> = [];
  const scaffolds: Array<{ nodeId: string; label: string; distance: number }> = [];
  const frontiers: Array<{
    nodeId: string;
    label: string;
    distance: number;
    touchesVisited: boolean;
    isEntryRoot: boolean;
  }> = [];

  const visitedIds = new Set(
    graph.nodes.filter((n) => n.status === 'VISITED').map((n) => n.id),
  );
  const entryRoots = computePrerequisiteEntryRoots(graph);
  const adjacentToVisited = new Set<string>();
  for (const edge of graph.edges) {
    if (visitedIds.has(edge.source)) adjacentToVisited.add(edge.target);
    if (visitedIds.has(edge.target)) adjacentToVisited.add(edge.source);
  }

  for (const node of graph.nodes) {
    const metrics = nodeMetrics.get(node.id);
    if (!metrics) continue;

    if (node.status === 'VISITED' && metrics.recommendedMode === 'REVIEW') {
      decayedReviews.push({
        nodeId: node.id,
        label: node.label,
        retention: metrics.retentionProbability,
        distance: metrics.semanticDistance,
      });
    } else if (node.status === 'UNVISITED' && metrics.recommendedMode === 'SCAFFOLD') {
      scaffolds.push({
        nodeId: node.id,
        label: node.label,
        distance: metrics.semanticDistance,
      });
    } else if (node.status === 'UNVISITED') {
      frontiers.push({
        nodeId: node.id,
        label: node.label,
        distance: metrics.semanticDistance,
        touchesVisited: adjacentToVisited.has(node.id),
        isEntryRoot: entryRoots.has(node.id),
      });
    }
  }

  if (decayedReviews.length > 0) {
    decayedReviews.sort((a, b) => a.retention - b.retention);
    const top = decayedReviews[0]!;
    return {
      kind: 'memory_rescue',
      nodeId: top.nodeId,
      nodeLabel: top.label,
      headline: 'Memory Rescue',
      reason: `Retention has faded to ${Math.round(top.retention * 100)}% — quick active recall restores your mastery shield.`,
      retention: top.retention,
      semanticDistance: top.distance,
    };
  }

  if (scaffolds.length > 0) {
    scaffolds.sort((a, b) => a.distance - b.distance);
    const top = scaffolds[0]!;
    return {
      kind: 'closest_scaffold',
      nodeId: top.nodeId,
      nodeLabel: top.label,
      headline: 'Ready to Scaffold',
      reason: `Close to your mastered anchors (${Math.round((1 - top.distance) * 100)}% fit) — ideal for analogical bridging.`,
      semanticDistance: top.distance,
    };
  }

  if (frontiers.length > 0) {
    frontiers.sort(
      (a, b) =>
        Number(b.touchesVisited) - Number(a.touchesVisited) ||
        Number(b.isEntryRoot) - Number(a.isEntryRoot) ||
        a.distance - b.distance,
    );
    const top = frontiers[0]!;
    return {
      kind: 'frontier_expedition',
      nodeId: top.nodeId,
      nodeLabel: top.label,
      headline: visitedIds.size === 0 ? 'First Expedition' : 'Chart the Frontier',
      reason:
        visitedIds.size === 0
          ? top.isEntryRoot
            ? 'Foundational starting point — unlocks downstream concepts in this Knowledge Space.'
            : 'Start here to establish your first anchor in this Knowledge Space.'
          : 'Uncharted territory — take a Frontier diagnostic or spawn a stepping-stone bridge.',
      semanticDistance: top.distance,
    };
  }

  return null;
}

/**
 * Computes deterministic Fog-of-War visibility states for every node in a graph:
 * - `'illuminated'`: already `VISITED`
 * - `'visible'`: 1-hop graph neighbor of a `VISITED` node or within `SCAFFOLD` semantic reach
 *   (or foundational prerequisite entry roots when the space has zero visited nodes)
 * - `'fogged'`: uncharted territory beyond immediate reach
 */
export function computeFogVisibility(
  graph: KnowledgeGraph,
  nodeMetrics: ReadonlyMap<string, ComputedNodeMetrics>,
): Record<string, FogVisibility> {
  const result: Record<string, FogVisibility> = {};
  const visitedIds = new Set(
    graph.nodes.filter((n) => n.status === 'VISITED').map((n) => n.id),
  );

  if (visitedIds.size === 0) {
    // Naive space: reveal foundational prerequisite entry roots first (up to 4 nodes)
    const entryRoots = computePrerequisiteEntryRoots(graph);
    const incomingPrereqs = new Map<string, number>();
    for (const n of graph.nodes) incomingPrereqs.set(n.id, 0);
    for (const e of graph.edges) {
      if (e.relation === 'prerequisite') {
        incomingPrereqs.set(e.target, (incomingPrereqs.get(e.target) ?? 0) + 1);
      }
    }
    const ordered = [...graph.nodes].sort(
      (a, b) =>
        Number(entryRoots.has(b.id)) - Number(entryRoots.has(a.id)) ||
        (incomingPrereqs.get(a.id) ?? 0) - (incomingPrereqs.get(b.id) ?? 0),
    );
    const entryIds = new Set(ordered.slice(0, Math.min(4, ordered.length)).map((n) => n.id));
    for (const node of graph.nodes) {
      result[node.id] = entryIds.has(node.id) ? 'visible' : 'fogged';
    }
    return result;
  }

  const oneHopFromVisited = new Set<string>();
  for (const edge of graph.edges) {
    if (visitedIds.has(edge.source)) oneHopFromVisited.add(edge.target);
    if (visitedIds.has(edge.target)) oneHopFromVisited.add(edge.source);
  }

  for (const node of graph.nodes) {
    if (visitedIds.has(node.id)) {
      result[node.id] = 'illuminated';
      continue;
    }
    const metrics = nodeMetrics.get(node.id);
    const isNearScaffold = metrics?.recommendedMode === 'SCAFFOLD';
    result[node.id] = oneHopFromVisited.has(node.id) || isNearScaffold ? 'visible' : 'fogged';
  }

  return result;
}

function isNodeMastered(node: KnowledgeGraph['nodes'][number]): boolean {
  return (
    node.status === 'VISITED' &&
    node.proficiency.score >= MASTERY_THRESHOLD &&
    node.proficiency.hasCausalExplanation
  );
}

/**
 * Computes all 8 deterministic Epistemic Medals from persisted graphs, sessions, and spaceLinks.
 */
export function computeEpistemicMedals(params: {
  graphs: readonly KnowledgeGraph[];
  sessions: readonly SessionRecord[];
  spaceLinks: readonly SpaceLink[];
  calibration: CalibrationSummary;
}): {
  medals: EpistemicMedal[];
  rescuedReviewCount: number;
  resolvedMisconceptionCount: number;
} {
  const { graphs, sessions, spaceLinks, calibration } = params;

  const masteredNodesAll = graphs.flatMap((g) => g.nodes.filter(isNodeMastered));
  const spacesWithMastery = graphs.filter((g) => g.nodes.some(isNodeMastered)).length;

  const resolvedMisconceptionCount = sessions.reduce(
    (sum, s) => sum + s.diff.resolvedMisconceptions.length,
    0,
  );
  const rescuedReviewCount = sessions.filter(
    (s) => s.mode === 'REVIEW' && s.diff.reasoningQuality >= 3,
  ).length;
  const deepTransferCount = sessions.filter(
    (s) => s.diff.reasoningQuality === 4 && s.diff.demonstratedCausalReasoning,
  ).length;

  // Foundations Climber: a linked remediates/prerequisite space has >= 1 mastered node
  // AND its parent target node (or parent space) is also mastered.
  const graphById = new Map(graphs.map((g) => [g.id, g]));
  let foundationsClimbCount = 0;
  for (const link of spaceLinks) {
    if (link.relation !== 'remediates' && link.relation !== 'prerequisite') continue;
    const foundationsGraph = graphById.get(link.sourceGraphId);
    const parentGraph = graphById.get(link.targetGraphId);
    if (!foundationsGraph || !parentGraph) continue;
    const masteredInFoundations = foundationsGraph.nodes.some(isNodeMastered);
    if (!masteredInFoundations) continue;
    const masteredParent = link.targetNodeId
      ? Boolean(parentGraph.nodes.find((n) => n.id === link.targetNodeId && isNodeMastered(n)))
      : parentGraph.nodes.some(isNodeMastered);
    if (masteredParent) {
      foundationsClimbCount += 1;
    }
  }

  // Bridge Builder: mastered a spawned bridge node OR a mastered node connecting >= 2 other nodes
  let bridgeMasteryCount = 0;
  for (const g of graphs) {
    const degree = new Map<string, number>();
    for (const e of g.edges) {
      degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
      degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
    }
    for (const node of g.nodes) {
      if (!isNodeMastered(node)) continue;
      if (node.id.startsWith('bridge_') || (degree.get(node.id) ?? 0) >= 2) {
        bridgeMasteryCount += 1;
      }
    }
  }

  const medals: EpistemicMedal[] = [
    {
      id: 'causal_key',
      title: 'Causal Key',
      description: 'Unlock your first concept past the 80% Mastery Gate with causal reasoning.',
      unlocked: masteredNodesAll.length >= 1,
      progressCurrent: Math.min(1, masteredNodesAll.length),
      progressTarget: 1,
    },
    {
      id: 'mythbuster',
      title: 'Mythbuster',
      description: 'Detect a misconception and resolve it in a follow-up Socratic challenge.',
      unlocked: resolvedMisconceptionCount >= 1,
      progressCurrent: Math.min(1, resolvedMisconceptionCount),
      progressTarget: 1,
    },
    {
      id: 'memory_guardian',
      title: 'Memory Guardian',
      description: 'Rescue a fading concept via active-recall Review before it slips away.',
      unlocked: rescuedReviewCount >= 1,
      progressCurrent: Math.min(1, rescuedReviewCount),
      progressTarget: 1,
    },
    {
      id: 'deep_transfer',
      title: 'Deep Transfer',
      description: 'Earn a 4/4 causal synthesis rating from the Cartographer.',
      unlocked: deepTransferCount >= 1,
      progressCurrent: Math.min(1, deepTransferCount),
      progressTarget: 1,
    },
    {
      id: 'bridge_builder',
      title: 'Bridge Builder',
      description: 'Master 3 connected stepping-stone concepts linking ideas together.',
      unlocked: bridgeMasteryCount >= 3,
      progressCurrent: Math.min(3, bridgeMasteryCount),
      progressTarget: 3,
    },
    {
      id: 'foundations_climber',
      title: 'Foundations Climber',
      description:
        'Build a linked Foundations Space, master its basics, and return to conquer the parent concept.',
      unlocked: foundationsClimbCount >= 1,
      progressCurrent: Math.min(1, foundationsClimbCount),
      progressTarget: 1,
    },
    {
      id: 'constellation_navigator',
      title: 'Constellation Navigator',
      description: 'Master concepts across at least 2 distinct Knowledge Spaces.',
      unlocked: spacesWithMastery >= 2,
      progressCurrent: Math.min(2, spacesWithMastery),
      progressTarget: 2,
    },
    {
      id: 'calibrated_thinker',
      title: 'Calibrated Thinker',
      description:
        'Honestly match your self-assessed confidence to your rubric outcome 3 times.',
      unlocked: calibration.calibratedSessions >= 3,
      progressCurrent: Math.min(3, calibration.calibratedSessions),
      progressTarget: 3,
    },
  ];

  return {
    medals,
    rescuedReviewCount,
    resolvedMisconceptionCount,
  };
}

/**
 * Computes the complete deterministic GamificationSummary for the active profile & graph.
 */
export function computeGamificationSummary(params: {
  activeGraph: KnowledgeGraph;
  allGraphs: readonly KnowledgeGraph[];
  nodeMetrics: ReadonlyMap<string, ComputedNodeMetrics>;
  sessions: readonly SessionRecord[];
  spaceLinks: readonly SpaceLink[];
  now?: Date;
}): GamificationSummary {
  const { activeGraph, allGraphs, nodeMetrics, sessions, spaceLinks, now = new Date() } = params;
  const streak = computeStreakSummary(sessions, now);
  const calibration = computeCalibrationSummary(sessions);
  const domainMastery = computeDomainMastery(activeGraph, nodeMetrics);
  const { medals, rescuedReviewCount, resolvedMisconceptionCount } = computeEpistemicMedals({
    graphs: allGraphs,
    sessions,
    spaceLinks,
    calibration,
  });
  const nextQuest = selectNextQuest(activeGraph, nodeMetrics);
  const fogVisibilityByNodeId = computeFogVisibility(activeGraph, nodeMetrics);

  return {
    streak,
    calibration,
    medals,
    unlockedMedalCount: medals.filter((m) => m.unlocked).length,
    totalMedalCount: medals.length,
    domainMastery,
    chartedDomainCount: domainMastery.filter((d) => d.isCharted).length,
    rescuedReviewCount,
    resolvedMisconceptionCount,
    nextQuest,
    fogVisibilityByNodeId,
  };
}
