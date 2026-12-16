import { useCallback, useEffect, useRef, useState } from 'react';
import { MissingApiKeyError, generateNodePrimer } from '../agents';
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
};

/**
 * Orchestrates local IndexedDB caching and on-demand BYOK/Mock generation of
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
}: UsePrimerOptions) {
  const persistence = store ?? getDefaultAtlasStore();
  const [primer, setPrimer] = useState<NodePrimer | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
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

    setIsLoading(true);
    setError(null);
    setIsMissingKeyError(false);

    try {
      const generated = await generateNodePrimer({
        context: latestContextRef.current,
        providerId,
        modelId,
        apiKey,
        signal: controller.signal,
      });

      if (controller.signal.aborted) return;

      await persistence.savePrimerForNode(profileId, graphId, generated);
      setPrimer(generated);
      setIsFromCache(false);
    } catch (err) {
      if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        return;
      }
      if (err instanceof MissingApiKeyError) {
        setIsMissingKeyError(true);
      }
      setError(err instanceof Error ? err.message : 'Failed to generate expository primer.');
    } finally {
      if (!controller.signal.aborted) {
        setIsLoading(false);
      }
    }
  }, [apiKey, graphId, modelId, persistence, profileId, providerId]);

  useEffect(() => {
    let cancelled = false;
    abortRef.current?.abort();

    setIsLoading(true);
    setError(null);
    setIsMissingKeyError(false);

    void (async () => {
      try {
        const cached = await persistence.getPrimerForNode(profileId, graphId, targetNodeId);
        if (cancelled) return;

        if (cached && cached.audienceLevel === audienceLevel) {
          setPrimer(cached);
          setIsFromCache(true);
          setIsLoading(false);
          return;
        }
      } catch {
        // Fall through to generation on cache read error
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
    isLoading,
    isFromCache,
    error,
    isMissingKeyError,
    regenerate: generateFresh,
  };
}
