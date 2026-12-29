import { useCallback, useEffect, useRef, useState } from 'react';
import {
  MissingApiKeyError,
  evaluateSessionTranscript,
  streamTutorTurn,
} from '../agents';
import type {
  CartographerDiff,
  ChallengeFormat,
  ChatMessage,
  KnowledgeNode,
  ModelRoutingMode,
  PracticeAttemptSummary,
  ProviderId,
  SelfConfidence,
  SessionContext,
  SessionMode,
} from '../schema';
import type { RigorShiftDecision, SessionEvaluationOutcome } from './useAtlasState';

export type ChallengeEvaluationReport = {
  diff: CartographerDiff;
  beforeNode: KnowledgeNode;
  afterNode: KnowledgeNode;
  rigorShift?: RigorShiftDecision;
};

export type UseChallengeSessionOptions = {
  enabled?: boolean;
  sessionContext: SessionContext;
  existingNodeIds: readonly string[];
  providerId: ProviderId;
  modelId: string;
  fallbackModelIds?: readonly string[];
  evalModelId?: string;
  evalFallbackModelIds?: readonly string[];
  routingMode?: ModelRoutingMode;
  apiKey: string | null;
  mockChunkDelayMs?: number;
  onCommitEvaluation: (params: {
    diff: CartographerDiff;
    messages: readonly ChatMessage[];
    mode: SessionMode;
    format?: ChallengeFormat;
    practiceSummary?: PracticeAttemptSummary;
    providerId: ProviderId;
    selfConfidence?: SelfConfidence;
  }) => Promise<SessionEvaluationOutcome>;
};

export function useChallengeSession({
  enabled = true,
  sessionContext,
  existingNodeIds,
  providerId,
  modelId,
  fallbackModelIds,
  evalModelId,
  evalFallbackModelIds,
  routingMode,
  apiKey,
  mockChunkDelayMs,
  onCommitEvaluation,
}: UseChallengeSessionOptions) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [streamingText, setStreamingText] = useState<string>('');
  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [isModelReasoning, setIsModelReasoning] = useState<boolean>(false);
  const [isEvaluating, setIsEvaluating] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [isMissingKeyError, setIsMissingKeyError] = useState<boolean>(false);
  const [evaluation, setEvaluation] = useState<ChallengeEvaluationReport | null>(null);
  const [addedCandidateIds, setAddedCandidateIds] = useState<string[]>([]);
  const [lastServedModel, setLastServedModel] = useState<{
    modelId: string;
    fallbackUsed: boolean;
  } | null>(null);
  const [restartNonce, setRestartNonce] = useState<number>(0);

  const abortRef = useRef<AbortController | null>(null);
  const latestSessionContextRef = useRef<SessionContext>(sessionContext);
  latestSessionContextRef.current = sessionContext;

  const frozenContextRef = useRef<SessionContext>(sessionContext);
  const targetNodeId = sessionContext.targetNode.id;

  const runTutorTurn = useCallback(
    async (contextToUse: SessionContext, history: readonly ChatMessage[]) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setIsStreaming(true);
      setIsModelReasoning(false);
      setStreamingText('');
      setError(null);
      setIsMissingKeyError(false);

      try {
        const reply = await streamTutorTurn({
          context: contextToUse,
          messages: history,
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
              setStreamingText((prev) => prev + chunk);
            }
          },
        });

        if (controller.signal.aborted) return;

        const assistantMessage: ChatMessage = {
          role: 'assistant',
          content: reply,
          timestamp: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, assistantMessage]);
        setStreamingText('');
      } catch (err) {
        if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
          return;
        }
        if (err instanceof MissingApiKeyError) {
          setIsMissingKeyError(true);
        }
        setError(err instanceof Error ? err.message : 'Failed to stream tutor response.');
      } finally {
        if (!controller.signal.aborted) {
          setIsStreaming(false);
          setIsModelReasoning(false);
        }
      }
    },
    [apiKey, fallbackModelIds, mockChunkDelayMs, modelId, providerId, routingMode],
  );

  // Start a fresh Socratic session when target node, provider, or explicit restart changes.
  // StrictMode-safe: cleanup aborts the first mount's stream and the second mount starts cleanly.
  useEffect(() => {
    if (!enabled) {
      abortRef.current?.abort();
      setIsStreaming(false);
      setIsModelReasoning(false);
      return;
    }

    const snapshot = latestSessionContextRef.current;
    frozenContextRef.current = snapshot;

    setMessages([]);
    setStreamingText('');
    setEvaluation(null);
    setAddedCandidateIds([]);
    setLastServedModel(null);
    setError(null);
    setIsMissingKeyError(false);

    void runTutorTurn(snapshot, []);

    return () => {
      abortRef.current?.abort();
    };
  }, [enabled, targetNodeId, providerId, restartNonce, runTutorTurn]);

  const sendMessage = useCallback(
    async (rawInput: string) => {
      const trimmed = rawInput.trim();
      if (!trimmed || isStreaming || isEvaluating) return;

      const userMessage: ChatMessage = {
        role: 'user',
        content: trimmed,
        timestamp: new Date().toISOString(),
      };

      const nextHistory = [...messages, userMessage];
      setMessages(nextHistory);
      await runTutorTurn(frozenContextRef.current, nextHistory);
    },
    [isEvaluating, isStreaming, messages, runTutorTurn],
  );

  const completeAndEvaluate = useCallback(async (selfConfidence?: SelfConfidence) => {
    if (isStreaming || isEvaluating) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsEvaluating(true);
    setError(null);
    setIsMissingKeyError(false);

    try {
      const contextSnapshot = frozenContextRef.current;
      const diff = await evaluateSessionTranscript({
        context: contextSnapshot,
        messages,
        existingNodeIds,
        providerId,
        modelId: evalModelId ?? modelId,
        fallbackModelIds: evalFallbackModelIds ?? fallbackModelIds,
        routingMode,
        apiKey,
        signal: controller.signal,
        onUsage: (evt) => {
          if (evt.ok && !controller.signal.aborted) {
            setLastServedModel({ modelId: evt.modelId, fallbackUsed: evt.fallbackUsed });
          }
        },
      });

      if (controller.signal.aborted) return;

      const outcome = await onCommitEvaluation({
        diff,
        messages,
        mode: contextSnapshot.sessionMode,
        format: 'socratic',
        providerId,
        ...(selfConfidence ? { selfConfidence } : {}),
      });

      setEvaluation({
        diff,
        beforeNode: outcome.beforeNode,
        afterNode: outcome.afterNode,
        ...(outcome.rigorShift ? { rigorShift: outcome.rigorShift } : {}),
      });
    } catch (err) {
      if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        return;
      }
      if (err instanceof MissingApiKeyError) {
        setIsMissingKeyError(true);
      }
      setError(err instanceof Error ? err.message : 'Cartographer evaluation failed.');
    } finally {
      if (!controller.signal.aborted) {
        setIsEvaluating(false);
      }
    }
  }, [
    apiKey,
    evalFallbackModelIds,
    evalModelId,
    existingNodeIds,
    fallbackModelIds,
    isEvaluating,
    isStreaming,
    messages,
    modelId,
    onCommitEvaluation,
    providerId,
    routingMode,
  ]);

  const cancelStreaming = useCallback(() => {
    if (!isStreaming) return;
    abortRef.current?.abort();
    setIsStreaming(false);
    setIsModelReasoning(false);
    setStreamingText('');
    setError('Response canceled. Click Retry or switch models in Provider Settings.');
  }, [isStreaming]);

  const retryLastTurn = useCallback(() => {
    if (isStreaming || isEvaluating) return;
    void runTutorTurn(frozenContextRef.current, messages);
  }, [isEvaluating, isStreaming, messages, runTutorTurn]);

  const restartSession = useCallback(() => {
    setRestartNonce((prev) => prev + 1);
  }, []);

  const markCandidateAdded = useCallback((candidateId: string) => {
    setAddedCandidateIds((prev) => (prev.includes(candidateId) ? prev : [...prev, candidateId]));
  }, []);

  const userTurnCount = messages.filter((m) => m.role === 'user').length;

  return {
    activeContext: frozenContextRef.current,
    messages,
    streamingText,
    isStreaming,
    isModelReasoning,
    isEvaluating,
    error,
    isMissingKeyError,
    evaluation,
    addedCandidateIds,
    lastServedModel,
    userTurnCount,
    sendMessage,
    cancelStreaming,
    retryLastTurn,
    completeAndEvaluate,
    restartSession,
    markCandidateAdded,
  };
}
