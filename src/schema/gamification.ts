import { z } from 'zod';

/**
 * Per-profile gamification presentation preference:
 * - `full`: Quest compass, streak/medal header pills, animated Mastery Gate ceremony, Fog of War option
 * - `subtle`: Quiet progress & medals inside Profile modal + collapsible Next Quest without noisy bursts
 * - `off`: Pure research/atlas view with all gamification overlays hidden
 */
export const GamificationLevelSchema = z.enum(['full', 'subtle', 'off']);
export type GamificationLevel = z.infer<typeof GamificationLevelSchema>;

export const SelfConfidenceSchema = z.enum(['guessing', 'intuition', 'solid']);
export type SelfConfidence = z.infer<typeof SelfConfidenceSchema>;

export const EpistemicMedalIdSchema = z.enum([
  'causal_key',
  'mythbuster',
  'memory_guardian',
  'deep_transfer',
  'foundations_climber',
  'bridge_builder',
  'constellation_navigator',
  'calibrated_thinker',
]);
export type EpistemicMedalId = z.infer<typeof EpistemicMedalIdSchema>;

export const EpistemicMedalSchema = z.object({
  id: EpistemicMedalIdSchema,
  title: z.string().min(1),
  description: z.string().min(1),
  unlocked: z.boolean(),
  progressCurrent: z.number().int().min(0),
  progressTarget: z.number().int().min(1),
});
export type EpistemicMedal = z.infer<typeof EpistemicMedalSchema>;

export const QuestKindSchema = z.enum([
  'memory_rescue',
  'closest_scaffold',
  'frontier_expedition',
]);
export type QuestKind = z.infer<typeof QuestKindSchema>;

export const NextQuestRecommendationSchema = z.object({
  kind: QuestKindSchema,
  nodeId: z.string().min(1),
  nodeLabel: z.string().min(1),
  headline: z.string().min(1),
  reason: z.string().min(1),
  retention: z.number().min(0).max(1).optional(),
  semanticDistance: z.number().min(0).max(1),
});
export type NextQuestRecommendation = z.infer<typeof NextQuestRecommendationSchema>;

export const DomainMasteryStatusSchema = z.object({
  domain: z.string().min(1),
  masteredCount: z.number().int().min(0),
  visitedCount: z.number().int().min(0),
  totalCount: z.number().int().min(1),
  isCharted: z.boolean(),
});
export type DomainMasteryStatus = z.infer<typeof DomainMasteryStatusSchema>;

export const StreakSummarySchema = z.object({
  currentStreakDays: z.number().int().min(0),
  bestStreakDays: z.number().int().min(0),
  activeDaysTotal: z.number().int().min(0),
  completedToday: z.boolean(),
  graceDaysAvailable: z.number().int().min(0),
});
export type StreakSummary = z.infer<typeof StreakSummarySchema>;

export const CalibrationSummarySchema = z.object({
  ratedSessions: z.number().int().min(0),
  calibratedSessions: z.number().int().min(0),
  calibrationRate: z.number().min(0).max(1).nullable(),
});
export type CalibrationSummary = z.infer<typeof CalibrationSummarySchema>;

export const FogVisibilitySchema = z.enum(['illuminated', 'visible', 'fogged']);
export type FogVisibility = z.infer<typeof FogVisibilitySchema>;

export const GamificationSummarySchema = z.object({
  streak: StreakSummarySchema,
  calibration: CalibrationSummarySchema,
  medals: z.array(EpistemicMedalSchema),
  unlockedMedalCount: z.number().int().min(0),
  totalMedalCount: z.number().int().min(0),
  domainMastery: z.array(DomainMasteryStatusSchema),
  chartedDomainCount: z.number().int().min(0),
  rescuedReviewCount: z.number().int().min(0),
  resolvedMisconceptionCount: z.number().int().min(0),
  nextQuest: NextQuestRecommendationSchema.nullable(),
  fogVisibilityByNodeId: z.record(z.string(), FogVisibilitySchema),
});
export type GamificationSummary = z.infer<typeof GamificationSummarySchema>;
