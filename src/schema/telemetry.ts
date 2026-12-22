import { z } from 'zod';
import {
  AgentTaskRoleSchema,
  ModelRoutingModeSchema,
  ModelTierSchema,
  ProviderIdSchema,
} from './provider';

export const TelemetrySourceSchema = z.enum(['live', 'benchmark']);
export type TelemetrySource = z.infer<typeof TelemetrySourceSchema>;

/**
 * Local-only per-call LLM token & latency telemetry record.
 * Stored strictly in `localStorage` (rolling buffer) and NEVER persisted to IndexedDB
 * or exported `.json` knowledge cartridges. Contains zero API keys, prompts, or chat text.
 */
export const LlmUsageEventSchema = z.object({
  id: z.string().min(1),
  timestamp: z.string().datetime(),
  source: TelemetrySourceSchema.default('live'),
  providerId: ProviderIdSchema,
  modelId: z.string().min(1),
  taskRole: AgentTaskRoleSchema,
  tier: ModelTierSchema,
  routingMode: ModelRoutingModeSchema,
  inputTokens: z.number().int().min(0).optional(),
  cachedInputTokens: z.number().int().min(0).optional(),
  outputTokens: z.number().int().min(0).optional(),
  textOutputTokens: z.number().int().min(0).optional(),
  reasoningTokens: z.number().int().min(0).optional(),
  totalTokens: z.number().int().min(0).optional(),
  latencyMs: z.number().int().min(0),
  ttftMs: z.number().int().min(0).optional(),
  attempts: z.number().int().min(1).optional(),
  usedJsonFallback: z.boolean().optional(),
  fallbackUsed: z.boolean().default(false),
  ok: z.boolean().default(true),
  errorLabel: z.string().max(160).optional(),
});
export type LlmUsageEvent = z.infer<typeof LlmUsageEventSchema>;

export const BenchmarkTaskResultSchema = z.object({
  taskRole: AgentTaskRoleSchema,
  label: z.string().min(1),
  modelId: z.string().min(1),
  tier: ModelTierSchema,
  inputTokens: z.number().int().min(0).optional(),
  outputTokens: z.number().int().min(0).optional(),
  reasoningTokens: z.number().int().min(0).optional(),
  totalTokens: z.number().int().min(0).optional(),
  latencyMs: z.number().int().min(0),
  ttftMs: z.number().int().min(0).optional(),
  fallbackUsed: z.boolean().default(false),
  ok: z.boolean(),
  detail: z.string().optional(),
});
export type BenchmarkTaskResult = z.infer<typeof BenchmarkTaskResultSchema>;

export const BenchmarkArmReportSchema = z.object({
  armLabel: z.string().min(1),
  routingMode: ModelRoutingModeSchema,
  tasks: z.array(BenchmarkTaskResultSchema),
  totalInputTokens: z.number().int().min(0),
  totalOutputTokens: z.number().int().min(0),
  totalReasoningTokens: z.number().int().min(0),
  totalTokens: z.number().int().min(0),
  totalLatencyMs: z.number().int().min(0),
  avgTtftMs: z.number().int().min(0).optional(),
  allSucceeded: z.boolean(),
});
export type BenchmarkArmReport = z.infer<typeof BenchmarkArmReportSchema>;

export const BenchmarkComparisonSchema = z.object({
  ranAt: z.string().datetime(),
  providerId: ProviderIdSchema,
  baselineModelId: z.string().min(1),
  autoArm: BenchmarkArmReportSchema,
  baselineArm: BenchmarkArmReportSchema,
});
export type BenchmarkComparison = z.infer<typeof BenchmarkComparisonSchema>;
