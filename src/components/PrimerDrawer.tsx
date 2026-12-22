import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Calculator,
  Clock,
  GitFork,
  Globe2,
  Layers,
  Lightbulb,
  LineChart,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  RefreshCw,
  Send,
  Settings2,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type {
  AudienceLevel,
  CandidateNode,
  ModelRoutingMode,
  ProviderId,
  RemediationSpaceSuggestion,
  SessionContext,
  VisualBlockType,
} from '../schema';
import { usePrimer, type AtlasPersistenceStore } from '../services/usePrimer';
import { PROVIDER_CATALOG } from '../services/useProviderSettings';
import { useRemediation } from '../services/useRemediation';
import { useVoiceMode } from '../services/useVoiceMode';
import { RemediationPlanPanel } from './RemediationPlanPanel';
import { RichMessageContent } from './RichMessageContent';

const AUDIENCE_BADGE: Record<AudienceLevel, string> = {
  child_elementary: 'Elementary',
  youth_middle_high: 'Kids / Youth',
  adult_general: 'Adult',
  adult_expert: 'Adult Expert',
};

type SteeringChip = {
  id: string;
  label: string;
  prompt: string;
  visualType?: VisualBlockType;
  icon: 'map' | 'plot' | 'diagram' | 'timeline' | 'analogy' | 'example';
};

const STEERING_CHIPS: readonly SteeringChip[] = [
  {
    id: 'map',
    label: 'Show Map',
    prompt: 'Show a geographic map illustrating where this concept happened or applies.',
    visualType: 'map',
    icon: 'map',
  },
  {
    id: 'plot',
    label: 'Plot Curve',
    prompt: 'Plot an interactive mathematical curve with parameter sliders to show how this behaves.',
    visualType: 'plot',
    icon: 'plot',
  },
  {
    id: 'diagram',
    label: 'Flow Diagram',
    prompt: 'Draw a concise step-by-step concept diagram showing how the parts interact.',
    visualType: 'diagram',
    icon: 'diagram',
  },
  {
    id: 'timeline',
    label: 'Timeline',
    prompt: 'Show a chronological timeline of the key milestones and breakthroughs.',
    visualType: 'timeline',
    icon: 'timeline',
  },
  {
    id: 'analogy',
    label: 'Simpler Analogy',
    prompt: 'Re-explain the core intuition using a simpler everyday analogy from what I already know.',
    icon: 'analogy',
  },
  {
    id: 'example',
    label: 'Worked Example',
    prompt: 'Walk through another concrete worked example step by step.',
    icon: 'example',
  },
];

function renderChipIcon(icon: SteeringChip['icon']) {
  switch (icon) {
    case 'map':
      return <Globe2 className="h-3 w-3 text-sky-600 dark:text-sky-400" />;
    case 'plot':
      return <LineChart className="h-3 w-3 text-indigo-600 dark:text-indigo-400" />;
    case 'diagram':
      return <GitFork className="h-3 w-3 text-violet-600 dark:text-violet-400" />;
    case 'timeline':
      return <Clock className="h-3 w-3 text-amber-600 dark:text-amber-400" />;
    case 'analogy':
      return <Lightbulb className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />;
    case 'example':
      return <Calculator className="h-3 w-3 text-rose-600 dark:text-rose-400" />;
  }
}

export type PrimerDrawerProps = {
  profileId: string;
  graphId: string;
  sessionContext: SessionContext;
  existingNodeIds?: readonly string[];
  providerId: ProviderId;
  modelId: string;
  fallbackModelIds?: readonly string[];
  fastDecisionModelId?: string;
  remediationModelId?: string;
  remediationFallbackModelIds?: readonly string[];
  routingMode?: ModelRoutingMode;
  apiKey: string | null;
  store?: AtlasPersistenceStore;
  mockChunkDelayMs?: number;
  onAddPrerequisiteNodes?: (
    targetNodeId: string,
    candidates: readonly CandidateNode[],
  ) => Promise<unknown>;
  onAddPrerequisiteChain?: (
    targetNodeId: string,
    prerequisites: readonly CandidateNode[],
  ) => Promise<{ addedNodeIds: string[]; chainNodeIds: string[] }>;
  onLaunchFoundationsSpace?: (suggestion: RemediationSpaceSuggestion) => void;
  onSelectNode?: (nodeId: string) => void;
  onStartChallenge: () => void;
  onOpenSettings: () => void;
  onClose: () => void;
};

export function PrimerDrawer({
  profileId,
  graphId,
  sessionContext,
  existingNodeIds = [],
  providerId,
  modelId,
  fallbackModelIds,
  fastDecisionModelId,
  remediationModelId,
  remediationFallbackModelIds,
  routingMode,
  apiKey,
  store,
  mockChunkDelayMs,
  onAddPrerequisiteNodes,
  onAddPrerequisiteChain,
  onLaunchFoundationsSpace,
  onSelectNode,
  onStartChallenge,
  onOpenSettings,
  onClose,
}: PrimerDrawerProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [followUpDraft, setFollowUpDraft] = useState('');
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  const {
    isSttSupported,
    isListening,
    interimTranscript,
    voiceError,
    startListening,
    stopListening,
    clearVoiceError,
  } = useVoiceMode();

  const {
    primer,
    streamingBody,
    isStreaming,
    isModelReasoning,
    followUps,
    streamingFollowUp,
    isFollowUpStreaming,
    isFromCache,
    lastServedModel,
    error,
    isMissingKeyError,
    regenerate,
    cancelStreaming,
    askFollowUp,
  } = usePrimer({
    profileId,
    graphId,
    sessionContext,
    providerId,
    modelId,
    fallbackModelIds,
    fastDecisionModelId,
    routingMode,
    apiKey,
    store,
    mockChunkDelayMs,
  });

  const remediation = useRemediation({
    sessionContext,
    origin: 'primer',
    existingNodeIds,
    providerId,
    modelId: remediationModelId ?? modelId,
    fallbackModelIds: remediationFallbackModelIds ?? fallbackModelIds,
    routingMode,
    apiKey,
  });

  useEffect(() => {
    if (followUps.length > 0 || isFollowUpStreaming || remediation.plan || remediation.isLoading) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [
    followUps.length,
    isFollowUpStreaming,
    streamingFollowUp,
    remediation.plan,
    remediation.isLoading,
  ]);

  const canRemediate = Boolean(
    onAddPrerequisiteNodes && onAddPrerequisiteChain && onLaunchFoundationsSpace,
  );

  const handleRequestPrerequisites = () => {
    const learnerQuestions = followUps
      .filter((m) => m.role === 'user')
      .map((m) => m.content);
    void remediation.requestPlan({ learnerQuestions });
  };

  const providerMeta = PROVIDER_CATALOG[providerId];
  const visibleMarkdown = primer?.markdownBody ?? streamingBody;
  const isBusy = isStreaming || isFollowUpStreaming;

  useEffect(() => {
    stopListening();
  }, [sessionContext.targetNode.id, stopListening]);

  const handleToggleMic = () => {
    if (isListening) {
      stopListening();
      return;
    }
    startListening({
      onFinalTranscript: (transcript) => {
        setFollowUpDraft((prev) => {
          const trimmed = prev.trimEnd();
          return trimmed ? `${trimmed} ${transcript}` : transcript;
        });
      },
    });
  };

  const handleSubmitFollowUp = async () => {
    stopListening();
    const trimmed = followUpDraft.trim();
    if (!trimmed || isBusy || !primer) return;
    setFollowUpDraft('');
    await askFollowUp(trimmed);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void handleSubmitFollowUp();
    }
  };

  return (
    <aside
      aria-label="Concept learning primer drawer"
      className={`absolute inset-0 z-20 flex h-full w-full flex-col border-l border-slate-200 bg-white/96 shadow-xl backdrop-blur-md transition-[width] duration-200 sm:relative sm:inset-auto dark:border-slate-800 dark:bg-slate-900/96 ${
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
                className="inline-flex max-w-full items-center gap-1 rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 transition hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                title={
                  lastServedModel?.fallbackUsed
                    ? `Stepped down automatically to ${lastServedModel.modelId} after primary model quota/availability limit. Click to configure.`
                    : `Active model: ${lastServedModel?.modelId ?? modelId}. Click to change provider or routing.`
                }
              >
                <Settings2 className="h-3 w-3 shrink-0" />
                <span>{providerMeta.shortLabel}</span>
                {providerId !== 'mock' && (
                  <span className="max-w-[140px] truncate font-mono text-[10px] text-slate-500 dark:text-slate-400">
                    · {lastServedModel?.modelId ?? modelId}
                  </span>
                )}
              </button>

              {lastServedModel?.fallbackUsed && (
                <span
                  className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                  title={`Automatically stepped down to ${lastServedModel.modelId} due to quota or model availability.`}
                >
                  Fallback
                </span>
              )}

              {isFromCache && !isBusy && (
                <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                  Cached locally
                </span>
              )}

              {isBusy && (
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
              onClick={() => {
                stopListening();
                void regenerate();
              }}
              disabled={isBusy}
              className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              aria-label="Regenerate concept primer"
              title="Regenerate primer"
            >
              <RefreshCw className={`h-4 w-4 ${isStreaming ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => setIsExpanded((prev) => !prev)}
              className="hidden rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 sm:inline-flex dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              aria-label={isExpanded ? 'Collapse primer width' : 'Expand primer width'}
              title={isExpanded ? 'Compact width' : 'Expand width for figures'}
            >
              {isExpanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => {
                stopListening();
                onClose();
              }}
              className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              aria-label="Close primer drawer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
          Interactive expository mode (0 mastery credit). Ask follow-ups or request maps, plots,
          diagrams, and timelines below—then earn mastery in Socratic Challenge.
        </p>
      </div>

      {/* Body */}
      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-[13.5px] leading-relaxed text-slate-700 dark:text-slate-200">
        {isStreaming && !visibleMarkdown && (
          <div className="flex flex-col items-center justify-center gap-3 py-16 text-center text-slate-500 dark:text-slate-400">
            <Loader2 className="h-7 w-7 animate-spin text-indigo-500" />
            <div className="text-sm font-medium text-slate-700 dark:text-slate-200">
              {isModelReasoning
                ? `${providerMeta.label} is reasoning before writing...`
                : `Starting primer stream via ${providerMeta.label}...`}
            </div>
            <p className="max-w-xs text-xs">
              Content streams live as tokens arrive (reasoning models may take a few seconds before
              the first token).
            </p>
            <button
              type="button"
              onClick={cancelStreaming}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 transition hover:bg-rose-50 dark:border-rose-500/40 dark:bg-slate-900 dark:text-rose-300 dark:hover:bg-rose-950/40"
            >
              <Square className="h-3 w-3 fill-current" />
              <span>Cancel</span>
            </button>
          </div>
        )}

        {error && !isBusy && (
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

        {/* Interactive Learner-Steered Follow-Up Thread */}
        {(followUps.length > 0 || isFollowUpStreaming) && (
          <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <div className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase dark:text-slate-500">
              Guided Exploration
            </div>

            {followUps.map((msg, idx) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={`${msg.timestamp}-${idx}`}
                  className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed ${
                      isUser
                        ? 'rounded-br-sm bg-teal-600 text-white shadow-xs dark:bg-teal-500'
                        : 'w-full rounded-bl-sm border border-slate-200 bg-slate-50/90 text-slate-700 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-200'
                    }`}
                  >
                    <div
                      className={`mb-1 text-[10px] font-semibold tracking-wider uppercase ${
                        isUser ? 'text-teal-100/90' : 'text-teal-700 dark:text-teal-300'
                      }`}
                    >
                      {isUser ? 'You' : 'Expository Guide'}
                    </div>
                    <RichMessageContent
                      content={msg.content}
                      variant={isUser ? 'user' : 'assistant'}
                    />
                  </div>
                </div>
              );
            })}

            {isFollowUpStreaming && (
              <div className="flex justify-start">
                <div className="w-full rounded-2xl rounded-bl-sm border border-teal-200 bg-teal-50/50 px-3.5 py-2.5 text-[13px] leading-relaxed text-slate-700 dark:border-teal-500/30 dark:bg-teal-950/25 dark:text-slate-200">
                  <div className="mb-1 flex items-center justify-between gap-2 text-[10px] font-semibold tracking-wider text-teal-700 uppercase dark:text-teal-300">
                    <span className="flex items-center gap-1.5">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      <span>
                        {isModelReasoning && !streamingFollowUp
                          ? 'Expository Guide reasoning...'
                          : 'Expository Guide streaming...'}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={cancelStreaming}
                      aria-label="Stop generating follow-up"
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold normal-case text-rose-600 transition hover:bg-rose-100 dark:text-rose-300 dark:hover:bg-rose-500/20"
                    >
                      <Square className="h-2.5 w-2.5 fill-current" />
                      <span>Stop</span>
                    </button>
                  </div>
                  {streamingFollowUp ? (
                    <RichMessageContent content={streamingFollowUp} variant="assistant" />
                  ) : (
                    <span className="text-slate-500 dark:text-slate-400">
                      {isModelReasoning
                        ? 'Model is reasoning internally before replying...'
                        : 'Preparing explanation...'}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {canRemediate && (remediation.isLoading || remediation.error || remediation.plan) && (
          <RemediationPlanPanel
            plan={remediation.plan}
            isLoading={remediation.isLoading}
            error={remediation.error}
            isMissingKeyError={remediation.isMissingKeyError}
            existingNodeIds={existingNodeIds}
            onRetry={handleRequestPrerequisites}
            onCancel={remediation.cancel}
            onOpenSettings={onOpenSettings}
            onAddSinglePrerequisite={(candidate) =>
              onAddPrerequisiteNodes!(sessionContext.targetNode.id, [candidate])
            }
            onAddAllPrerequisites={(prerequisites) =>
              onAddPrerequisiteChain!(sessionContext.targetNode.id, prerequisites)
            }
            onLaunchFoundationsSpace={(suggestion) => {
              stopListening();
              onLaunchFoundationsSpace!(suggestion);
            }}
            onJumpToNode={
              onSelectNode
                ? (nodeId) => {
                    stopListening();
                    onSelectNode(nodeId);
                  }
                : undefined
            }
          />
        )}

        <div ref={scrollEndRef} />
      </div>

      {/* Interactive Steering Controls + Follow-Up Composer + Challenge Handoff */}
      <div className="space-y-2.5 border-t border-slate-200 bg-slate-50/80 p-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] dark:border-slate-800 dark:bg-slate-950/70">
        {/* One-Click Steering & Visual Request Chips */}
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Steer exposition and request visual figures"
        >
          {STEERING_CHIPS.map((chip) => (
            <button
              key={chip.id}
              type="button"
              disabled={isBusy || !primer}
              onClick={() => void askFollowUp(chip.prompt, chip.visualType)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 shadow-2xs transition hover:border-teal-400 hover:text-teal-700 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-teal-400 dark:hover:text-teal-300"
            >
              {renderChipIcon(chip.icon)}
              <span>{chip.label}</span>
            </button>
          ))}
        </div>

        {(isListening || voiceError) && (
          <div
            role="status"
            className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-[11px] ${
              voiceError
                ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-200'
                : 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-500/40 dark:bg-rose-950/40 dark:text-rose-200'
            }`}
          >
            <span className="flex items-center gap-1.5 truncate">
              {isListening && (
                <span className="inline-block h-2 w-2 shrink-0 animate-pulse rounded-full bg-rose-500" />
              )}
              <span className="truncate">
                {voiceError ??
                  (interimTranscript
                    ? `Listening: “${interimTranscript}”`
                    : 'Listening — speak your question or visual request...')}
              </span>
            </span>
            {voiceError ? (
              <button
                type="button"
                onClick={clearVoiceError}
                aria-label="Dismiss voice notice"
                className="rounded p-0.5 hover:bg-black/5 dark:hover:bg-white/10"
              >
                <X className="h-3 w-3" />
              </button>
            ) : (
              <button
                type="button"
                onClick={stopListening}
                className="shrink-0 font-semibold underline underline-offset-2"
              >
                Stop
              </button>
            )}
          </div>
        )}

        {/* Free-Form Follow-Up Input */}
        <div className="flex items-end gap-2">
          <textarea
            value={followUpDraft}
            onChange={(event) => setFollowUpDraft(event.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isBusy || !primer}
            rows={1}
            placeholder={
              isSttSupported
                ? "Ask or tap mic (e.g., 'Show a map', 'Explain simpler')..."
                : "Ask a follow-up or steer the lesson (e.g., 'Show a map', 'Explain simpler')..."
            }
            aria-label="Steer expository lesson"
            className="flex-1 resize-none rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 placeholder:text-slate-400 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 focus:outline-none disabled:opacity-60 sm:text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
          />
          {isSttSupported && (
            <button
              type="button"
              onClick={handleToggleMic}
              disabled={isBusy || !primer}
              aria-pressed={isListening}
              aria-label={isListening ? 'Stop voice input' : 'Start voice input'}
              title={isListening ? 'Stop listening' : 'Ask follow-up by voice'}
              className={`flex h-9.5 w-9.5 shrink-0 items-center justify-center rounded-xl border shadow-xs transition disabled:cursor-not-allowed disabled:opacity-40 ${
                isListening
                  ? 'animate-pulse border-rose-500 bg-rose-600 text-white hover:bg-rose-700'
                  : 'border-slate-300 bg-white text-slate-700 hover:border-teal-400 hover:text-teal-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-teal-400 dark:hover:text-teal-300'
              }`}
            >
              {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleSubmitFollowUp()}
            disabled={!followUpDraft.trim() || isBusy || !primer}
            aria-label="Send expository question"
            className="flex h-9.5 w-9.5 shrink-0 items-center justify-center rounded-xl bg-teal-600 text-white shadow-xs transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-teal-500 dark:hover:bg-teal-400"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>

        {/* Handoff CTA to earn mastery + Inward Prerequisites Escape Hatch */}
        <div className="flex items-stretch gap-2">
          {canRemediate && (
            <button
              type="button"
              disabled={isBusy || !primer || remediation.isLoading}
              onClick={handleRequestPrerequisites}
              title="Too advanced right now? Suggest prerequisite nodes or spin up a dedicated foundations space."
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs font-semibold text-amber-900 shadow-2xs transition hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-45 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-200 dark:hover:bg-amber-900/50"
            >
              {remediation.isLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Layers className="h-3.5 w-3.5" />
              )}
              <span className="sm:hidden">Prerequisites</span>
              <span className="hidden sm:inline">Need Prerequisites?</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              stopListening();
              onStartChallenge();
            }}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 sm:gap-2 sm:px-4 dark:bg-indigo-500 dark:hover:bg-indigo-400"
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            <span className="sm:hidden">Test Me · {sessionContext.sessionMode}</span>
            <span className="hidden sm:inline">
              Test Understanding · Launch {sessionContext.sessionMode} Session
            </span>
            <ArrowRight className="h-3.5 w-3.5 shrink-0" />
          </button>
        </div>
      </div>
    </aside>
  );
}
