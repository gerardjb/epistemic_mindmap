import { useState, type FormEvent } from 'react';
import {
  Compass,
  Cpu,
  FolderPlus,
  Loader2,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { EmbedderStatus } from '../services/useAtlasState';

export type DistalTopicNudge = {
  topic: string;
  activeGraphTitle: string;
  closestNodeLabel: string | null;
  maxSimilarity: number | null;
  embedding?: number[];
};

export type ExploreTopicBarProps = {
  isExploring: boolean;
  isGeneratingSpace?: boolean;
  embedderStatus: EmbedderStatus;
  distalNudge?: DistalTopicNudge | null;
  onExploreTopic: (topic: string) => Promise<unknown>;
  onOpenNewSpace: () => void;
  onCreateSpaceFromNudge?: (topic: string) => void;
  onAddDistalHereAnyway?: (nudge: DistalTopicNudge) => Promise<unknown>;
  onDismissNudge?: () => void;
};

export function ExploreTopicBar({
  isExploring,
  isGeneratingSpace = false,
  embedderStatus,
  distalNudge = null,
  onExploreTopic,
  onOpenNewSpace,
  onCreateSpaceFromNudge,
  onAddDistalHereAnyway,
  onDismissNudge,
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
    <div className="pointer-events-none absolute top-3 right-3 left-3 z-10 flex flex-col gap-2 sm:top-4 sm:right-4 sm:left-4">
      <div className="flex items-center justify-between gap-1.5 sm:flex-wrap sm:gap-2">
        <div className="pointer-events-auto flex min-w-0 flex-1 items-center gap-1.5 sm:max-w-xl sm:flex-initial">
          <form
            onSubmit={(event) => void handleSubmit(event)}
            aria-label="Explore related topic"
            className="flex min-w-0 flex-1 items-center gap-1 rounded-xl border border-slate-200/90 bg-white/92 p-1 shadow-sm backdrop-blur-md transition focus-within:border-indigo-400 focus-within:ring-2 focus-within:ring-indigo-500/20 sm:gap-1.5 sm:p-1.5 dark:border-slate-800/90 dark:bg-slate-900/88 dark:focus-within:border-indigo-400"
          >
            <Search className="ml-1.5 h-4 w-4 shrink-0 text-slate-400 sm:ml-2 dark:text-slate-500" />
            <input
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              disabled={isExploring}
              placeholder="Explore related topic..."
              aria-label="Explore related topic input"
              className="min-w-0 flex-1 bg-transparent px-1 py-1 text-base text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:opacity-60 sm:px-1.5 sm:text-xs dark:text-slate-100 dark:placeholder:text-slate-500"
            />
            <button
              type="submit"
              disabled={!query.trim() || isExploring}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-45 sm:gap-1.5 sm:px-3 dark:bg-indigo-500 dark:hover:bg-indigo-400"
            >
              {isExploring ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span className="hidden sm:inline">Projecting...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Explore</span>
                </>
              )}
            </button>
          </form>

          <button
            type="button"
            onClick={onOpenNewSpace}
            disabled={isGeneratingSpace}
            title="Generate a brand-new naive Knowledge Space on any subject"
            aria-label="Create new knowledge space"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/92 text-xs font-semibold text-slate-700 shadow-sm backdrop-blur-md transition hover:border-indigo-300 hover:bg-indigo-50/90 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 sm:h-auto sm:w-auto sm:px-3 sm:py-2.5 dark:border-slate-800/90 dark:bg-slate-900/88 dark:text-slate-200 dark:hover:border-indigo-500/50 dark:hover:bg-indigo-950/60 dark:hover:text-indigo-300"
          >
            {isGeneratingSpace ? (
              <Loader2 className="h-4 w-4 animate-spin text-indigo-500 sm:h-3.5 sm:w-3.5" />
            ) : (
              <Plus className="h-4 w-4 text-indigo-600 sm:h-3.5 sm:w-3.5 dark:text-indigo-400" />
            )}
            <span className="hidden sm:inline">New Space</span>
          </button>
        </div>

        {/* Local MiniLM-L6-v2 Web Worker Status Pill — compact icon pill on mobile, full label on sm+ */}
        <div
          className="pointer-events-auto inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/90 px-2.5 text-[11px] font-medium text-slate-600 shadow-xs backdrop-blur-md sm:h-auto sm:px-3 sm:py-1.5 dark:border-slate-800/90 dark:bg-slate-900/85 dark:text-slate-300"
          title={embedderStatus.detail ?? 'Local 384-dim MiniLM-L6-v2 Web Worker embedder'}
          aria-live="polite"
        >
          {embedderStatus.state === 'loading_model' || embedderStatus.state === 'embedding' ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-500" />
              <span className="hidden sm:inline">
                {embedderStatus.state === 'loading_model'
                  ? `Loading MiniLM (${embedderStatus.progress}%)`
                  : `Embedding ${embedderStatus.embeddedCount}/${embedderStatus.totalCount}`}
              </span>
            </>
          ) : embedderStatus.state === 'ready' ? (
            <>
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              <Cpu className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span className="hidden sm:inline">
                MiniLM 384d ({embedderStatus.embeddedCount}/{embedderStatus.totalCount})
              </span>
            </>
          ) : (
            <>
              <span className="h-2 w-2 rounded-full bg-slate-400" />
              <span className="hidden sm:inline">Topology Fallback</span>
            </>
          )}
        </div>
      </div>

      {/* Deterministic Domain-Fit Nudge Card */}
      {distalNudge && (
        <div
          role="region"
          aria-label="New knowledge space suggestion"
          className="pointer-events-auto w-full max-w-xl rounded-xl border border-amber-300/90 bg-white/96 p-3 shadow-lg backdrop-blur-md dark:border-amber-500/40 dark:bg-slate-900/95"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2.5">
              <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
                <Compass className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  &ldquo;{distalNudge.topic}&rdquo; looks far outside &ldquo;
                  {distalNudge.activeGraphTitle}&rdquo;
                </p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                  {distalNudge.closestNodeLabel && distalNudge.maxSimilarity !== null ? (
                    <>
                      Closest concept in this map is{' '}
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {distalNudge.closestNodeLabel}
                      </span>{' '}
                      (cosine similarity {distalNudge.maxSimilarity.toFixed(2)}). Spinning up a
                      dedicated Knowledge Space keeps analogies coherent instead of mixing unrelated
                      domains.
                    </>
                  ) : (
                    <>
                      This topic sits far from the current map&apos;s semantic neighborhood.
                      Spinning up a dedicated Knowledge Space keeps analogies coherent.
                    </>
                  )}
                </p>
              </div>
            </div>

            {onDismissNudge && (
              <button
                type="button"
                onClick={onDismissNudge}
                aria-label="Dismiss new space suggestion"
                className="rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-2 pl-9">
            {onCreateSpaceFromNudge && (
              <button
                type="button"
                onClick={() => onCreateSpaceFromNudge(distalNudge.topic)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-400"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                <span>Create New Space</span>
              </button>
            )}
            {onAddDistalHereAnyway && (
              <button
                type="button"
                disabled={isExploring}
                onClick={() => void onAddDistalHereAnyway(distalNudge)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <span>Add Here Anyway</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
