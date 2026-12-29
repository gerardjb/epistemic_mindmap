import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Flame,
  HelpCircle,
  Loader2,
  RotateCcw,
  Settings2,
  Sparkles,
} from 'lucide-react';
import type { ProviderId, SessionContext } from '../schema';
import { usePracticeLoop, type PracticeCommitParams } from '../services/usePracticeLoop';
import type { SessionEvaluationOutcome } from '../services/useAtlasState';
import { RichMessageContent } from './RichMessageContent';

const DIFFICULTY_LABEL: Record<1 | 2 | 3, string> = {
  1: 'Foundations',
  2: 'Applied',
  3: 'Transfer',
};

export type DrillPracticeLoopProps = {
  sessionContext: SessionContext;
  providerId: ProviderId;
  modelId: string;
  fallbackModelIds?: readonly string[];
  apiKey: string | null;
  onCommitEvaluation: (params: PracticeCommitParams) => Promise<SessionEvaluationOutcome>;
  onSwitchToSocratic: () => void;
  onOpenSettings: () => void;
  onClose: () => void;
};

export function DrillPracticeLoop({
  sessionContext,
  providerId,
  modelId,
  fallbackModelIds,
  apiKey,
  onCommitEvaluation,
  onSwitchToSocratic,
  onOpenSettings,
  onClose,
}: DrillPracticeLoopProps) {
  const [answerDraft, setAnswerDraft] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  const {
    currentDrillItem,
    currentIndex,
    totalItems,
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
    submitDrillInput,
    advanceOrComplete,
    toggleHint,
    restartBatch,
  } = usePracticeLoop({
    format: 'drill',
    sessionContext,
    providerId,
    modelId,
    fallbackModelIds,
    apiKey,
    onCommitEvaluation,
  });

  useEffect(() => {
    setAnswerDraft('');
    if (!isLoading && !summary) {
      inputRef.current?.focus();
    }
  }, [currentIndex, isLoading, summary]);

  if (isLoading) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
        <Loader2 className="h-6 w-6 animate-spin text-indigo-600 dark:text-indigo-400" />
        <div>
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
            Generating procedural drill set...
          </p>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Local math-equivalence grading enabled · Mastery still requires Socratic reasoning.
          </p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-1 flex-col justify-center p-5">
        <div
          role="alert"
          className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-xs text-rose-800 dark:border-rose-500/40 dark:bg-rose-950/40 dark:text-rose-200"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
            <div className="space-y-2.5">
              <p className="font-medium">{error}</p>
              <div className="flex flex-wrap gap-2">
                {!isMissingKeyError && (
                  <button
                    type="button"
                    onClick={restartBatch}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white hover:bg-rose-700"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Retry
                  </button>
                )}
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-700 dark:bg-slate-900 dark:text-rose-200"
                >
                  <Settings2 className="h-3.5 w-3.5" />
                  Provider Settings
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (summary && outcome) {
    return (
      <div className="flex flex-1 flex-col overflow-y-auto px-5 py-5">
        <section
          aria-label="Drill practice summary"
          className="space-y-4 rounded-2xl border border-teal-300 bg-teal-50/70 p-4 text-xs shadow-xs dark:border-teal-500/40 dark:bg-teal-950/30"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-teal-950 dark:text-teal-100">
              <CheckCircle2 className="h-4 w-4 text-teal-600 dark:text-teal-400" />
              <span>Drill Fluency Run Recorded</span>
            </div>
            <span className="rounded-md bg-teal-100 px-2 py-0.5 font-mono font-semibold text-teal-800 dark:bg-teal-500/20 dark:text-teal-200">
              {summary.correctCount}/{summary.totalItems} · {Math.round(summary.accuracy * 100)}%
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl border border-teal-200/80 bg-white/90 p-2.5 dark:border-teal-800/60 dark:bg-slate-900/80">
              <div className="text-[10px] text-slate-500 dark:text-slate-400">Proficiency</div>
              <div className="mt-1 flex items-center gap-1 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                <span>{Math.round(outcome.beforeNode.proficiency.score * 100)}%</span>
                <ArrowRight className="h-3 w-3 text-teal-600 dark:text-teal-400" />
                <span>{Math.round(outcome.afterNode.proficiency.score * 100)}%</span>
              </div>
            </div>
            <div className="rounded-xl border border-teal-200/80 bg-white/90 p-2.5 dark:border-teal-800/60 dark:bg-slate-900/80">
              <div className="text-[10px] text-slate-500 dark:text-slate-400">Best Streak</div>
              <div className="mt-1 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                {summary.bestStreak} in a row
              </div>
            </div>
            <div className="rounded-xl border border-teal-200/80 bg-white/90 p-2.5 dark:border-teal-800/60 dark:bg-slate-900/80">
              <div className="text-[10px] text-slate-500 dark:text-slate-400">Stability</div>
              <div className="mt-1 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                {outcome.afterNode.proficiency.stabilityDays}d
              </div>
            </div>
          </div>

          {!outcome.afterNode.proficiency.hasCausalExplanation && (
            <div className="rounded-lg bg-amber-100/90 px-2.5 py-2 text-[11px] font-medium text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">
              Mastery Gate Active: Score capped at &lt;80% until you articulate causal reasoning in
              Socratic Challenge.
            </div>
          )}

          {summary.detectedMisconceptions.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/90 p-2.5 text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/40 dark:text-amber-200">
              <div className="flex items-center gap-1 font-semibold">
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>Captured for Socratic follow-up:</span>
              </div>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px]">
                {summary.detectedMisconceptions.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          <button
            type="button"
            onClick={onSwitchToSocratic}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-3.5 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-400"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>
              {summary.fluencyPassed
                ? 'Fluency complete — Step into Socratic Challenge to unlock Mastery (80%+).'
                : 'Step into Socratic Challenge'}
            </span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={restartBatch}
              className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Try Another Drill Set
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Return to Atlas
            </button>
          </div>
        </section>
      </div>
    );
  }

  if (!currentDrillItem) {
    return null;
  }

  const progressPct = Math.round(((currentIndex + (isCurrentGraded ? 1 : 0)) / Math.max(1, totalItems)) * 100);
  const isLastItem = currentIndex >= totalItems - 1;
  const isMathMode =
    currentDrillItem.gradingMode === 'math_expression' || currentDrillItem.gradingMode === 'numeric';

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!answerDraft.trim() || isCurrentGraded) return;
    submitDrillInput(answerDraft);
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
        {/* Progress & Streak */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-1.5">
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                Problem {currentIndex + 1} of {totalItems}
              </span>
              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {DIFFICULTY_LABEL[currentDrillItem.difficulty]}
              </span>
            </div>
            {currentStreak > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                <Flame className="h-3 w-3" />
                {currentStreak} streak
              </span>
            )}
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-teal-600 transition-all dark:bg-teal-400"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Prompt */}
        <div className="rounded-2xl border border-slate-200 bg-slate-50/90 p-4 text-sm leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-100">
          <RichMessageContent content={currentDrillItem.prompt} variant="assistant" />
        </div>

        {/* Answer form */}
        <form onSubmit={handleSubmit} className="space-y-2.5">
          <div className="flex items-center gap-2">
            <input
              ref={inputRef}
              type="text"
              value={answerDraft}
              disabled={isCurrentGraded}
              onChange={(event) => setAnswerDraft(event.target.value)}
              placeholder={isMathMode ? 'Enter value or expression (e.g. 1/2, 2x+2)...' : 'Type short answer...'}
              aria-label="Your drill answer"
              className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 placeholder:text-slate-400 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 focus:outline-none disabled:opacity-60 sm:text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
            <button
              type="submit"
              disabled={!answerDraft.trim() || isCurrentGraded}
              className="shrink-0 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-teal-500 dark:hover:bg-teal-400"
            >
              Check Answer
            </button>
          </div>
          {isMathMode && (
            <p className="text-[10px] text-slate-500 dark:text-slate-400">
              Math equivalence supported locally (e.g., <code>0.5</code> = <code>1/2</code>,{' '}
              <code>4</code> = <code>4.0</code>, <code>2*(x+1)</code> = <code>2x+2</code>).
            </p>
          )}
        </form>

        {/* Hint toggle */}
        {!isCurrentGraded && (
          <div className="space-y-2">
            <button
              type="button"
              onClick={toggleHint}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 hover:text-teal-800 dark:text-teal-400 dark:hover:text-teal-300"
            >
              <HelpCircle className="h-3.5 w-3.5" />
              <span>{showHint ? 'Hide hint' : 'Show hint'}</span>
            </button>
            {showHint && (
              <div className="rounded-xl border border-teal-200 bg-teal-50/70 px-3 py-2 text-xs text-teal-900 dark:border-teal-500/30 dark:bg-teal-950/35 dark:text-teal-200">
                <RichMessageContent content={currentDrillItem.hint} variant="assistant" />
              </div>
            )}
          </div>
        )}

        {/* Instant feedback */}
        {currentDrillGrade && (
          <div
            role="status"
            className={`space-y-2 rounded-xl border p-3.5 text-xs ${
              currentDrillGrade.correct
                ? 'border-emerald-300 bg-emerald-50/80 text-emerald-950 dark:border-emerald-500/40 dark:bg-emerald-950/35 dark:text-emerald-100'
                : 'border-rose-300 bg-rose-50/80 text-rose-950 dark:border-rose-500/40 dark:bg-rose-950/35 dark:text-rose-100'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
              <span>{currentDrillGrade.correct ? 'Correct!' : 'Incorrect'}</span>
              {!currentDrillGrade.correct && (
                <span className="rounded bg-white/80 px-2 py-0.5 font-mono text-[11px] text-slate-800 dark:bg-slate-900/80 dark:text-slate-200">
                  Expected: {currentDrillGrade.expectedAnswer}
                </span>
              )}
            </div>
            <RichMessageContent content={currentDrillGrade.explanation} variant="assistant" />
            {currentDrillGrade.impliedMisconception && (
              <div className="flex items-start gap-1.5 rounded-lg bg-amber-100/90 px-2.5 py-1.5 text-[11px] font-medium text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  Misconception captured for Socratic follow-up:{' '}
                  <strong>{currentDrillGrade.impliedMisconception}</strong>
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/70 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] dark:border-slate-800 dark:bg-slate-950/60">
        <span className="text-[11px] text-slate-500 dark:text-slate-400">
          Procedural drill · caps &lt;80%
        </span>
        <button
          type="button"
          disabled={!isCurrentGraded || isCommitting}
          onClick={() => void advanceOrComplete()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-teal-500 dark:hover:bg-teal-400"
        >
          {isCommitting ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Saving...</span>
            </>
          ) : (
            <>
              <span>{isLastItem ? 'Finish & Apply Fluency' : 'Next Problem'}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </>
          )}
        </button>
      </div>
    </div>
  );
}
