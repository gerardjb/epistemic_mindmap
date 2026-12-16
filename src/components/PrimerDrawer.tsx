import { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Loader2,
  Maximize2,
  Minimize2,
  RefreshCw,
  Settings2,
  Sparkles,
  X,
} from 'lucide-react';
import type { AudienceLevel, ProviderId, SessionContext } from '../schema';
import { usePrimer, type AtlasPersistenceStore } from '../services/usePrimer';
import { PROVIDER_CATALOG } from '../services/useProviderSettings';
import { RichMessageContent } from './RichMessageContent';

const AUDIENCE_BADGE: Record<AudienceLevel, string> = {
  child_elementary: 'Elementary',
  youth_middle_high: 'Kids / Youth',
  adult_general: 'Adult',
  adult_expert: 'Adult Expert',
};

export type PrimerDrawerProps = {
  profileId: string;
  graphId: string;
  sessionContext: SessionContext;
  providerId: ProviderId;
  modelId: string;
  apiKey: string | null;
  store?: AtlasPersistenceStore;
  mockChunkDelayMs?: number;
  onStartChallenge: () => void;
  onOpenSettings: () => void;
  onClose: () => void;
};

export function PrimerDrawer({
  profileId,
  graphId,
  sessionContext,
  providerId,
  modelId,
  apiKey,
  store,
  mockChunkDelayMs,
  onStartChallenge,
  onOpenSettings,
  onClose,
}: PrimerDrawerProps) {
  const [isExpanded, setIsExpanded] = useState(false);

  const { primer, streamingBody, isStreaming, isFromCache, error, isMissingKeyError, regenerate } =
    usePrimer({
      profileId,
      graphId,
      sessionContext,
      providerId,
      modelId,
      apiKey,
      store,
      mockChunkDelayMs,
    });

  const providerMeta = PROVIDER_CATALOG[providerId];
  const visibleMarkdown = primer?.markdownBody ?? streamingBody;

  return (
    <aside
      aria-label="Concept learning primer drawer"
      className={`flex h-full w-full flex-col border-l border-slate-200 bg-white/96 shadow-xl backdrop-blur-md transition-[width] duration-200 dark:border-slate-800 dark:bg-slate-900/96 ${
        isExpanded ? 'sm:w-[640px] lg:w-[760px]' : 'sm:w-[480px] lg:w-[540px]'
      }`}
    >
      {/* Header */}
      <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-md border border-teal-300 bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-800 dark:border-teal-500/40 dark:bg-teal-500/15 dark:text-teal-300">
                <BookOpen className="h-3 w-3" />
                LEARN PRIMER
              </span>

              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {AUDIENCE_BADGE[sessionContext.pedagogicalConstraints.audienceLevel]}
              </span>

              <button
                type="button"
                onClick={onOpenSettings}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 transition hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                title="Change LLM provider or BYOK API key"
              >
                <Settings2 className="h-3 w-3" />
                <span>{providerMeta.shortLabel}</span>
              </button>

              {isFromCache && !isStreaming && (
                <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                  Cached locally
                </span>
              )}

              {isStreaming && (
                <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                  <Loader2 className="h-2.5 w-2.5 animate-spin" />
                  Streaming...
                </span>
              )}
            </div>

            <h2 className="mt-1.5 truncate text-base font-semibold text-slate-900 dark:text-slate-100">
              {primer?.title ?? sessionContext.targetNode.label}
            </h2>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => void regenerate()}
              disabled={isStreaming}
              className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              aria-label="Regenerate concept primer"
              title="Regenerate primer"
            >
              <RefreshCw className={`h-4 w-4 ${isStreaming ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => setIsExpanded((prev) => !prev)}
              className="hidden rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 sm:inline-flex dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              aria-label={isExpanded ? 'Collapse primer width' : 'Expand primer width'}
              title={isExpanded ? 'Compact width' : 'Expand width for figures'}
            >
              {isExpanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              aria-label="Close primer drawer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
          Expository mode builds your mental model (0 mastery credit). Earn proficiency by explaining
          causal mechanisms in the Socratic Challenge.
        </p>
      </div>

      {/* Body */}
      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-[13.5px] leading-relaxed text-slate-700 dark:text-slate-200">
        {isStreaming && !visibleMarkdown && (
          <div className="flex flex-col items-center justify-center gap-3 py-16 text-center text-slate-500 dark:text-slate-400">
            <Loader2 className="h-7 w-7 animate-spin text-indigo-500" />
            <div className="text-sm font-medium text-slate-700 dark:text-slate-200">
              Starting primer stream via {providerMeta.label}...
            </div>
            <p className="max-w-xs text-xs">
              Content streams live as tokens arrive (reasoning models may take a few seconds before
              the first token).
            </p>
          </div>
        )}

        {error && !isStreaming && (
          <div
            role="alert"
            className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-xs text-rose-800 dark:border-rose-500/40 dark:bg-rose-950/40 dark:text-rose-200"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <div className="flex-1 space-y-2">
                <p className="font-medium">{error}</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void regenerate()}
                    className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-rose-700"
                  >
                    Retry
                  </button>
                  {isMissingKeyError && (
                    <button
                      type="button"
                      onClick={onOpenSettings}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-50 dark:border-rose-700 dark:bg-slate-900 dark:text-rose-200"
                    >
                      <Settings2 className="h-3.5 w-3.5" />
                      Provider Settings
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {visibleMarkdown && (
          <RichMessageContent content={visibleMarkdown} variant="assistant" />
        )}
      </div>

      {/* Footer CTA handing off to Socratic Challenge */}
      <div className="border-t border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
        <button
          type="button"
          onClick={onStartChallenge}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-400"
        >
          <Sparkles className="h-4 w-4" />
          <span>Test Understanding · Launch {sessionContext.sessionMode} Session</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </aside>
  );
}
