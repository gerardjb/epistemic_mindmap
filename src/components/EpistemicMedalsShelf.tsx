import {
  Award,
  CheckCircle2,
  Compass,
  Flame,
  GitBranch,
  KeyRound,
  Mountain,
  Orbit,
  Scale,
  ShieldCheck,
  Sparkles,
  Trophy,
  Zap,
} from 'lucide-react';
import type { EpistemicMedalId, GamificationSummary } from '../schema';

export type EpistemicMedalsShelfProps = {
  summary: GamificationSummary;
  activeGraphTitle: string;
};

function renderMedalIcon(id: EpistemicMedalId, unlocked: boolean) {
  const cls = `h-4 w-4 ${
    unlocked
      ? 'text-amber-600 dark:text-amber-300'
      : 'text-slate-400 dark:text-slate-500'
  }`;
  switch (id) {
    case 'causal_key':
      return <KeyRound className={cls} />;
    case 'mythbuster':
      return <Zap className={cls} />;
    case 'memory_guardian':
      return <ShieldCheck className={cls} />;
    case 'deep_transfer':
      return <Sparkles className={cls} />;
    case 'bridge_builder':
      return <GitBranch className={cls} />;
    case 'foundations_climber':
      return <Mountain className={cls} />;
    case 'constellation_navigator':
      return <Orbit className={cls} />;
    case 'calibrated_thinker':
      return <Scale className={cls} />;
  }
}

export function EpistemicMedalsShelf({
  summary,
  activeGraphTitle,
}: EpistemicMedalsShelfProps) {
  const { streak, calibration, medals, domainMastery } = summary;

  return (
    <section className="space-y-3 rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-4 dark:border-indigo-500/30 dark:bg-indigo-950/20">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Trophy className="h-4 w-4 text-amber-500 dark:text-amber-400" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Explorer Progress &amp; Epistemic Medals
          </h3>
        </div>
        <span className="rounded-full bg-indigo-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-200">
          {summary.unlockedMedalCount}/{summary.totalMedalCount} unlocked
        </span>
      </div>

      {/* 4 Epistemic KPI cards */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-lg border border-slate-200/80 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-1 text-[10px] font-medium text-slate-500 dark:text-slate-400">
            <Flame className="h-3 w-3 text-orange-500" />
            <span>Thinking Streak</span>
          </div>
          <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
            {streak.currentStreakDays}d
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400">
            Best {streak.bestStreakDays}d
            {streak.graceDaysAvailable > 0 ? ` · ${streak.graceDaysAvailable} grace` : ''}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200/80 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-1 text-[10px] font-medium text-slate-500 dark:text-slate-400">
            <ShieldCheck className="h-3 w-3 text-emerald-500" />
            <span>Memory Rescues</span>
          </div>
          <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
            {summary.rescuedReviewCount}
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400">
            Active-recall wins
          </div>
        </div>

        <div className="rounded-lg border border-slate-200/80 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-1 text-[10px] font-medium text-slate-500 dark:text-slate-400">
            <Zap className="h-3 w-3 text-amber-500" />
            <span>Myths Busted</span>
          </div>
          <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
            {summary.resolvedMisconceptionCount}
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400">
            Gaps repaired
          </div>
        </div>

        <div className="rounded-lg border border-slate-200/80 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-1 text-[10px] font-medium text-slate-500 dark:text-slate-400">
            <Scale className="h-3 w-3 text-sky-500" />
            <span>Calibration</span>
          </div>
          <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
            {calibration.calibrationRate !== null
              ? `${Math.round(calibration.calibrationRate * 100)}%`
              : '—'}
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400">
            {calibration.ratedSessions > 0
              ? `${calibration.calibratedSessions}/${calibration.ratedSessions} honest`
              : 'Rate confidence'}
          </div>
        </div>
      </div>

      {/* Domain Mastery Chips for Active Space */}
      {domainMastery.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1 text-[11px] font-medium text-slate-700 dark:text-slate-300">
            <Compass className="h-3 w-3 text-indigo-500" />
            <span>Domains in &ldquo;{activeGraphTitle}&rdquo;</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {domainMastery.map((dom) => (
              <span
                key={dom.domain}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                  dom.isCharted
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/20 dark:text-emerald-200'
                    : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                {dom.isCharted && <CheckCircle2 className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />}
                <span>{dom.domain}</span>
                <span className="font-mono opacity-80">
                  {dom.masteredCount}/{dom.totalCount}
                </span>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* 8 Epistemic Medals Grid */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {medals.map((medal) => {
          const pct = Math.min(
            100,
            Math.round((medal.progressCurrent / medal.progressTarget) * 100),
          );
          return (
            <div
              key={medal.id}
              className={`rounded-xl border p-2.5 transition ${
                medal.unlocked
                  ? 'border-amber-300/90 bg-amber-50/70 dark:border-amber-500/40 dark:bg-amber-950/25'
                  : 'border-slate-200 bg-white/80 opacity-85 dark:border-slate-800 dark:bg-slate-900/70'
              }`}
            >
              <div className="flex items-start gap-2">
                <div
                  className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                    medal.unlocked
                      ? 'bg-amber-200/80 dark:bg-amber-500/25'
                      : 'bg-slate-100 dark:bg-slate-800'
                  }`}
                >
                  {renderMedalIcon(medal.id, medal.unlocked)}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {medal.title}
                    </span>
                    {medal.unlocked ? (
                      <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-bold text-emerald-800 uppercase dark:bg-emerald-500/20 dark:text-emerald-300">
                        <Award className="h-2.5 w-2.5" />
                        Earned
                      </span>
                    ) : (
                      <span className="shrink-0 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                        {medal.progressCurrent}/{medal.progressTarget}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] leading-snug text-slate-600 dark:text-slate-400">
                    {medal.description}
                  </p>
                  {!medal.unlocked && (
                    <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-indigo-500 transition-all dark:bg-indigo-400"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
