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
  XCircle,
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

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E'] as const;

export type McqPracticeLoopProps = {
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

export function McqPracticeLoop({
  sessionContext,
  providerId,
  modelId,
  fallbackModelIds,
  apiKey,
  onCommitEvaluation,
  onSwitchToSocratic,
  onOpenSettings,
  onClose,
}: McqPracticeLoopProps) {
  const {
    currentMcqItem,
    currentIndex,
    totalItems,
    currentMcqGrade,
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
    advanceOrComplete,
    toggleHint,
    restartBatch,
  } = usePracticeLoop({
    format: 'mcq',
    sessionContext,
    providerId,
    modelId,
    fallbackModelIds,
    apiKey,
    onCommitEvaluation,
  });

  if (isLoading) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
        <Loader2 className="h-6 w-6 animate-spin text-indigo-600 dark:text-indigo-400" />
        <div>
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
            Generating graduated MCQ set...
          </p>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Zero-latency local grading once loaded · Mastery still requires Socratic reasoning.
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
          aria-label="MCQ practice summary"
          className="space-y-4 rounded-2xl border border-sky-300 bg-sky-50/70 p-4 text-xs shadow-xs dark:border-sky-500/40 dark:bg-sky-950/30"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-sky-950 dark:text-sky-100">
              <CheckCircle2 className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <span>MCQ Fluency Run Recorded</span>
            </div>
            <span className="rounded-md bg-sky-100 px-2 py-0.5 font-mono font-semibold text-sky-800 dark:bg-sky-500/20 dark:text-sky-200">
              {summary.correctCount}/{summary.totalItems} · {Math.round(summary.accuracy * 100)}%
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl border border-sky-200/80 bg-white/90 p-2.5 dark:border-sky-800/60 dark:bg-slate-900/80">
              <div className="text-[10px] text-slate-500 dark:text-slate-400">Proficiency</div>
              <div className="mt-1 flex items-center gap-1 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                <span>{Math.round(outcome.beforeNode.proficiency.score * 100)}%</span>
                <ArrowRight className="h-3 w-3 text-sky-600 dark:text-sky-400" />
                <span>{Math.round(outcome.afterNode.proficiency.score * 100)}%</span>
              </div>
            </div>
            <div className="rounded-xl border border-sky-200/80 bg-white/90 p-2.5 dark:border-sky-800/60 dark:bg-slate-900/80">
              <div className="text-[10px] text-slate-500 dark:text-slate-400">Best Streak</div>
              <div className="mt-1 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                {summary.bestStreak} in a row
              </div>
            </div>
            <div className="rounded-xl border border-sky-200/80 bg-white/90 p-2.5 dark:border-sky-800/60 dark:bg-slate-900/80">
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
              Try Another MCQ Set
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

  if (!currentMcqItem) {
    return null;
  }

  const progressPct = Math.round(((currentIndex + (isCurrentGraded ? 1 : 0)) / Math.max(1, totalItems)) * 100);
  const isLastItem = currentIndex >= totalItems - 1;

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
        {/* Progress & Streak */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-1.5">
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                Question {currentIndex + 1} of {totalItems}
              </span>
              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {DIFFICULTY_LABEL[currentMcqItem.difficulty]}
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
              className="h-full rounded-full bg-indigo-600 transition-all dark:bg-indigo-400"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Prompt */}
        <div className="rounded-2xl border border-slate-200 bg-slate-50/90 p-4 text-sm leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-100">
          <RichMessageContent content={currentMcqItem.prompt} variant="assistant" />
        </div>

        {/* Options */}
        <div className="space-y-2" role="group" aria-label="Multiple choice options">
          {currentMcqItem.options.map((option, idx) => {
            const letter = OPTION_LETTERS[idx] ?? String(idx + 1);
            const isSelected = currentMcqGrade?.selectedIndex === idx;
            const isCorrectOption = idx === currentMcqItem.correctIndex;

            let optionClass =
              'border-slate-200 bg-white text-slate-800 hover:border-indigo-400 hover:bg-indigo-50/50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-indigo-400 dark:hover:bg-indigo-950/30';
            if (isCurrentGraded) {
              if (isCorrectOption) {
                optionClass =
                  'border-emerald-500 bg-emerald-50 text-emerald-950 dark:border-emerald-400 dark:bg-emerald-950/40 dark:text-emerald-100';
              } else if (isSelected) {
                optionClass =
                  'border-rose-500 bg-rose-50 text-rose-950 dark:border-rose-400 dark:bg-rose-950/40 dark:text-rose-100';
              } else {
                optionClass =
                  'border-slate-200 bg-slate-50 text-slate-400 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-500';
              }
            }

            return (
              <button
                key={`${currentMcqItem.id}-${idx}`}
                type="button"
                disabled={isCurrentGraded}
                onClick={() => submitMcqSelection(idx)}
                className={`flex w-full items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-left text-xs leading-relaxed transition disabled:cursor-default ${optionClass}`}
              >
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-slate-100 font-mono text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  {letter}
                </span>
                <span className="min-w-0 flex-1">
                  <RichMessageContent content={option.text} variant="assistant" />
                </span>
                {isCurrentGraded && isCorrectOption && (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                )}
                {isCurrentGraded && isSelected && !isCorrectOption && (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                )}
              </button>
            );
          })}
        </div>

        {/* Hint toggle */}
        {!isCurrentGraded && (
          <div className="space-y-2">
            <button
              type="button"
              onClick={toggleHint}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 dark:hover:text-indigo-300"
            >
              <HelpCircle className="h-3.5 w-3.5" />
              <span>{showHint ? 'Hide hint' : 'Show hint'}</span>
            </button>
            {showHint && (
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-xs text-indigo-900 dark:border-indigo-500/30 dark:bg-indigo-950/35 dark:text-indigo-200">
                <RichMessageContent content={currentMcqItem.hint} variant="assistant" />
              </div>
            )}
          </div>
        )}

        {/* Instant feedback */}
        {currentMcqGrade && (
          <div
            role="status"
            className={`space-y-2 rounded-xl border p-3.5 text-xs ${
              currentMcqGrade.correct
                ? 'border-emerald-300 bg-emerald-50/80 text-emerald-950 dark:border-emerald-500/40 dark:bg-emerald-950/35 dark:text-emerald-100'
                : 'border-rose-300 bg-rose-50/80 text-rose-950 dark:border-rose-500/40 dark:bg-rose-950/35 dark:text-rose-100'
            }`}
          >
            <div className="font-semibold">
              {currentMcqGrade.correct ? 'Correct!' : 'Not quite — check the mechanism:'}
            </div>
            <RichMessageContent content={currentMcqGrade.explanation} variant="assistant" />
            {currentMcqGrade.impliedMisconception && (
              <div className="flex items-start gap-1.5 rounded-lg bg-amber-100/90 px-2.5 py-1.5 text-[11px] font-medium text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  Misconception captured for Socratic follow-up:{' '}
                  <strong>{currentMcqGrade.impliedMisconception}</strong>
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/70 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] dark:border-slate-800 dark:bg-slate-950/60">
        <span className="text-[11px] text-slate-500 dark:text-slate-400">
          Recognition loop · caps &lt;80%
        </span>
        <button
          type="button"
          disabled={!isCurrentGraded || isCommitting}
          onClick={() => void advanceOrComplete()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-indigo-500 dark:hover:bg-indigo-400"
        >
          {isCommitting ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Saving...</span>
            </>
          ) : (
            <>
              <span>{isLastItem ? 'Finish & Apply Fluency' : 'Next Question'}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </>
          )}
        </button>
      </div>
    </div>
  );
}
