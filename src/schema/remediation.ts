import { z } from 'zod';
import { AudienceLevelSchema } from './graph';
import { CandidateNodeSchema } from './session';

export const RemediationOriginSchema = z.enum(['primer', 'challenge']);
export type RemediationOrigin = z.infer<typeof RemediationOriginSchema>;

export const RemediationSpaceSuggestionSchema = z.object({
  topic: z.string().trim().min(2).max(160),
  focusContext: z.string().trim().min(1).max(400),
  suggestedAudienceLevel: AudienceLevelSchema,
  rationale: z.string().trim().min(1).max(320),
});
export type RemediationSpaceSuggestion = z.infer<typeof RemediationSpaceSuggestionSchema>;

/**
 * Structured on-demand inward remediation plan emitted by `remediationAgent.ts`.
 * `prerequisiteNodes` are ordered from most foundational -> closest prerequisite to `targetNodeId`.
 * Deliberately omits numeric mastery scores and spatial coordinates (`AGENTS.md` §1.3).
 */
export const RemediationPlanSchema = z.object({
  targetNodeId: z.string().trim().min(1),
  origin: RemediationOriginSchema,
  diagnosisSummary: z.string().trim().min(1).max(400),
  prerequisiteNodes: z.array(CandidateNodeSchema).min(1).max(4),
  recommendedSpace: RemediationSpaceSuggestionSchema,
});
export type RemediationPlan = z.infer<typeof RemediationPlanSchema>;
