import { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Lightbulb,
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
import { VisualBlockRenderer } from './visuals/VisualBlockRenderer';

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
  onStartChallenge,
  onOpenSettings,
  onClose,
}: PrimerDrawerProps) {
  const [isExpanded, setIsExpanded] = useState(false);

  const { primer, isLoading, isFromCache, error, isMissingKeyError, regenerate } = usePrimer({
    profileId,
    graphId,
    sessionContext,
    providerId,
    modelId,
    apiKey,
    store,
  });

  const providerMeta = PROVIDER_CATALOG[providerId];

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

              {isFromCache && !isLoading && (
                <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                  Cached locally
                </span>
              )}
            </div>

            <h2 className="mt-1.5 truncate text-base font-semibold text-slate-900 dark:text-slate-100">
              {sessionContext.targetNode.label}
            </h2>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => void regenerate()}
              disabled={isLoading}
              className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              aria-label="Regenerate concept primer"
              title="Regenerate primer"
            >
              <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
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
      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-sm">
        {isLoading && (
          <div className="flex flex-col items-center justify-center gap-3 py-16 text-center text-slate-500 dark:text-slate-400">
            <Loader2 className="h-7 w-7 animate-spin text-indigo-500" />
            <div className="text-sm font-medium text-slate-700 dark:text-slate-200">
              Authoring anchored primer &amp; visual figures...
            </div>
            <p className="max-w-xs text-xs">
              Bridging from your mastered concepts using {providerMeta.label}.
            </p>
          </div>
        )}

        {error && !isLoading && (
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

        {primer && !isLoading && (
          <>
            <h3 className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-50">
              {primer.title}
            </h3>

            {/* Bridge from Owned Anchor Concepts */}
            <section className="rounded-xl border border-sky-200/90 bg-sky-50/70 p-3.5 text-xs leading-relaxed text-slate-700 dark:border-sky-500/30 dark:bg-sky-950/30 dark:text-slate-200">
              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-sky-800 uppercase dark:text-sky-300">
                <Lightbulb className="h-3.5 w-3.5" />
                <span>Bridge From What You Know</span>
              </div>
              <RichMessageContent content={primer.bridgeFromAnchors} variant="assistant" />
            </section>

            {/* Interactive Visual Figures */}
            {primer.visuals.length > 0 && (
              <div className="space-y-3">
                {primer.visuals.map((visual, idx) => (
                  <VisualBlockRenderer key={`${visual.type}-${idx}`} block={visual} />
                ))}
              </div>
            )}

            {/* Structured Concept Sections */}
            <div className="space-y-4">
              {primer.sections.map((section, idx) => (
                <section key={`${section.heading}-${idx}`} className="space-y-1.5">
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    <RichMessageContent content={section.heading} variant="assistant" />
                  </h4>
                  <div className="text-[13.5px] leading-relaxed text-slate-700 dark:text-slate-300">
                    <RichMessageContent content={section.bodyMarkdown} variant="assistant" />
                  </div>
                </section>
              ))}
            </div>

            {/* Worked Example */}
            <section className="rounded-xl border border-indigo-200/80 bg-indigo-50/50 p-3.5 dark:border-indigo-500/30 dark:bg-indigo-950/25">
              <div className="mb-1.5 text-xs font-semibold text-indigo-900 dark:text-indigo-200">
                Worked Example · {primer.workedExample.title}
              </div>
              <div className="text-[13px] leading-relaxed text-slate-700 dark:text-slate-200">
                <RichMessageContent content={primer.workedExample.contentMarkdown} variant="assistant" />
              </div>
            </section>

            {/* Common Pitfall */}
            <section className="rounded-xl border border-amber-200/90 bg-amber-50/65 p-3.5 text-xs leading-relaxed text-amber-950 dark:border-amber-500/30 dark:bg-amber-950/25 dark:text-amber-200">
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-300">
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>Common Pitfall</span>
              </div>
              <RichMessageContent content={primer.commonPitfall} variant="assistant" />
            </section>

            {/* Readiness Check Prompt */}
            <section className="rounded-xl border border-emerald-200/90 bg-emerald-50/65 p-3.5 text-xs leading-relaxed text-emerald-950 dark:border-emerald-500/30 dark:bg-emerald-950/25 dark:text-emerald-200">
              <div className="mb-1 font-semibold text-emerald-800 dark:text-emerald-300">
                Ready to Test Yourself?
              </div>
              <RichMessageContent content={primer.selfCheckPrompt} variant="assistant" />
            </section>
          </>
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
