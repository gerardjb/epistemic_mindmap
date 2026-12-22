import { useEffect, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Compass,
  ShieldAlert,
  Sparkles,
  Swords,
} from 'lucide-react';
import type { GamificationLevel, GamificationSummary } from '../schema';

export type NextQuestCardProps = {
  summary: GamificationSummary;
  level: GamificationLevel;
  onStartChallenge: (nodeId: string) => void;
  onOpenPrimer: (nodeId: string) => void;
  onSelectNode: (nodeId: string) => void;
};

/**
 * Collapsible, deterministic "Next Quest" compass anchored to the bottom-left of the canvas.
 * Surfaces urgent Memory Rescues (decayed REVIEW nodes), closest SCAFFOLD bridges, or
 * FRONTIER expeditions—zero extra LLM calls.
 */
export function NextQuestCard({
  summary,
  level,
  onStartChallenge,
  onOpenPrimer,
  onSelectNode,
}: NextQuestCardProps) {
  const [isCollapsed, setIsCollapsed] = useState(level === 'subtle');
  const quest = summary.nextQuest;

  useEffect(() => {
    setIsCollapsed(level === 'subtle');
  }, [level]);

  if (level === 'off' || !quest) {
    return null;
  }

  const theme =
    quest.kind === 'memory_rescue'
      ? {
          border: 'border-amber-300/90 dark:border-amber-500/40',
          badge:
            'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300',
          cta: 'bg-amber-600 hover:bg-amber-700 text-white dark:bg-amber-500 dark:hover:bg-amber-400 dark:text-slate-950',
          ctaLabel: 'Rescue Now',
          icon: <ShieldAlert className="h-3.5 w-3.5" />,
        }
      : quest.kind === 'closest_scaffold'
        ? {
            border: 'border-sky-300/90 dark:border-sky-500/40',
            badge: 'bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300',
            cta: 'bg-indigo-600 hover:bg-indigo-700 text-white dark:bg-indigo-500 dark:hover:bg-indigo-400',
            ctaLabel: 'Challenge',
            icon: <Compass className="h-3.5 w-3.5" />,
          }
        : {
            border: 'border-violet-300/90 dark:border-violet-500/40',
            badge:
              'bg-violet-100 text-violet-800 dark:bg-violet-500/20 dark:text-violet-300',
            cta: 'bg-violet-600 hover:bg-violet-700 text-white dark:bg-violet-500 dark:hover:bg-violet-400',
            ctaLabel: 'Explore',
            icon: <Sparkles className="h-3.5 w-3.5" />,
          };

  if (isCollapsed) {
    return (
      <div className="pointer-events-auto absolute bottom-14 left-3 z-10 max-w-[calc(100%-4.5rem)] sm:bottom-16 sm:left-4 sm:max-w-none">
        <button
          type="button"
          onClick={() => setIsCollapsed(false)}
          className={`inline-flex max-w-full items-center gap-1.5 rounded-full border bg-white/92 px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-lg backdrop-blur-md transition hover:scale-[1.02] dark:bg-slate-900/92 dark:text-slate-100 ${theme.border}`}
          aria-label={`Expand next quest: ${quest.headline}`}
        >
          <span className={`inline-flex shrink-0 rounded-full p-0.5 ${theme.badge}`}>
            {theme.icon}
          </span>
          <span className="shrink-0">{quest.headline}:</span>
          <span className="max-w-[130px] truncate text-indigo-700 dark:text-indigo-300">
            {quest.nodeLabel}
          </span>
          <ChevronUp className="h-3.5 w-3.5 shrink-0 text-slate-400" />
        </button>
      </div>
    );
  }

  const totalDomains = summary.domainMastery.length;

  return (
    <section
      aria-label="Next epistemic quest"
      className={`pointer-events-auto absolute bottom-14 left-3 z-10 w-[calc(100%-4.5rem)] max-w-xs rounded-2xl border bg-white/95 p-3.5 shadow-xl backdrop-blur-md sm:bottom-16 sm:left-4 sm:w-80 dark:bg-slate-900/95 ${theme.border}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide uppercase ${theme.badge}`}
        >
          {theme.icon}
          <span>{quest.headline}</span>
        </span>
        <button
          type="button"
          onClick={() => setIsCollapsed(true)}
          className="rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          aria-label="Collapse next quest card"
          title="Collapse quest card"
        >
          <ChevronDown className="h-3.5 w-3.5" />
        </button>
      </div>

      <button
        type="button"
        onClick={() => onSelectNode(quest.nodeId)}
        className="mt-1.5 block w-full text-left text-sm font-semibold text-slate-900 transition hover:text-indigo-600 dark:text-slate-100 dark:hover:text-indigo-300"
      >
        {quest.nodeLabel}
      </button>

      <p className="mt-1 text-[11px] leading-snug text-slate-600 dark:text-slate-400">
        {quest.reason}
      </p>

      <div className="mt-3 flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onStartChallenge(quest.nodeId)}
          className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold shadow-2xs transition ${theme.cta}`}
        >
          <Swords className="h-3.5 w-3.5" />
          <span>{theme.ctaLabel}</span>
        </button>

        {quest.kind !== 'memory_rescue' && (
          <button
            type="button"
            onClick={() => onOpenPrimer(quest.nodeId)}
            className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-teal-400 hover:bg-teal-50 hover:text-teal-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-teal-500/50 dark:hover:text-teal-300"
            title="Read an anchored Expository Primer first"
          >
            <BookOpen className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
            <span>Learn</span>
          </button>
        )}
      </div>

      {level === 'full' && totalDomains > 0 && (
        <div className="mt-2.5 flex items-center justify-between border-t border-slate-200/70 pt-2 text-[10px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
          <span>
            Charted domains:{' '}
            <strong className="font-semibold text-slate-700 dark:text-slate-200">
              {summary.chartedDomainCount}/{totalDomains}
            </strong>
          </span>
          <span>
            Medals:{' '}
            <strong className="font-semibold text-indigo-700 dark:text-indigo-300">
              {summary.unlockedMedalCount}/{summary.totalMedalCount}
            </strong>
          </span>
        </div>
      )}
    </section>
  );
}
