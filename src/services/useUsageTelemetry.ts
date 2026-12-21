import { useCallback, useEffect, useMemo, useState } from 'react';
import { registerAgentUsageListener } from '../agents';
import type { LlmUsageEvent, ProviderId } from '../schema';
import {
  appendLlmTelemetryEvent,
  clearLlmTelemetryEvents,
  getLlmTelemetryEvents,
  summarizeTelemetryByModel,
  summarizeTelemetryByRoutingMode,
  type TelemetryBucketSummary,
} from '../storage';

export type { TelemetryBucketSummary };

/**
 * Subscribes to agent usage telemetry events, persists them in localStorage
 * (rolling buffer, strictly local-only), and exposes live summaries grouped by
 * routing mode (`auto` vs `manual`) and by model ID.
 */
export function useUsageTelemetry(activeProvider: ProviderId) {
  const [events, setEvents] = useState<LlmUsageEvent[]>(() => getLlmTelemetryEvents());

  useEffect(() => {
    return registerAgentUsageListener((event) => {
      const updated = appendLlmTelemetryEvent(event);
      setEvents(updated);
    });
  }, []);

  const clearTelemetry = useCallback(() => {
    clearLlmTelemetryEvents();
    setEvents([]);
  }, []);

  const providerEvents = useMemo(
    () => events.filter((event) => event.providerId === activeProvider),
    [activeProvider, events],
  );

  const routingSummary = useMemo(
    () => summarizeTelemetryByRoutingMode(events, activeProvider),
    [activeProvider, events],
  );

  const modelBreakdown = useMemo(
    () => summarizeTelemetryByModel(events, activeProvider),
    [activeProvider, events],
  );

  return {
    events,
    providerEvents,
    routingSummary,
    modelBreakdown,
    clearTelemetry,
  };
}
