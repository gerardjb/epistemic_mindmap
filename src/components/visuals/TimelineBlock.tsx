import { Clock } from 'lucide-react';
import type { TimelineVisualBlock } from '../../schema';

export type TimelineBlockProps = {
  block: TimelineVisualBlock;
};

export function TimelineBlock({ block }: TimelineBlockProps) {
  return (
    <figure className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-950/70">
      <figcaption className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
        <Clock className="h-3.5 w-3.5 text-amber-500" />
        <span>{block.title}</span>
      </figcaption>

      <ol className="relative ml-2 space-y-3 border-l-2 border-slate-200 pl-4 dark:border-slate-800">
        {block.events.map((evt, idx) => (
          <li key={`${evt.dateLabel}-${idx}`} className="relative">
            <span
              className={`absolute top-1 -left-[23px] h-3 w-3 rounded-full ring-2 ring-white dark:ring-slate-950 ${
                evt.highlight
                  ? 'bg-indigo-600 dark:bg-indigo-400'
                  : 'bg-slate-400 dark:bg-slate-600'
              }`}
            />
            <div className="flex flex-wrap items-baseline gap-2">
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                  evt.highlight
                    ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-200'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {evt.dateLabel}
              </span>
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                {evt.title}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
              {evt.summary}
            </p>
          </li>
        ))}
      </ol>

      {block.caption && (
        <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
          {block.caption}
        </p>
      )}
    </figure>
  );
}
