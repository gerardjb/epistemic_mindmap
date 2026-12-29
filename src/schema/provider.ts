import { z } from 'zod';
import { SelfConfidenceSchema } from './gamification';
import { PracticeAttemptSummarySchema } from './practice';
import {
  CartographerDiffSchema,
  ChallengeFormatSchema,
  ChatMessageSchema,
  SessionModeSchema,
} from './session';

export const ProviderIdSchema = z.enum([
  'mock',
  'google',
  'openrouter',
  'openai',
  'anthropic',
]);
export type ProviderId = z.infer<typeof ProviderIdSchema>;

export const LiveProviderIdSchema = z.enum([
  'google',
  'openrouter',
  'openai',
  'anthropic',
]);
export type LiveProviderId = z.infer<typeof LiveProviderIdSchema>;

export const AgentTaskRoleSchema = z.enum([
  'tutor_chat',
  'primer_exposition',
  'bridge_generation',
  'practice_generation',
  'structured_eval',
  'curriculum_design',
  'fast_decision',
]);
export type AgentTaskRole = z.infer<typeof AgentTaskRoleSchema>;

export const ModelTierSchema = z.enum(['deep', 'balanced', 'lite']);
export type ModelTier = z.infer<typeof ModelTierSchema>;

export const ModelRoutingModeSchema = z.enum(['auto', 'manual']);
export type ModelRoutingMode = z.infer<typeof ModelRoutingModeSchema>;

export const DEFAULT_PROVIDER_MODELS: Record<ProviderId, string> = {
  mock: 'epistemic-mock-v1',
  google: 'gemini-4-hydrogen',
  openrouter: 'openrouter/free',
  openai: 'gpt-6.2-terra',
  anthropic: 'claude-sonnet-5-6',
};

/**
 * Non-secret provider configuration.
 * API keys are NEVER stored in this schema, IndexedDB, or exported cartridges;
 * they reside exclusively in the dedicated localStorage BYOK key store.
 */
export const ProviderSettingsSchema = z.object({
  activeProvider: ProviderIdSchema.default('mock'),
  routingMode: ModelRoutingModeSchema.default('auto'),
  models: z
    .object({
      mock: z.string().min(1).default(DEFAULT_PROVIDER_MODELS.mock),
      google: z.string().min(1).default(DEFAULT_PROVIDER_MODELS.google),
      openrouter: z.string().min(1).default(DEFAULT_PROVIDER_MODELS.openrouter),
      openai: z.string().min(1).default(DEFAULT_PROVIDER_MODELS.openai),
      anthropic: z.string().min(1).default(DEFAULT_PROVIDER_MODELS.anthropic),
    })
    .default(DEFAULT_PROVIDER_MODELS),
});
export type ProviderSettings = z.infer<typeof ProviderSettingsSchema>;

export const SessionRecordSchema = z.object({
  id: z.string().min(1),
  profileId: z.string().min(1),
  graphId: z.string().min(1),
  targetNodeId: z.string().min(1),
  mode: SessionModeSchema,
  format: ChallengeFormatSchema.optional(),
  practiceSummary: PracticeAttemptSummarySchema.optional(),
  providerId: ProviderIdSchema,
  messages: z.array(ChatMessageSchema),
  diff: CartographerDiffSchema,
  selfConfidence: SelfConfidenceSchema.optional(),
  completedAt: z.iso.datetime(),
});
export type SessionRecord = z.infer<typeof SessionRecordSchema>;
