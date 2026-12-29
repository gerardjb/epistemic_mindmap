import { z } from 'zod';
import { AudienceLevelSchema, EdgeRelationSchema, RigorLevelSchema } from './graph';

export const SessionModeSchema = z.enum(['REVIEW', 'SCAFFOLD', 'FRONTIER']);
export type SessionMode = z.infer<typeof SessionModeSchema>;

export const ChallengeFormatSchema = z.enum(['socratic', 'mcq', 'drill']);
export type ChallengeFormat = z.infer<typeof ChallengeFormatSchema>;

export const PedagogicalConstraintsSchema = z.object({
  audienceLevel: AudienceLevelSchema,
  rigorLevel: RigorLevelSchema.optional(),
  socraticStrict: z.boolean().default(true),
  maxTurnsBeforeDiagnostic: z.number().int().min(1).max(10).default(4),
});
export type PedagogicalConstraints = z.infer<typeof PedagogicalConstraintsSchema>;

export const AnchorNodeContextSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  summary: z.string().min(1),
  proficiency: z.number().min(0).max(1),
});
export type AnchorNodeContext = z.infer<typeof AnchorNodeContextSchema>;

export const TargetNodeContextSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  summary: z.string().min(1),
  currentProficiency: z.number().min(0).max(1),
  semanticDistanceFromFrontier: z.number().min(0).max(1),
  retentionProbability: z.number().min(0).max(1).optional(),
  existingMisconceptions: z.array(z.string()).default([]),
});
export type TargetNodeContext = z.infer<typeof TargetNodeContextSchema>;

export const SessionContextSchema = z.object({
  targetNode: TargetNodeContextSchema,
  anchorNodes: z.array(AnchorNodeContextSchema),
  sessionMode: SessionModeSchema,
  pedagogicalConstraints: PedagogicalConstraintsSchema,
});
export type SessionContext = z.infer<typeof SessionContextSchema>;

export const ChatMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().min(1),
  timestamp: z.iso.datetime(),
});
export type ChatMessage = z.infer<typeof ChatMessageSchema>;

export const CandidateNodeSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  summary: z.string().min(1),
  domain: z.string().min(1).optional(),
  relationToTarget: EdgeRelationSchema.default('related'),
  rationale: z.string().min(1),
});
export type CandidateNode = z.infer<typeof CandidateNodeSchema>;

export const ReasoningQualitySchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
]);
export type ReasoningQuality = z.infer<typeof ReasoningQualitySchema>;

/**
 * Structured rubric output emitted by the Cartographer agent.
 * Intentionally omits numeric proficiency scores and spatial coordinates:
 * those are computed deterministically by `src/engine/mastery.ts` and `topology.ts`.
 */
export const CartographerDiffSchema = z.object({
  targetNodeId: z.string().min(1),
  reasoningQuality: ReasoningQualitySchema,
  demonstratedCausalReasoning: z.boolean(),
  usedMultipleChoiceOnly: z.boolean().default(false),
  evidenceSummary: z.string().min(1),
  misconceptionsDetected: z.array(z.string()).default([]),
  resolvedMisconceptions: z.array(z.string()).default([]),
  proposedAdjacentNodes: z.array(CandidateNodeSchema).max(4).default([]),
});
export type CartographerDiff = z.infer<typeof CartographerDiffSchema>;

export const BridgeStepSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  summary: z.string().min(1),
  domain: z.string().min(1).optional(),
  relationToPrevious: EdgeRelationSchema.default('prerequisite'),
  bridgeRationale: z.string().min(1),
});
export type BridgeStep = z.infer<typeof BridgeStepSchema>;

/**
 * Ordered stepping-stone concepts that span the semantic distance between
 * an owned anchor node and a distant unvisited frontier node.
 */
export const BridgePathProposalSchema = z.object({
  fromAnchorId: z.string().min(1),
  toTargetId: z.string().min(1),
  steps: z.array(BridgeStepSchema).min(1).max(3),
});
export type BridgePathProposal = z.infer<typeof BridgePathProposalSchema>;
