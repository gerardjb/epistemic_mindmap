import { useState, type FormEvent } from 'react';
import { Cpu, Loader2, Search, Sparkles } from 'lucide-react';
import type { EmbedderStatus } from '../services/useAtlasState';

export type ExploreTopicBarProps = {
  isExploring: boolean;
  embedderStatus: EmbedderStatus;
  onExploreTopic: (topic: string) => Promise<unknown>;
};

export function ExploreTopicBar({
  isExploring,
  embedderStatus,
  onExploreTopic,
}: ExploreTopicBarProps) {
  const [query, setQuery] = useState('');

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = query.trim();
    if (!trimmed || isExploring) return;
    setQuery('');
    await onExploreTopic(trimmed);
  };

  return (
    <div className="pointer-events-none absolute top-4 right-4 left-4 z-10 flex flex-wrap items-center justify-between gap-2">
      <form
        onSubmit={(event) => void handleSubmit(event)}
        aria-label="Explore any topic"
        className="pointer-events-auto flex w-full max-w-md items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/92 p-1.5 shadow-sm backdrop-blur-md transition focus-within:border-indigo-400 focus-within:ring-2 focus-within:ring-indigo-500/20 dark:border-slate-800/90 dark:bg-slate-900/88 dark:focus-within:border-indigo-400"
      >
        <Search className="ml-2 h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" />
        <input
          type="text"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          disabled={isExploring}
          placeholder="Explore any topic (e.g., LoRA Fine-Tuning, Roman Aqueducts)..."
          aria-label="Explore topic input"
          className="min-w-0 flex-1 bg-transparent px-1.5 py-1 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:opacity-60 dark:text-slate-100 dark:placeholder:text-slate-500"
        />
        <button
          type="submit"
          disabled={!query.trim() || isExploring}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-indigo-500 dark:hover:bg-indigo-400"
        >
          {isExploring ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Projecting...</span>
            </>
          ) : (
            <>
              <Sparkles className="h-3.5 w-3.5" />
              <span>Explore</span>
            </>
          )}
        </button>
      </form>

      {/* Local MiniLM-L6-v2 Web Worker Status Pill */}
      <div
        className="pointer-events-auto inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/90 px-3 py-1.5 text-[11px] font-medium text-slate-600 shadow-xs backdrop-blur-md dark:border-slate-800/90 dark:bg-slate-900/85 dark:text-slate-300"
        title={embedderStatus.detail ?? 'Local 384-dim MiniLM-L6-v2 Web Worker embedder'}
        aria-live="polite"
      >
        {embedderStatus.state === 'loading_model' || embedderStatus.state === 'embedding' ? (
          <>
            <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-500" />
            <span>
              {embedderStatus.state === 'loading_model'
                ? `Loading MiniLM (${embedderStatus.progress}%)`
                : `Embedding ${embedderStatus.embeddedCount}/${embedderStatus.totalCount}`}
            </span>
          </>
        ) : embedderStatus.state === 'ready' ? (
          <>
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            <Cpu className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>
              MiniLM 384d ({embedderStatus.embeddedCount}/{embedderStatus.totalCount})
            </span>
          </>
        ) : (
          <>
            <span className="h-2 w-2 rounded-full bg-slate-400" />
            <span>Topology Fallback</span>
          </>
        )}
      </div>
    </div>
  );
}
