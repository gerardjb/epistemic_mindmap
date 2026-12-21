import { useCallback, useEffect, useRef, useState } from 'react';
import { MissingApiKeyError, generateRemediationPlan } from '../agents';
import type {
  ModelRoutingMode,
  ProviderId,
  ReasoningQuality,
  RemediationOrigin,
  RemediationPlan,
  SessionContext,
} from '../schema';

export type UseRemediationOptions = {
  sessionContext: SessionContext;
  origin: RemediationOrigin;
  existingNodeIds: readonly string[];
  providerId: ProviderId;
  modelId: string;
  fallbackModelIds?: readonly string[];
  routingMode?: ModelRoutingMode;
  apiKey?: string | null;
};

export type RequestRemediationInput = {
  misconceptions?: readonly string[];
  evidenceSummary?: string;
  reasoningQuality?: ReasoningQuality;
  learnerQuestions?: readonly string[];
};

export function useRemediation({
  sessionContext,
  origin,
  existingNodeIds,
  providerId,
  modelId,
  fallbackModelIds,
  routingMode,
  apiKey,
}: UseRemediationOptions) {
  const [plan, setPlan] = useState<RemediationPlan | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isMissingKeyError, setIsMissingKeyError] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);

  const reset = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    requestIdRef.current += 1;
    setPlan(null);
    setIsLoading(false);
    setError(null);
    setIsMissingKeyError(false);
  }, []);

  // Automatically clear any stale plan when switching target node or drawer origin.
  useEffect(() => {
    reset();
  }, [sessionContext.targetNode.id, origin, reset]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const cancel = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsLoading(false);
  }, []);

  const requestPlan = useCallback(
    async (input?: RequestRemediationInput): Promise<RemediationPlan | null> => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      const myRequestId = requestIdRef.current + 1;
      requestIdRef.current = myRequestId;

      setIsLoading(true);
      setError(null);
      setIsMissingKeyError(false);

      try {
        const result = await generateRemediationPlan({
          context: sessionContext,
          origin,
          existingNodeIds,
          misconceptions: input?.misconceptions,
          evidenceSummary: input?.evidenceSummary,
          reasoningQuality: input?.reasoningQuality,
          learnerQuestions: input?.learnerQuestions,
          providerId,
          modelId,
          fallbackModelIds,
          routingMode,
          apiKey,
          signal: controller.signal,
        });

        if (requestIdRef.current !== myRequestId) return null;
        setPlan(result);
        return result;
      } catch (err) {
        if (
          controller.signal.aborted ||
          requestIdRef.current !== myRequestId ||
          (err instanceof Error && err.name === 'AbortError')
        ) {
          return null;
        }
        setIsMissingKeyError(err instanceof MissingApiKeyError);
        setError(
          err instanceof Error
            ? err.message
            : 'Failed to generate prerequisite remediation plan.',
        );
        return null;
      } finally {
        if (requestIdRef.current === myRequestId) {
          setIsLoading(false);
          abortControllerRef.current = null;
        }
      }
    },
    [apiKey, existingNodeIds, fallbackModelIds, modelId, origin, providerId, routingMode, sessionContext],
  );

  return {
    plan,
    isLoading,
    error,
    isMissingKeyError,
    requestPlan,
    cancel,
    reset,
  };
}
