import type { LanguageModelUsage } from 'ai';
import {
  DEFAULT_PROVIDER_MODELS,
  LlmUsageEventSchema,
  type AgentTaskRole,
  type LlmUsageEvent,
  type ModelRoutingMode,
  type ModelTier,
  type ProviderId,
  type TelemetrySource,
} from '../schema';

export type AgentUsageListener = (event: LlmUsageEvent) => void;

const usageListeners = new Set<AgentUsageListener>();
let eventCounter = 0;

/**
 * Registers a listener notified whenever any agent finishes (or fails) an LLM call.
 * Used by `src/services/` to persist local telemetry in `localStorage` without
 * creating a dependency from `src/agents/` to `src/storage/`.
 */
export function registerAgentUsageListener(listener: AgentUsageListener): () => void {
  usageListeners.add(listener);
  return () => {
    usageListeners.delete(listener);
  };
}

export function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export type NormalizedTokenUsage = {
  inputTokens?: number;
  cachedInputTokens?: number;
  outputTokens?: number;
  textOutputTokens?: number;
  reasoningTokens?: number;
  totalTokens?: number;
};

function cleanNonNegativeInt(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return undefined;
  }
  return Math.round(value);
}

/**
 * Normalizes Vercel AI SDK v7 `LanguageModelUsage` into flat integer token counters,
 * explicitly surfacing Gemini/OpenRouter thinking tokens (`outputTokenDetails.reasoningTokens`)
 * and cached prompt reads (`inputTokenDetails.cacheReadTokens`).
 */
export function extractNormalizedUsage(
  usage: Partial<LanguageModelUsage> | undefined | null,
): NormalizedTokenUsage {
  if (!usage) return {};

  const inputTokens = cleanNonNegativeInt(usage.inputTokens);
  const cachedInputTokens = cleanNonNegativeInt(usage.inputTokenDetails?.cacheReadTokens);
  const outputTokens = cleanNonNegativeInt(usage.outputTokens);
  const textOutputTokens = cleanNonNegativeInt(usage.outputTokenDetails?.textTokens);
  const reasoningTokens = cleanNonNegativeInt(usage.outputTokenDetails?.reasoningTokens);
  const rawTotal = cleanNonNegativeInt(usage.totalTokens);
  const totalTokens =
    rawTotal ??
    (inputTokens !== undefined && outputTokens !== undefined
      ? inputTokens + outputTokens
      : undefined);

  return {
    ...(inputTokens !== undefined ? { inputTokens } : {}),
    ...(cachedInputTokens !== undefined ? { cachedInputTokens } : {}),
    ...(outputTokens !== undefined ? { outputTokens } : {}),
    ...(textOutputTokens !== undefined ? { textOutputTokens } : {}),
    ...(reasoningTokens !== undefined ? { reasoningTokens } : {}),
    ...(totalTokens !== undefined ? { totalTokens } : {}),
  };
}

export function estimateMockTokens(text: string): number {
  return Math.max(1, Math.ceil(text.trim().length / 4));
}

export type EmitAgentUsageInput = {
  providerId: ProviderId;
  modelId?: string;
  taskRole: AgentTaskRole;
  tier: ModelTier;
  routingMode?: ModelRoutingMode;
  source?: TelemetrySource;
  usage?: NormalizedTokenUsage;
  latencyMs: number;
  ttftMs?: number;
  attempts?: number;
  usedJsonFallback?: boolean;
  fallbackUsed?: boolean;
  ok: boolean;
  errorLabel?: string;
  onUsage?: (event: LlmUsageEvent) => void;
};

export function emitAgentUsage(input: EmitAgentUsageInput): LlmUsageEvent {
  eventCounter += 1;
  const resolvedModelId = input.modelId?.trim() || DEFAULT_PROVIDER_MODELS[input.providerId];
  const event = LlmUsageEventSchema.parse({
    id: `usage_${Date.now()}_${eventCounter}`,
    timestamp: new Date().toISOString(),
    source: input.source ?? 'live',
    providerId: input.providerId,
    modelId: resolvedModelId,
    taskRole: input.taskRole,
    tier: input.tier,
    routingMode: input.routingMode ?? 'auto',
    ...(input.usage ?? {}),
    latencyMs: Math.max(0, Math.round(input.latencyMs)),
    ...(input.ttftMs !== undefined ? { ttftMs: Math.max(0, Math.round(input.ttftMs)) } : {}),
    ...(input.attempts !== undefined ? { attempts: Math.max(1, Math.round(input.attempts)) } : {}),
    ...(input.usedJsonFallback !== undefined ? { usedJsonFallback: input.usedJsonFallback } : {}),
    fallbackUsed: Boolean(input.fallbackUsed),
    ok: input.ok,
    ...(input.errorLabel ? { errorLabel: input.errorLabel.slice(0, 160) } : {}),
  });

  try {
    input.onUsage?.(event);
  } catch {
    // Telemetry callback must never disrupt agent execution
  }

  for (const listener of usageListeners) {
    try {
      listener(event);
    } catch {
      // Telemetry listeners must never disrupt agent execution
    }
  }

  return event;
}
