import { useEffect, useState, type CSSProperties } from 'react';
import {
  ArrowRight,
  Award,
  Compass,
  Lock,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
  Unlock,
} from 'lucide-react';
import type { GamificationLevel, SelfConfidence, SessionMode } from '../schema';
import { MASTERY_THRESHOLD, isConfidenceCalibrated } from '../services/useAtlasState';
import type { ChallengeEvaluationReport } from '../services/useChallengeSession';

export type MasteryCeremonyCardProps = {
  evaluation: ChallengeEvaluationReport;
  sessionMode: SessionMode;
  selfConfidence?: SelfConfidence;
  gamificationLevel?: GamificationLevel;
};

const CONFIDENCE_LABELS: Record<SelfConfidence, string> = {
  guessing: 'Guessing',
  intuition: 'Partial Intuition',
  solid: 'Solid Mechanism',
};

const BURST_PARTICLES: Array<{ x: string; y: string; color: string; delay: string }> = [
  { x: '-42px', y: '-26px', color: 'bg-emerald-400', delay: '0ms' },
  { x: '-26px', y: '-38px', color: 'bg-amber-400', delay: '40ms' },
  { x: '-8px', y: '-42px', color: 'bg-indigo-400', delay: '20ms' },
  { x: '12px', y: '-40px', color: 'bg-emerald-300', delay: '60ms' },
  { x: '30px', y: '-34px', color: 'bg-amber-300', delay: '30ms' },
  { x: '44px', y: '-20px', color: 'bg-sky-400', delay: '70ms' },
  { x: '-36px', y: '8px', color: 'bg-violet-400', delay: '50ms' },
  { x: '38px', y: '10px', color: 'bg-emerald-400', delay: '80ms' },
];

type CalibrationOutcome = {
  kind: 'calibrated' | 'underconfident' | 'overconfident';
  headline: string;
  detail: string;
};

function evaluateCalibrationOutcome(
  confidence: SelfConfidence,
  quality: 1 | 2 | 3 | 4,
): CalibrationOutcome {
  const calibrated = isConfidenceCalibrated(confidence, quality);
  const label = CONFIDENCE_LABELS[confidence];

  if (calibrated) {
    if (confidence === 'solid') {
      return {
        kind: 'calibrated',
        headline: 'Calibrated Mastery',
        detail: `Your "${label}" check-in matched your ${quality}/4 causal reasoning outcome.`,
      };
    }
    if (confidence === 'guessing') {
      return {
        kind: 'calibrated',
        headline: 'Honest Calibration',
        detail: `Flagging "${label}" accurately predicted a ${quality}/4 baseline—knowing what you don't know yet is real epistemic skill.`,
      };
    }
    return {
      kind: 'calibrated',
      headline: 'Well-Calibrated Intuition',
      detail: `Your "${label}" check-in aligned closely with your ${quality}/4 rubric result.`,
    };
  }

  const underConfident =
    (confidence === 'guessing' && quality >= 3) ||
    (confidence === 'intuition' && quality === 4);

  if (underConfident) {
    return {
      kind: 'underconfident',
      headline: 'Stronger Than You Thought',
      detail: `You checked in as "${label}" but demonstrated ${quality}/4 causal depth—trust that mental model!`,
    };
  }

  return {
    kind: 'overconfident',
    headline: 'Calibration Check',
    detail: `You felt "${label}" before evaluating, while the Cartographer scored ${quality}/4—catching a hidden gap early is a huge win.`,
  };
}

/**
 * Isolated post-evaluation Mastery Ceremony & Confidence Calibration card.
 * Keeps `ChallengeDrawer.tsx` clean while celebrating real epistemic milestones
 * (Mastery Gate padlock unlock, Memory Rescue shield restoration, Deep Transfer,
 * Mythbusting, and honest Self-Confidence Calibration).
 */
export function MasteryCeremonyCard({
  evaluation,
  sessionMode,
  selfConfidence,
  gamificationLevel = 'subtle',
}: MasteryCeremonyCardProps) {
  const { beforeNode, afterNode, diff } = evaluation;
  const beforePct = Math.round(beforeNode.proficiency.score * 100);
  const afterPct = Math.round(afterNode.proficiency.score * 100);
  const deltaPct = afterPct - beforePct;
  const stabilityDelta = Number(
    (afterNode.proficiency.stabilityDays - beforeNode.proficiency.stabilityDays).toFixed(1),
  );

  const [animatedPct, setAnimatedPct] = useState<number>(
    gamificationLevel === 'off' ? afterPct : beforePct,
  );

  useEffect(() => {
    if (gamificationLevel === 'off') {
      setAnimatedPct(afterPct);
      return;
    }
    setAnimatedPct(beforePct);
    const frame = window.requestAnimationFrame(() => {
      setAnimatedPct(afterPct);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [afterPct, beforePct, gamificationLevel]);

  const wasMastered =
    beforeNode.status === 'VISITED' &&
    beforeNode.proficiency.hasCausalExplanation &&
    beforeNode.proficiency.score >= MASTERY_THRESHOLD;
  const isMasteredNow =
    afterNode.status === 'VISITED' &&
    afterNode.proficiency.hasCausalExplanation &&
    afterNode.proficiency.score >= MASTERY_THRESHOLD;
  const justUnlockedMastery = !wasMastered && isMasteredNow;
  const isMemoryRescue = sessionMode === 'REVIEW' && diff.reasoningQuality >= 3;
  const isDeepTransfer = diff.reasoningQuality === 4 && diff.demonstratedCausalReasoning;
  const resolvedMythCount = diff.resolvedMisconceptions.length;
  const hasCausalCredit = afterNode.proficiency.hasCausalExplanation;

  // Quiet minimal view when gamification is explicitly OFF
  if (gamificationLevel === 'off') {
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-xl border border-emerald-200/80 bg-white/90 p-2.5 dark:border-emerald-800/60 dark:bg-slate-900/80">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Proficiency</div>
            <div className="mt-1 flex items-center gap-1.5 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
              <span>{beforePct}%</span>
              <ArrowRight className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span className="text-emerald-700 dark:text-emerald-300">{afterPct}%</span>
            </div>
          </div>

          <div className="rounded-xl border border-emerald-200/80 bg-white/90 p-2.5 dark:border-emerald-800/60 dark:bg-slate-900/80">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Status &amp; Stability
            </div>
            <div className="mt-1 flex items-center gap-1.5 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
              <span>{afterNode.status}</span>
              <span>·</span>
              <span>{afterNode.proficiency.stabilityDays}d</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {hasCausalCredit ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-indigo-100 px-2 py-0.5 font-medium text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-200">
              <Sparkles className="h-3 w-3" />
              Causal Reasoning Verified (Mastery Gate Unlocked)
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 font-medium text-amber-800 dark:bg-amber-500/20 dark:text-amber-200">
              Mastery Gate Active: Score capped &lt;80% until free-text causal reasoning is demonstrated
            </span>
          )}
        </div>
      </div>
    );
  }

  const showBurst =
    gamificationLevel === 'full' && (justUnlockedMastery || isDeepTransfer || isMemoryRescue);
  const calibrationOutcome = selfConfidence
    ? evaluateCalibrationOutcome(selfConfidence, diff.reasoningQuality)
    : null;

  const barFillClass = isMasteredNow
    ? 'bg-gradient-to-r from-indigo-500 via-emerald-500 to-emerald-400'
    : !hasCausalCredit
      ? 'bg-gradient-to-r from-amber-500 to-amber-400'
      : 'bg-gradient-to-r from-indigo-600 to-sky-500';

  return (
    <div className="epistemic-ceremony-in space-y-3" data-testid="mastery-ceremony-card">
      {/* Celebratory Epistemic Milestone Header */}
      {(justUnlockedMastery || isMemoryRescue || isDeepTransfer || resolvedMythCount > 0) && (
        <div
          className={`relative overflow-hidden rounded-xl border px-3 py-2.5 ${
            justUnlockedMastery
              ? 'border-emerald-300/90 bg-gradient-to-r from-emerald-100/90 via-teal-50/90 to-indigo-100/80 text-emerald-950 dark:border-emerald-500/45 dark:from-emerald-950/75 dark:via-teal-950/60 dark:to-indigo-950/65 dark:text-emerald-100'
              : isMemoryRescue
                ? 'border-amber-300/90 bg-gradient-to-r from-amber-100/85 to-emerald-100/75 text-amber-950 dark:border-amber-500/45 dark:from-amber-950/60 dark:to-emerald-950/60 dark:text-amber-100'
                : 'border-indigo-300/80 bg-indigo-100/75 text-indigo-950 dark:border-indigo-500/40 dark:bg-indigo-950/55 dark:text-indigo-100'
          }`}
        >
          {showBurst && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-8 z-0"
            >
              {BURST_PARTICLES.map((p, idx) => (
                <span
                  key={idx}
                  style={
                    {
                      '--burst-x': p.x,
                      '--burst-y': p.y,
                      animationDelay: p.delay,
                    } as CSSProperties
                  }
                  className={`epistemic-burst-particle absolute h-1.5 w-1.5 rounded-full ${p.color}`}
                />
              ))}
            </div>
          )}

          <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg shadow-2xs ${
                  justUnlockedMastery
                    ? 'epistemic-padlock-unlock bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                    : isMemoryRescue
                      ? 'bg-amber-500 text-white dark:text-slate-950'
                      : 'bg-indigo-600 text-white dark:bg-indigo-500'
                }`}
              >
                {justUnlockedMastery ? (
                  <Unlock className="h-4 w-4" />
                ) : isMemoryRescue ? (
                  <ShieldCheck className="h-4 w-4" />
                ) : (
                  <Award className="h-4 w-4" />
                )}
              </span>
              <div>
                <div className="text-xs font-bold tracking-tight">
                  {justUnlockedMastery
                    ? 'Mastery Gate Unlocked!'
                    : isMemoryRescue
                      ? 'Memory Shield Restored!'
                      : isDeepTransfer
                        ? 'Deep Transfer Synthesis (4/4)!'
                        : 'Misconception Cleared!'}
                </div>
                <div className="text-[11px] opacity-85">
                  {justUnlockedMastery
                    ? `Causal explanation verified — concept illuminated past 80% (${afterPct}%).`
                    : isMemoryRescue
                      ? `Active recall strengthened memory stability to ${afterNode.proficiency.stabilityDays}d.`
                      : isDeepTransfer
                        ? 'Top-tier causal transfer and edge-case reasoning confirmed.'
                        : `Resolved ${resolvedMythCount} prior misconception${resolvedMythCount === 1 ? '' : 's'} with causal reasoning.`}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {isDeepTransfer && justUnlockedMastery && (
                <span className="inline-flex items-center gap-1 rounded-full bg-indigo-600/15 px-2 py-0.5 text-[10px] font-bold text-indigo-800 dark:bg-indigo-400/20 dark:text-indigo-200">
                  <Award className="h-3 w-3" />
                  4/4 Deep Transfer
                </span>
              )}
              {isMemoryRescue && justUnlockedMastery && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-900 dark:text-amber-200">
                  <ShieldCheck className="h-3 w-3" />
                  Memory Rescued
                </span>
              )}
              {resolvedMythCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600/15 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-400/20 dark:text-emerald-200">
                  <Sparkles className="h-3 w-3" />
                  Myth Busted ({resolvedMythCount})
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Animated Mastery Gate Progress Meter (0% -> 100% with 80% Padlock Threshold) */}
      <div className="rounded-xl border border-emerald-200/80 bg-white/95 p-3 shadow-2xs dark:border-emerald-800/60 dark:bg-slate-900/85">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Proficiency
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
              <span>{beforePct}%</span>
              <ArrowRight className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span
                className={
                  deltaPct >= 0
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : 'text-amber-700 dark:text-amber-300'
                }
              >
                {afterPct}%
              </span>
            </span>
            {deltaPct !== 0 && (
              <span
                className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                  deltaPct > 0
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                    : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                }`}
              >
                {deltaPct > 0 ? `+${deltaPct}%` : `${deltaPct}%`}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-200">
            <span>{afterNode.status}</span>
            <span className="text-slate-400">·</span>
            <span>
              Stability {afterNode.proficiency.stabilityDays}d
              {stabilityDelta > 0 ? ` (+${stabilityDelta}d)` : ''}
            </span>
          </div>
        </div>

        {/* Progress Track with 80% Mastery Gate Line & Padlock */}
        <div className="relative mt-3 mb-1 pt-3 pb-1">
          {/* 80% Mastery Gate Threshold Pin */}
          <div
            style={{ left: '80%' }}
            className="pointer-events-none absolute top-0 bottom-0 z-20 -translate-x-1/2"
          >
            <div
              className={`flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[9px] font-bold tracking-wide uppercase shadow-2xs ${
                isMasteredNow
                  ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                  : hasCausalCredit
                    ? 'bg-indigo-600 text-white dark:bg-indigo-500'
                    : 'bg-amber-500 text-white dark:bg-amber-400 dark:text-slate-950'
              }`}
              title={
                hasCausalCredit
                  ? '80% Mastery Gate unlocked via causal reasoning'
                  : '80% Mastery Gate locked until free-text causal reasoning is demonstrated'
              }
            >
              {hasCausalCredit ? (
                <Unlock className="h-2.5 w-2.5" />
              ) : (
                <Lock className="h-2.5 w-2.5" />
              )}
              <span>80%</span>
            </div>
            <div className="mx-auto h-3.5 w-0.5 bg-slate-400/80 dark:bg-slate-500/80" />
          </div>

          {/* Bar Track */}
          <div
            role="progressbar"
            aria-label="Concept proficiency progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={afterPct}
            className="relative h-2.5 w-full overflow-hidden rounded-full bg-slate-200/90 dark:bg-slate-800"
          >
            {/* Subtle prior-score baseline */}
            {beforePct > 0 && (
              <div
                style={{ width: `${Math.min(100, beforePct)}%` }}
                className="absolute inset-y-0 left-0 rounded-full bg-slate-300/80 dark:bg-slate-700"
              />
            )}
            {/* Animated new proficiency sweep */}
            <div
              style={{ width: `${Math.max(4, Math.min(100, animatedPct))}%` }}
              className={`relative h-full rounded-full transition-[width] duration-700 ease-out ${barFillClass}`}
            />
          </div>
        </div>

        {/* Mastery Gate Status Pill (preserves canonical status copy) */}
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {hasCausalCredit ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-indigo-100 px-2 py-0.5 text-[11px] font-medium text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-200">
              <Sparkles className="h-3 w-3" />
              Causal Reasoning Verified (Mastery Gate Unlocked)
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-500/20 dark:text-amber-200">
              <Lock className="h-3 w-3" />
              Mastery Gate Active: Score capped &lt;80% until free-text causal reasoning is demonstrated
            </span>
          )}
        </div>
      </div>

      {/* Confidence Calibration Reveal Card */}
      {calibrationOutcome && (
        <div
          data-testid="confidence-calibration-reveal"
          className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-[11.5px] ${
            calibrationOutcome.kind === 'calibrated'
              ? 'border-teal-300/80 bg-teal-50/85 text-teal-950 dark:border-teal-500/40 dark:bg-teal-950/45 dark:text-teal-100'
              : calibrationOutcome.kind === 'underconfident'
                ? 'border-sky-300/80 bg-sky-50/85 text-sky-950 dark:border-sky-500/40 dark:bg-sky-950/45 dark:text-sky-100'
                : 'border-amber-300/80 bg-amber-50/85 text-amber-950 dark:border-amber-500/40 dark:bg-amber-950/45 dark:text-amber-100'
          }`}
        >
          <span className="mt-0.5 shrink-0">
            {calibrationOutcome.kind === 'calibrated' ? (
              <Target className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            ) : calibrationOutcome.kind === 'underconfident' ? (
              <TrendingUp className="h-4 w-4 text-sky-600 dark:text-sky-400" />
            ) : (
              <Compass className="h-4 w-4 text-amber-600 dark:text-amber-400" />
            )}
          </span>
          <div className="min-w-0">
            <div className="font-semibold">{calibrationOutcome.headline}</div>
            <p className="mt-0.5 leading-snug opacity-90">{calibrationOutcome.detail}</p>
          </div>
        </div>
      )}
    </div>
  );
}
