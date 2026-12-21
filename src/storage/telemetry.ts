import {
  LlmUsageEventSchema,
  type LlmUsageEvent,
  type ModelRoutingMode,
  type ProviderId,
} from '../schema';

export const TELEMETRY_EVENTS_STORAGE_KEY = 'epistemic-atlas:llm-telemetry:v1';
export const MAX_STORED_TELEMETRY_EVENTS = 200;

export type TelemetryBucketSummary = {
  key: string;
  label: string;
  calls: number;
  okCalls: number;
  fallbackCalls: number;
  tokenSampleCalls: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalReasoningTokens: number;
  totalTokens: number;
  avgInputTokens: number | null;
  avgOutputTokens: number | null;
  avgReasoningTokens: number | null;
  avgTotalTokens: number | null;
  avgLatencyMs: number;
  avgTtftMs: number | null;
};

function getStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return null;
    }
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Reads the rolling local telemetry log from `localStorage`.
 * Strictly local-only: never written to IndexedDB or exported cartridges.
 */
export function getLlmTelemetryEvents(): LlmUsageEvent[] {
  const storage = getStorage();
  if (!storage) return [];

  try {
    const raw = storage.getItem(TELEMETRY_EVENTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: LlmUsageEvent[] = [];
    for (const item of parsed) {
      const checked = LlmUsageEventSchema.safeParse(item);
      if (checked.success) {
        valid.push(checked.data);
      }
    }
    return valid.slice(-MAX_STORED_TELEMETRY_EVENTS);
  } catch {
    return [];
  }
}

export function appendLlmTelemetryEvent(event: LlmUsageEvent): LlmUsageEvent[] {
  const validated = LlmUsageEventSchema.parse(event);
  const next = [...getLlmTelemetryEvents(), validated].slice(-MAX_STORED_TELEMETRY_EVENTS);
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(TELEMETRY_EVENTS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota or private-mode errors
    }
  }
  return next;
}

export function clearLlmTelemetryEvents(): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(TELEMETRY_EVENTS_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

function buildBucket(key: string, label: string, events: readonly LlmUsageEvent[]): TelemetryBucketSummary {
  const calls = events.length;
  let okCalls = 0;
  let fallbackCalls = 0;
  let tokenSampleCalls = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalReasoningTokens = 0;
  let totalTokens = 0;
  let totalLatencyMs = 0;
  let ttftCount = 0;
  let totalTtftMs = 0;

  for (const event of events) {
    if (event.ok) okCalls += 1;
    if (event.fallbackUsed) fallbackCalls += 1;
    totalLatencyMs += event.latencyMs;

    if (typeof event.ttftMs === 'number') {
      ttftCount += 1;
      totalTtftMs += event.ttftMs;
    }

    const resolvedTotal =
      event.totalTokens ??
      (event.inputTokens !== undefined || event.outputTokens !== undefined
        ? (event.inputTokens ?? 0) + (event.outputTokens ?? 0)
        : undefined);

    if (resolvedTotal !== undefined) {
      tokenSampleCalls += 1;
      totalInputTokens += event.inputTokens ?? 0;
      totalOutputTokens += event.outputTokens ?? 0;
      totalReasoningTokens += event.reasoningTokens ?? 0;
      totalTokens += resolvedTotal;
    }
  }

  return {
    key,
    label,
    calls,
    okCalls,
    fallbackCalls,
    tokenSampleCalls,
    totalInputTokens,
    totalOutputTokens,
    totalReasoningTokens,
    totalTokens,
    avgInputTokens: tokenSampleCalls > 0 ? Math.round(totalInputTokens / tokenSampleCalls) : null,
    avgOutputTokens: tokenSampleCalls > 0 ? Math.round(totalOutputTokens / tokenSampleCalls) : null,
    avgReasoningTokens:
      tokenSampleCalls > 0 ? Math.round(totalReasoningTokens / tokenSampleCalls) : null,
    avgTotalTokens: tokenSampleCalls > 0 ? Math.round(totalTokens / tokenSampleCalls) : null,
    avgLatencyMs: calls > 0 ? Math.round(totalLatencyMs / calls) : 0,
    avgTtftMs: ttftCount > 0 ? Math.round(totalTtftMs / ttftCount) : null,
  };
}

export function summarizeTelemetryByRoutingMode(
  events: readonly LlmUsageEvent[],
  filterProviderId?: ProviderId,
): Record<ModelRoutingMode, TelemetryBucketSummary> {
  const scoped = filterProviderId
    ? events.filter((event) => event.providerId === filterProviderId)
    : events;
  return {
    auto: buildBucket(
      'auto',
      'Auto (Tiered)',
      scoped.filter((event) => event.routingMode === 'auto'),
    ),
    manual: buildBucket(
      'manual',
      'Manual Override',
      scoped.filter((event) => event.routingMode === 'manual'),
    ),
  };
}

export function summarizeTelemetryByModel(
  events: readonly LlmUsageEvent[],
  filterProviderId?: ProviderId,
): TelemetryBucketSummary[] {
  const scoped = filterProviderId
    ? events.filter((event) => event.providerId === filterProviderId)
    : events;
  const grouped = new Map<string, LlmUsageEvent[]>();
  for (const event of scoped) {
    const key = `${event.providerId}:${event.modelId}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.push(event);
    } else {
      grouped.set(key, [event]);
    }
  }

  return Array.from(grouped.entries())
    .map(([key, list]) => buildBucket(key, list[0]!.modelId, list))
    .sort((a, b) => b.calls - a.calls || a.label.localeCompare(b.label));
}
