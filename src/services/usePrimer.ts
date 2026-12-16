import { useCallback, useEffect, useRef, useState } from 'react';
import { MissingApiKeyError, streamNodePrimer } from '../agents';
import { sampleFunctionSeries } from '../engine';
import type { NodePrimer, ProviderId, SessionContext } from '../schema';
import { getDefaultAtlasStore, type AtlasPersistenceStore } from '../storage';

export { sampleFunctionSeries, type AtlasPersistenceStore };

export type UsePrimerOptions = {
  profileId: string;
  graphId: string;
  sessionContext: SessionContext;
  providerId: ProviderId;
  modelId: string;
  apiKey: string | null;
  store?: AtlasPersistenceStore;
  mockChunkDelayMs?: number;
};

/**
 * Orchestrates local IndexedDB caching and single-pass live streaming of
 * expository NodePrimers. Never mutates node proficiency or retention.
 */
export function usePrimer({
  profileId,
  graphId,
  sessionContext,
  providerId,
  modelId,
  apiKey,
  store,
  mockChunkDelayMs,
}: UsePrimerOptions) {
  const persistence = store ?? getDefaultAtlasStore();
  const [primer, setPrimer] = useState<NodePrimer | null>(null);
  const [streamingBody, setStreamingBody] = useState<string>('');
  const [isStreaming, setIsStreaming] = useState<boolean>(true);
  const [isFromCache, setIsFromCache] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [isMissingKeyError, setIsMissingKeyError] = useState<boolean>(false);

  const abortRef = useRef<AbortController | null>(null);
  const latestContextRef = useRef<SessionContext>(sessionContext);
  latestContextRef.current = sessionContext;

  const targetNodeId = sessionContext.targetNode.id;
  const audienceLevel = sessionContext.pedagogicalConstraints.audienceLevel;

  const generateFresh = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setPrimer(null);
    setStreamingBody('');
    setIsStreaming(true);
    setIsFromCache(false);
    setError(null);
    setIsMissingKeyError(false);

    try {
      const generated = await streamNodePrimer({
        context: latestContextRef.current,
        providerId,
        modelId,
        apiKey,
        signal: controller.signal,
        mockChunkDelayMs,
        onToken: (chunk) => {
          if (!controller.signal.aborted) {
            setStreamingBody((prev) => prev + chunk);
          }
        },
      });

      if (controller.signal.aborted) return;

      await persistence.savePrimerForNode(profileId, graphId, generated);
      setPrimer(generated);
      setStreamingBody(generated.markdownBody);
      setIsFromCache(false);
    } catch (err) {
      if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        return;
      }
      if (err instanceof MissingApiKeyError) {
        setIsMissingKeyError(true);
      }
      setError(err instanceof Error ? err.message : 'Failed to stream expository primer.');
    } finally {
      if (!controller.signal.aborted) {
        setIsStreaming(false);
      }
    }
  }, [apiKey, graphId, mockChunkDelayMs, modelId, persistence, profileId, providerId]);

  useEffect(() => {
    let cancelled = false;
    abortRef.current?.abort();

    setIsStreaming(true);
    setError(null);
    setIsMissingKeyError(false);

    void (async () => {
      try {
        const cached = await persistence.getPrimerForNode(profileId, graphId, targetNodeId);
        if (cancelled) return;

        if (cached && cached.audienceLevel === audienceLevel) {
          setPrimer(cached);
          setStreamingBody(cached.markdownBody);
          setIsFromCache(true);
          setIsStreaming(false);
          return;
        }
      } catch {
        // Fall through to streaming generation on cache read error
      }

      if (!cancelled) {
        await generateFresh();
      }
    })();

    return () => {
      cancelled = true;
      abortRef.current?.abort();
    };
  }, [audienceLevel, generateFresh, graphId, persistence, profileId, targetNodeId]);

  return {
    primer,
    streamingBody,
    isStreaming,
    isFromCache,
    error,
    isMissingKeyError,
    regenerate: generateFresh,
  };
}
