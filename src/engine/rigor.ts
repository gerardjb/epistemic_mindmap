import {
  RIGOR_LEVELS,
  defaultRigorForAudience,
  type KnowledgeGraph,
  type RigorLevel,
  type SessionRecord,
} from '../schema';

export type RigorTierMeta = {
  level: RigorLevel;
  tier: 1 | 2 | 3 | 4 | 5;
  label: string;
  shortLabel: string;
  description: string;
};

export const RIGOR_TIER_META: Record<RigorLevel, RigorTierMeta> = {
  foundations: {
    level: 'foundations',
    tier: 1,
    label: 'Foundations',
    shortLabel: 'L1',
    description: 'Core intuition, concrete examples, and essential building blocks.',
  },
  developing: {
    level: 'developing',
    tier: 2,
    label: 'Developing',
    shortLabel: 'L2',
    description: 'Connecting mechanisms across worked examples and guided practice.',
  },
  proficient: {
    level: 'proficient',
    tier: 3,
    label: 'Proficient',
    shortLabel: 'L3',
    description: 'Independent causal reasoning, standard problems, and common edge cases.',
  },
  advanced: {
    level: 'advanced',
    tier: 4,
    label: 'Advanced',
    shortLabel: 'L4',
    description: 'Multi-step synthesis, formal structure, trade-offs, and failure modes.',
  },
  specialist: {
    level: 'specialist',
    tier: 5,
    label: 'Specialist',
    shortLabel: 'L5',
    description: 'Research-level nuance, boundary proofs, and novel cross-domain transfer.',
  },
};

export function resolveSpaceRigor(
  graph: Pick<KnowledgeGraph, 'rigorLevel' | 'defaultAudienceLevel'>,
): RigorLevel {
  return graph.rigorLevel ?? defaultRigorForAudience(graph.defaultAudienceLevel);
}

export function isAdaptiveRigorEnabled(graph: Pick<KnowledgeGraph, 'adaptiveRigor'>): boolean {
  return graph.adaptiveRigor !== false;
}

export function getRigorTierIndex(level: RigorLevel): 1 | 2 | 3 | 4 | 5 {
  return RIGOR_TIER_META[level].tier;
}

export function stepRigorLevel(level: RigorLevel, delta: -1 | 1): RigorLevel {
  const idx = RIGOR_LEVELS.indexOf(level);
  const nextIdx = Math.max(0, Math.min(RIGOR_LEVELS.length - 1, idx + delta));
  return RIGOR_LEVELS[nextIdx] ?? level;
}

export type RigorShiftDirection = 'graduated' | 'regressed' | 'unchanged';

export type RigorShiftDecision = {
  previousRigor: RigorLevel;
  nextRigor: RigorLevel;
  direction: RigorShiftDirection;
  reason?: string;
};

export type EvaluateAdaptiveRigorInput = {
  currentRigor: RigorLevel;
  adaptiveRigor: boolean;
  rigorUpdatedAt?: string;
  recentSpaceSessions: readonly SessionRecord[];
};

type SessionPerformanceBand = 'strong_deep' | 'strong' | 'neutral' | 'low';

function classifySessionPerformance(record: SessionRecord): SessionPerformanceBand {
  const format = record.format ?? 'socratic';
  const quality = record.diff.reasoningQuality;
  const misconceptionCount = record.diff.misconceptionsDetected.length;

  if (format === 'socratic') {
    if (quality === 4 && record.diff.demonstratedCausalReasoning && misconceptionCount === 0) {
      return 'strong_deep';
    }
    if (quality >= 3 && misconceptionCount === 0) {
      return 'strong';
    }
    if (quality === 1 || (quality === 2 && misconceptionCount >= 2)) {
      return 'low';
    }
    return 'neutral';
  }

  // mcq / drill inner practice loops
  const accuracy =
    record.practiceSummary?.accuracy ?? (quality >= 3 ? 0.85 : quality === 2 ? 0.6 : 0.25);
  if (accuracy >= 0.85 && misconceptionCount === 0) {
    return 'strong';
  }
  if (accuracy < 0.5 || misconceptionCount >= 2) {
    return 'low';
  }
  return 'neutral';
}

/**
 * Pure deterministic hysteresis evaluator for per-space adaptive rigor (tiers 1–5).
 * Respects `adaptiveRigor === false` (locked) and ignores sessions at or before `rigorUpdatedAt`.
 */
export function evaluateAdaptiveRigorShift(
  input: EvaluateAdaptiveRigorInput,
): RigorShiftDecision {
  const { currentRigor, adaptiveRigor, rigorUpdatedAt, recentSpaceSessions } = input;

  if (!adaptiveRigor || recentSpaceSessions.length === 0) {
    return {
      previousRigor: currentRigor,
      nextRigor: currentRigor,
      direction: 'unchanged',
    };
  }

  const cutoffMs = rigorUpdatedAt ? Date.parse(rigorUpdatedAt) : Number.NaN;
  const eligible = recentSpaceSessions
    .filter((session) => {
      if (Number.isNaN(cutoffMs)) return true;
      const completedMs = Date.parse(session.completedAt);
      return Number.isFinite(completedMs) && completedMs > cutoffMs;
    })
    .sort((a, b) => a.completedAt.localeCompare(b.completedAt));

  if (eligible.length < 2) {
    return {
      previousRigor: currentRigor,
      nextRigor: currentRigor,
      direction: 'unchanged',
    };
  }

  const bands = eligible.map(classifySessionPerformance);
  const lastTwo = bands.slice(-2);
  const lastThree = bands.slice(-3);

  // Check regression first: 2 consecutive low sessions
  if (currentRigor !== 'foundations' && lastTwo.every((band) => band === 'low')) {
    const nextRigor = stepRigorLevel(currentRigor, -1);
    return {
      previousRigor: currentRigor,
      nextRigor,
      direction: 'regressed',
      reason: `Stepped rigor to ${RIGOR_TIER_META[nextRigor].label} (${RIGOR_TIER_META[nextRigor].shortLabel}) to give you cleaner footing before scaling back up.`,
    };
  }

  // Check graduation
  if (currentRigor !== 'specialist') {
    const targetRigor = stepRigorLevel(currentRigor, 1);
    const hasTwoDeepSocratic = lastTwo.every((band) => band === 'strong_deep');
    const hasThreeStrong =
      lastThree.length === 3 &&
      lastThree.every((band) => band === 'strong' || band === 'strong_deep');

    if (targetRigor === 'specialist') {
      if (hasTwoDeepSocratic) {
        return {
          previousRigor: currentRigor,
          nextRigor: targetRigor,
          direction: 'graduated',
          reason: `Graduated to ${RIGOR_TIER_META[targetRigor].label} (${RIGOR_TIER_META[targetRigor].shortLabel}) after 2 consecutive deep Socratic explanations with zero new misconceptions.`,
        };
      }
      return {
        previousRigor: currentRigor,
        nextRigor: currentRigor,
        direction: 'unchanged',
      };
    }

    if (hasTwoDeepSocratic || hasThreeStrong) {
      return {
        previousRigor: currentRigor,
        nextRigor: targetRigor,
        direction: 'graduated',
        reason: hasTwoDeepSocratic
          ? `Graduated to ${RIGOR_TIER_META[targetRigor].label} (${RIGOR_TIER_META[targetRigor].shortLabel}) after 2 consecutive deep Socratic explanations.`
          : `Graduated to ${RIGOR_TIER_META[targetRigor].label} (${RIGOR_TIER_META[targetRigor].shortLabel}) after 3 consecutive strong sessions.`,
      };
    }
  }

  return {
    previousRigor: currentRigor,
    nextRigor: currentRigor,
    direction: 'unchanged',
  };
}
