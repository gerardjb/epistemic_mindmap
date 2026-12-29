import { useCallback, useEffect, useRef, useState } from 'react';
import { MissingApiKeyError, streamNodePrimer, streamPrimerFollowUp } from '../agents';
import { sampleFunctionSeries } from '../engine';
import {
  NodePrimerSchema,
  type ChatMessage,
  type ModelRoutingMode,
  type NodePrimer,
  type ProviderId,
  type SessionContext,
  type VisualBlockType,
} from '../schema';
import { getDefaultAtlasStore, type AtlasPersistenceStore } from '../storage';

export { sampleFunctionSeries, type AtlasPersistenceStore };

export type UsePrimerOptions = {
  profileId: string;
  graphId: string;
  sessionContext: SessionContext;
  providerId: ProviderId;
  modelId: string;
  fallbackModelIds?: readonly string[];
  fastDecisionModelId?: string;
  routingMode?: ModelRoutingMode;
  apiKey: string | null;
  store?: AtlasPersistenceStore;
  mockChunkDelayMs?: number;
};

/**
 * Orchestrates local IndexedDB caching, single-pass live streaming, and interactive
 * learner-steered follow-ups (including explicit map/plot/diagram/timeline requests)
 * for expository NodePrimers. Never mutates node proficiency or retention.
 */
export function usePrimer({
  profileId,
  graphId,
  sessionContext,
  providerId,
  modelId,
  fallbackModelIds,
  fastDecisionModelId,
  routingMode,
  apiKey,
  store,
  mockChunkDelayMs,
}: UsePrimerOptions) {
  const persistence = store ?? getDefaultAtlasStore();
  const [primer, setPrimer] = useState<NodePrimer | null>(null);
  const [streamingBody, setStreamingBody] = useState<string>('');
  const [isStreaming, setIsStreaming] = useState<boolean>(true);
  const [isModelReasoning, setIsModelReasoning] = useState<boolean>(false);
  const [followUps, setFollowUps] = useState<ChatMessage[]>([]);
  const [streamingFollowUp, setStreamingFollowUp] = useState<string>('');
  const [isFollowUpStreaming, setIsFollowUpStreaming] = useState<boolean>(false);
  const [isFromCache, setIsFromCache] = useState<boolean>(false);
  const [lastServedModel, setLastServedModel] = useState<{
    modelId: string;
    fallbackUsed: boolean;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isMissingKeyError, setIsMissingKeyError] = useState<boolean>(false);

  const abortRef = useRef<AbortController | null>(null);
  const latestContextRef = useRef<SessionContext>(sessionContext);
  latestContextRef.current = sessionContext;
  const primerRef = useRef<NodePrimer | null>(null);
  primerRef.current = primer;
  const followUpsRef = useRef<ChatMessage[]>([]);
  followUpsRef.current = followUps;

  const targetNodeId = sessionContext.targetNode.id;
  const audienceLevel = sessionContext.pedagogicalConstraints.audienceLevel;
  const rigorLevel = sessionContext.pedagogicalConstraints.rigorLevel;

  const generateFresh = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setPrimer(null);
    primerRef.current = null;
    setStreamingBody('');
    setFollowUps([]);
    followUpsRef.current = [];
    setStreamingFollowUp('');
    setIsFollowUpStreaming(false);
    setIsModelReasoning(false);
    setIsStreaming(true);
    setIsFromCache(false);
    setError(null);
    setIsMissingKeyError(false);

    try {
      const generated = await streamNodePrimer({
        context: latestContextRef.current,
        providerId,
        modelId,
        fallbackModelIds,
        routingMode,
        apiKey,
        signal: controller.signal,
        mockChunkDelayMs,
        onUsage: (evt) => {
          if (evt.ok && !controller.signal.aborted) {
            setLastServedModel({ modelId: evt.modelId, fallbackUsed: evt.fallbackUsed });
          }
        },
        onReasoningDelta: () => {
          if (!controller.signal.aborted) {
            setIsModelReasoning(true);
          }
        },
        onToken: (chunk) => {
          if (!controller.signal.aborted) {
            setIsModelReasoning(false);
            setStreamingBody((prev) => prev + chunk);
          }
        },
      });

      if (controller.signal.aborted) return;

      await persistence.savePrimerForNode(profileId, graphId, generated);
      setPrimer(generated);
      primerRef.current = generated;
      setStreamingBody(generated.markdownBody);
      setFollowUps(generated.followUps);
      followUpsRef.current = generated.followUps;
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
        setIsModelReasoning(false);
      }
    }
  }, [apiKey, fallbackModelIds, graphId, mockChunkDelayMs, modelId, persistence, profileId, providerId, routingMode]);

  const askFollowUp = useCallback(
    async (rawRequest: string, requestedVisualType?: VisualBlockType) => {
      const trimmed = rawRequest.trim();
      const activePrimer = primerRef.current;
      if (!trimmed || !activePrimer || isStreaming || isFollowUpStreaming) return;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const userMsg: ChatMessage = {
        role: 'user',
        content: trimmed,
        timestamp: new Date().toISOString(),
      };

      const historyBefore = followUpsRef.current;
      const withUser = [...historyBefore, userMsg];
      setFollowUps(withUser);
      followUpsRef.current = withUser;
      setStreamingFollowUp('');
      setIsModelReasoning(false);
      setIsFollowUpStreaming(true);
      setError(null);
      setIsMissingKeyError(false);

      try {
        const reply = await streamPrimerFollowUp({
          context: latestContextRef.current,
          primerMarkdown: activePrimer.markdownBody,
          followUpHistory: historyBefore,
          userRequest: trimmed,
          requestedVisualType,
          providerId,
          modelId,
          fallbackModelIds,
          fastDecisionModelId,
          routingMode,
          apiKey,
          signal: controller.signal,
          mockChunkDelayMs,
          onUsage: (evt) => {
            if (evt.ok && !controller.signal.aborted) {
              setLastServedModel({ modelId: evt.modelId, fallbackUsed: evt.fallbackUsed });
            }
          },
          onReasoningDelta: () => {
            if (!controller.signal.aborted) {
              setIsModelReasoning(true);
            }
          },
          onToken: (chunk) => {
            if (!controller.signal.aborted) {
              setIsModelReasoning(false);
              setStreamingFollowUp((prev) => prev + chunk);
            }
          },
        });

        if (controller.signal.aborted) return;

        const assistantMsg: ChatMessage = {
          role: 'assistant',
          content: reply,
          timestamp: new Date().toISOString(),
        };

        const updatedFollowUps = [...withUser, assistantMsg];
        setFollowUps(updatedFollowUps);
        followUpsRef.current = updatedFollowUps;
        setStreamingFollowUp('');

        const updatedPrimer = NodePrimerSchema.parse({
          ...activePrimer,
          followUps: updatedFollowUps,
        });
        setPrimer(updatedPrimer);
        primerRef.current = updatedPrimer;
        await persistence.savePrimerForNode(profileId, graphId, updatedPrimer);
      } catch (err) {
        if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
          return;
        }
        if (err instanceof MissingApiKeyError) {
          setIsMissingKeyError(true);
        }
        setError(err instanceof Error ? err.message : 'Failed to stream expository follow-up.');
      } finally {
        if (!controller.signal.aborted) {
          setIsFollowUpStreaming(false);
          setIsModelReasoning(false);
        }
      }
    },
    [
      apiKey,
      fallbackModelIds,
      fastDecisionModelId,
      graphId,
      isFollowUpStreaming,
      isStreaming,
      mockChunkDelayMs,
      modelId,
      persistence,
      profileId,
      providerId,
      routingMode,
    ],
  );

  useEffect(() => {
    let cancelled = false;
    abortRef.current?.abort();

    setIsStreaming(true);
    setStreamingFollowUp('');
    setIsFollowUpStreaming(false);
    setLastServedModel(null);
    setError(null);
    setIsMissingKeyError(false);

    void (async () => {
      try {
        const cached = await persistence.getPrimerForNode(profileId, graphId, targetNodeId);
        if (cancelled) return;

        if (
          cached &&
          cached.audienceLevel === audienceLevel &&
          (!rigorLevel || cached.rigorLevel === rigorLevel)
        ) {
          setPrimer(cached);
          primerRef.current = cached;
          setStreamingBody(cached.markdownBody);
          setFollowUps(cached.followUps);
          followUpsRef.current = cached.followUps;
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
  }, [audienceLevel, generateFresh, graphId, persistence, profileId, rigorLevel, targetNodeId]);

  const cancelStreaming = useCallback(() => {
    if (!isStreaming && !isFollowUpStreaming) return;
    abortRef.current?.abort();
    setIsStreaming(false);
    setIsFollowUpStreaming(false);
    setIsModelReasoning(false);
    setStreamingFollowUp('');
    setError('Stream canceled. Click Retry or switch models in Provider Settings.');
  }, [isFollowUpStreaming, isStreaming]);

  return {
    primer,
    streamingBody,
    isStreaming,
    isModelReasoning,
    followUps,
    streamingFollowUp,
    isFollowUpStreaming,
    isFromCache,
    lastServedModel,
    error,
    isMissingKeyError,
    regenerate: generateFresh,
    cancelStreaming,
    askFollowUp,
  };
}
