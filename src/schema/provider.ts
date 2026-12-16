import { z } from 'zod';
import { CartographerDiffSchema, ChatMessageSchema, SessionModeSchema } from './session';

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

export const DEFAULT_PROVIDER_MODELS: Record<ProviderId, string> = {
  mock: 'epistemic-mock-v1',
  google: 'gemini-2.5-flash',
  openrouter: 'anthropic/claude-3.5-sonnet',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-3-5-sonnet-latest',
};

/**
 * Non-secret provider configuration.
 * API keys are NEVER stored in this schema, IndexedDB, or exported cartridges;
 * they reside exclusively in the dedicated localStorage BYOK key store.
 */
export const ProviderSettingsSchema = z.object({
  activeProvider: ProviderIdSchema.default('mock'),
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
  providerId: ProviderIdSchema,
  messages: z.array(ChatMessageSchema),
  diff: CartographerDiffSchema,
  completedAt: z.iso.datetime(),
});
export type SessionRecord = z.infer<typeof SessionRecordSchema>;
