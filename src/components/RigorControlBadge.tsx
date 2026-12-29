import { useEffect, useRef, useState } from 'react';
import { Gauge, Lock, Sparkles, Unlock, X } from 'lucide-react';
import { RIGOR_LEVELS, type RigorLevel } from '../schema';
import { RIGOR_TIER_META, type RigorShiftDecision } from '../services/useAtlasState';

export type RigorControlBadgeProps = {
  rigorLevel: RigorLevel;
  adaptiveRigor: boolean;
  onChangeRigor: (updates: {
    rigorLevel?: RigorLevel;
    adaptiveRigor?: boolean;
  }) => void | Promise<unknown>;
};

export function RigorControlBadge({
  rigorLevel,
  adaptiveRigor,
  onChangeRigor,
}: RigorControlBadgeProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const meta = RIGOR_TIER_META[rigorLevel];

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        aria-haspopup="menu"
        aria-label={`Space rigor level: ${meta.shortLabel} ${meta.label} (${adaptiveRigor ? 'Adaptive' : 'Locked'})`}
        title={`Space rigor: ${meta.shortLabel} · ${meta.label} (${adaptiveRigor ? 'Adaptive' : 'Locked'}). Independent of profile tone.`}
        className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition sm:py-0.5 ${
          isOpen
            ? 'border-indigo-400 bg-indigo-50 text-indigo-700 dark:border-indigo-400/70 dark:bg-indigo-500/20 dark:text-indigo-200'
            : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/70 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-indigo-500/50 dark:hover:text-indigo-300'
        }`}
      >
        <Gauge className="h-3 w-3 shrink-0 text-indigo-500 dark:text-indigo-400" />
        <span className="font-mono font-semibold">{meta.shortLabel}</span>
        <span className="hidden 2xl:inline">{meta.label}</span>
        {adaptiveRigor ? (
          <Sparkles className="h-2.5 w-2.5 shrink-0 text-emerald-500 dark:text-emerald-400" />
        ) : (
          <Lock className="h-2.5 w-2.5 shrink-0 text-amber-500 dark:text-amber-400" />
        )}
      </button>

      {isOpen && (
        <div
          role="menu"
          aria-label="Space rigor controls"
          className="fixed inset-x-3 top-14 z-40 overflow-hidden rounded-2xl border border-slate-200 bg-white p-3 text-xs shadow-xl sm:absolute sm:inset-x-auto sm:top-full sm:left-0 sm:mt-2 sm:w-72 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-center justify-between gap-2 pb-2.5">
            <div>
              <div className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                Space Rigor
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                Per-space difficulty · tone stays independent
              </div>
            </div>
            <button
              type="button"
              onClick={() => void onChangeRigor({ adaptiveRigor: !adaptiveRigor })}
              className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold transition ${
                adaptiveRigor
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-300'
                  : 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-300'
              }`}
            >
              {adaptiveRigor ? (
                <>
                  <Unlock className="h-2.5 w-2.5" />
                  <span>Adaptive: ON</span>
                </>
              ) : (
                <>
                  <Lock className="h-2.5 w-2.5" />
                  <span>Locked</span>
                </>
              )}
            </button>
          </div>

          <div className="space-y-1">
            {RIGOR_LEVELS.map((level) => {
              const tierMeta = RIGOR_TIER_META[level];
              const isSelected = level === rigorLevel;
              return (
                <button
                  key={level}
                  type="button"
                  role="menuitemradio"
                  aria-checked={isSelected}
                  onClick={() => {
                    void onChangeRigor({ rigorLevel: level });
                    setIsOpen(false);
                  }}
                  className={`flex w-full items-start gap-2 rounded-xl border px-2.5 py-2 text-left transition ${
                    isSelected
                      ? 'border-indigo-400 bg-indigo-50/90 text-indigo-950 dark:border-indigo-400/70 dark:bg-indigo-950/50 dark:text-indigo-100'
                      : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <span
                    className={`mt-0.5 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                      isSelected
                        ? 'bg-indigo-600 text-white dark:bg-indigo-500'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {tierMeta.shortLabel}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {tierMeta.label}
                    </div>
                    <div className="text-[10px] leading-snug text-slate-500 dark:text-slate-400">
                      {tierMeta.description}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export type RigorShiftBannerProps = {
  shift: RigorShiftDecision;
  onLockCurrentRigor: () => void;
  onDismiss: () => void;
};

export function RigorShiftBanner({
  shift,
  onLockCurrentRigor,
  onDismiss,
}: RigorShiftBannerProps) {
  if (shift.direction === 'unchanged') return null;

  const isGraduation = shift.direction === 'graduated';
  return (
    <div
      role="status"
      className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-1.5 text-xs ${
        isGraduation
          ? 'border-indigo-200 bg-indigo-50/90 text-indigo-950 dark:border-indigo-500/35 dark:bg-indigo-950/45 dark:text-indigo-100'
          : 'border-sky-200 bg-sky-50/90 text-sky-950 dark:border-sky-500/35 dark:bg-sky-950/45 dark:text-sky-100'
      }`}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <Gauge className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate font-medium">
          {shift.reason ??
            `Space rigor updated: ${RIGOR_TIER_META[shift.previousRigor].shortLabel} → ${RIGOR_TIER_META[shift.nextRigor].shortLabel}.`}
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={onLockCurrentRigor}
          className="inline-flex items-center gap-1 rounded-md border border-current/25 bg-white/80 px-2 py-0.5 text-[11px] font-semibold hover:bg-white dark:bg-slate-900/70 dark:hover:bg-slate-900"
        >
          <Lock className="h-3 w-3" />
          <span>Lock at {RIGOR_TIER_META[shift.nextRigor].shortLabel}</span>
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss rigor adjustment notice"
          className="rounded p-0.5 hover:bg-black/5 dark:hover:bg-white/10"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
