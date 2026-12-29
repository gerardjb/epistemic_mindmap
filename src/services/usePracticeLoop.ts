import { useCallback, useEffect, useRef, useState } from 'react';
import { MissingApiKeyError, generatePracticeBatch } from '../agents';
import {
  buildPracticeCartographerDiff,
  evaluatePracticeRun,
  gradeDrillAnswer,
  gradeMcqAnswer,
  type DrillGradeResult,
  type McqGradeResult,
} from '../engine';
import type {
  CartographerDiff,
  ChallengeFormat,
  ChatMessage,
  DrillBatch,
  DrillItem,
  McqBatch,
  McqItem,
  PracticeAttemptSummary,
  PracticeFormat,
  PracticeItemResult,
  ProviderId,
  SessionContext,
  SessionMode,
} from '../schema';
import type { SessionEvaluationOutcome } from './useAtlasState';

export type PracticeCommitParams = {
  diff: CartographerDiff;
  messages: readonly ChatMessage[];
  mode: SessionMode;
  format: ChallengeFormat;
  practiceSummary: PracticeAttemptSummary;
  providerId: ProviderId;
};

export type UsePracticeLoopOptions = {
  format: PracticeFormat;
  sessionContext: SessionContext;
  providerId: ProviderId;
  modelId: string;
  fallbackModelIds?: readonly string[];
  apiKey: string | null;
  onCommitEvaluation: (params: PracticeCommitParams) => Promise<SessionEvaluationOutcome>;
};

export function usePracticeLoop({
  format,
  sessionContext,
  providerId,
  modelId,
  fallbackModelIds,
  apiKey,
  onCommitEvaluation,
}: UsePracticeLoopOptions) {
  const [mcqBatch, setMcqBatch] = useState<McqBatch | null>(null);
  const [drillBatch, setDrillBatch] = useState<DrillBatch | null>(null);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [results, setResults] = useState<PracticeItemResult[]>([]);
  const [currentMcqGrade, setCurrentMcqGrade] = useState<McqGradeResult | null>(null);
  const [currentDrillGrade, setCurrentDrillGrade] = useState<DrillGradeResult | null>(null);
  const [currentStreak, setCurrentStreak] = useState<number>(0);
  const [showHint, setShowHint] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isCommitting, setIsCommitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [isMissingKeyError, setIsMissingKeyError] = useState<boolean>(false);
  const [summary, setSummary] = useState<PracticeAttemptSummary | null>(null);
  const [outcome, setOutcome] = useState<SessionEvaluationOutcome | null>(null);
  const [batchNonce, setBatchNonce] = useState<number>(0);

  const abortRef = useRef<AbortController | null>(null);
  const latestContextRef = useRef<SessionContext>(sessionContext);
  latestContextRef.current = sessionContext;
  const frozenContextRef = useRef<SessionContext>(sessionContext);
  const targetNodeId = sessionContext.targetNode.id;

  useEffect(() => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const snapshot = latestContextRef.current;
    frozenContextRef.current = snapshot;

    setMcqBatch(null);
    setDrillBatch(null);
    setCurrentIndex(0);
    setResults([]);
    setCurrentMcqGrade(null);
    setCurrentDrillGrade(null);
    setCurrentStreak(0);
    setShowHint(false);
    setSummary(null);
    setOutcome(null);
    setError(null);
    setIsMissingKeyError(false);
    setIsLoading(true);

    void (async () => {
      try {
        if (format === 'mcq') {
          const generated = await generatePracticeBatch({
            format: 'mcq',
            context: snapshot,
            providerId,
            modelId,
            fallbackModelIds,
            apiKey,
            signal: controller.signal,
          });
          if (!controller.signal.aborted) {
            setMcqBatch(generated);
          }
        } else {
          const generated = await generatePracticeBatch({
            format: 'drill',
            context: snapshot,
            providerId,
            modelId,
            fallbackModelIds,
            apiKey,
            signal: controller.signal,
          });
          if (!controller.signal.aborted) {
            setDrillBatch(generated);
          }
        }
      } catch (err) {
        if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
          return;
        }
        if (err instanceof MissingApiKeyError) {
          setIsMissingKeyError(true);
        }
        setError(err instanceof Error ? err.message : 'Failed to generate practice batch.');
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    })();

    return () => {
      controller.abort();
    };
  }, [apiKey, batchNonce, fallbackModelIds, format, modelId, providerId, targetNodeId]);

  const items: readonly (McqItem | DrillItem)[] =
    format === 'mcq' ? (mcqBatch?.items ?? []) : (drillBatch?.items ?? []);
  const currentItem = items[currentIndex] ?? null;
  const totalItems = items.length;
  const isCurrentGraded = format === 'mcq' ? Boolean(currentMcqGrade) : Boolean(currentDrillGrade);

  const submitMcqSelection = useCallback(
    (selectedIndex: number) => {
      if (format !== 'mcq' || !mcqBatch || currentMcqGrade) return;
      const item = mcqBatch.items[currentIndex];
      if (!item) return;

      const grade = gradeMcqAnswer(item, selectedIndex);
      setCurrentMcqGrade(grade);
      setCurrentStreak((prev) => (grade.correct ? prev + 1 : 0));
      setResults((prev) => [
        ...prev,
        {
          itemId: item.id,
          correct: grade.correct,
          learnerAnswer: String(selectedIndex),
          ...(grade.impliedMisconception ? { impliedMisconception: grade.impliedMisconception } : {}),
        },
      ]);
    },
    [currentIndex, currentMcqGrade, format, mcqBatch],
  );

  const submitDrillInput = useCallback(
    (rawAnswer: string) => {
      if (format !== 'drill' || !drillBatch || currentDrillGrade) return;
      const trimmed = rawAnswer.trim();
      if (!trimmed) return;
      const item = drillBatch.items[currentIndex];
      if (!item) return;

      const grade = gradeDrillAnswer(item, trimmed);
      setCurrentDrillGrade(grade);
      setCurrentStreak((prev) => (grade.correct ? prev + 1 : 0));
      setResults((prev) => [
        ...prev,
        {
          itemId: item.id,
          correct: grade.correct,
          learnerAnswer: trimmed,
          ...(grade.impliedMisconception ? { impliedMisconception: grade.impliedMisconception } : {}),
        },
      ]);
    },
    [currentDrillGrade, currentIndex, drillBatch, format],
  );

  const advanceOrComplete = useCallback(async () => {
    if (!isCurrentGraded || isCommitting || totalItems === 0) return;

    if (currentIndex < totalItems - 1) {
      setCurrentIndex((prev) => prev + 1);
      setCurrentMcqGrade(null);
      setCurrentDrillGrade(null);
      setShowHint(false);
      return;
    }

    const contextSnapshot = frozenContextRef.current;
    const computedSummary = evaluatePracticeRun(format, totalItems, results);
    const diff = buildPracticeCartographerDiff(contextSnapshot.targetNode.id, computedSummary);

    const nowIso = new Date().toISOString();
    const transcript: ChatMessage[] = [];
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i]!;
      const res = results[i];
      transcript.push({
        role: 'assistant',
        content: `[${format.toUpperCase()} ${i + 1}] ${item.prompt}`,
        timestamp: nowIso,
      });
      if (res) {
        transcript.push({
          role: 'user',
          content: res.learnerAnswer,
          timestamp: nowIso,
        });
      }
    }

    setIsCommitting(true);
    setError(null);
    try {
      const commitOutcome = await onCommitEvaluation({
        diff,
        messages: transcript,
        mode: contextSnapshot.sessionMode,
        format,
        practiceSummary: computedSummary,
        providerId,
      });
      setSummary(computedSummary);
      setOutcome(commitOutcome);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save practice results.');
    } finally {
      setIsCommitting(false);
    }
  }, [
    currentIndex,
    format,
    isCommitting,
    isCurrentGraded,
    items,
    onCommitEvaluation,
    providerId,
    results,
    totalItems,
  ]);

  const toggleHint = useCallback(() => {
    setShowHint((prev) => !prev);
  }, []);

  const restartBatch = useCallback(() => {
    setBatchNonce((prev) => prev + 1);
  }, []);

  return {
    activeContext: frozenContextRef.current,
    currentItem,
    currentMcqItem: format === 'mcq' ? (mcqBatch?.items[currentIndex] ?? null) : null,
    currentDrillItem: format === 'drill' ? (drillBatch?.items[currentIndex] ?? null) : null,
    currentIndex,
    totalItems,
    currentMcqGrade,
    currentDrillGrade,
    currentStreak,
    isCurrentGraded,
    showHint,
    isLoading,
    isCommitting,
    error,
    isMissingKeyError,
    summary,
    outcome,
    submitMcqSelection,
    submitDrillInput,
    advanceOrComplete,
    toggleHint,
    restartBatch,
  };
}
