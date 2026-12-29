import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Compass,
  Layers,
  ListChecks,
  Loader2,
  Lock,
  MessageSquareText,
  Mic,
  MicOff,
  PenLine,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Settings2,
  ShieldCheck,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type {
  CandidateNode,
  CartographerDiff,
  ChallengeFormat,
  ChatMessage,
  GamificationLevel,
  ModelRoutingMode,
  PracticeAttemptSummary,
  ProviderId,
  RemediationSpaceSuggestion,
  SelfConfidence,
  SessionContext,
  SessionMode,
} from '../schema';
import type { SessionEvaluationOutcome } from '../services/useAtlasState';
import { useChallengeSession } from '../services/useChallengeSession';
import { PROVIDER_CATALOG } from '../services/useProviderSettings';
import { useRemediation } from '../services/useRemediation';
import { useVoiceMode } from '../services/useVoiceMode';
import { DrillPracticeLoop } from './DrillPracticeLoop';
import { MasteryCeremonyCard } from './MasteryCeremonyCard';
import { McqPracticeLoop } from './McqPracticeLoop';
import { RemediationPlanPanel } from './RemediationPlanPanel';
import { RichMessageContent } from './RichMessageContent';

const MODE_STYLE: Record<
  SessionMode,
  {
    label: string;
    badgeClass: string;
  }
> = {
  REVIEW: {
    label: 'REVIEW',
    badgeClass:
      'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-300',
  },
  SCAFFOLD: {
    label: 'SCAFFOLD',
    badgeClass:
      'border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-500/40 dark:bg-sky-500/15 dark:text-sky-300',
  },
  FRONTIER: {
    label: 'FRONTIER',
    badgeClass:
      'border-violet-300 bg-violet-50 text-violet-800 dark:border-violet-500/40 dark:bg-violet-500/15 dark:text-violet-300',
  },
};

const QUALITY_LABELS: Record<1 | 2 | 3 | 4, string> = {
  1: '1 / 4 · Emerging',
  2: '2 / 4 · Partial / Surface',
  3: '3 / 4 · Causal Understanding',
  4: '4 / 4 · Deep Transfer Mastery',
};

export type ChallengeDrawerProps = {
  sessionContext: SessionContext;
  existingNodeIds: readonly string[];
  providerId: ProviderId;
  modelId: string;
  fallbackModelIds?: readonly string[];
  evalModelId?: string;
  evalFallbackModelIds?: readonly string[];
  practiceModelId?: string;
  practiceFallbackModelIds?: readonly string[];
  initialFormat?: ChallengeFormat;
  routingMode?: ModelRoutingMode;
  apiKey: string | null;
  mockChunkDelayMs?: number;
  onCommitEvaluation: (params: {
    diff: CartographerDiff;
    messages: readonly ChatMessage[];
    mode: SessionMode;
    format?: ChallengeFormat;
    practiceSummary?: PracticeAttemptSummary;
    providerId: ProviderId;
    selfConfidence?: SelfConfidence;
  }) => Promise<SessionEvaluationOutcome>;
  onAddCandidates: (targetNodeId: string, candidates: readonly CandidateNode[]) => Promise<unknown>;
  onAddPrerequisiteChain?: (
    targetNodeId: string,
    prerequisites: readonly CandidateNode[],
  ) => Promise<{ addedNodeIds: string[]; chainNodeIds: string[] }>;
  onLaunchFoundationsSpace?: (suggestion: RemediationSpaceSuggestion) => void;
  onSelectNode?: (nodeId: string) => void;
  gamificationLevel?: GamificationLevel;
  onOpenSettings: () => void;
  onClose: () => void;
};

type ConfidenceLevel = SelfConfidence;

const CONFIDENCE_OPTIONS: Array<{ id: ConfidenceLevel; label: string }> = [
  { id: 'guessing', label: 'Guessing' },
  { id: 'intuition', label: 'Partial Intuition' },
  { id: 'solid', label: 'Solid Mechanism' },
];

const QUICK_MICRO_PROBES = [
  {
    label: 'Transfer edge case',
    prompt: 'Give me a novel transfer edge case to test my causal understanding of this concept.',
  },
  {
    label: 'Challenge my assumption',
    prompt: 'Challenge a hidden assumption in my reasoning with a counter-example question.',
  },
  {
    label: 'Smaller guiding step',
    prompt: 'I want to break this down further—ask me a smaller Socratic guiding question.',
  },
] as const;

export function ChallengeDrawer({
  sessionContext,
  existingNodeIds,
  providerId,
  modelId,
  fallbackModelIds,
  evalModelId,
  evalFallbackModelIds,
  practiceModelId,
  practiceFallbackModelIds,
  initialFormat,
  routingMode,
  apiKey,
  mockChunkDelayMs,
  onCommitEvaluation,
  onAddCandidates,
  onAddPrerequisiteChain,
  onLaunchFoundationsSpace,
  onSelectNode,
  gamificationLevel = 'subtle',
  onOpenSettings,
  onClose,
}: ChallengeDrawerProps) {
  const [format, setFormat] = useState<ChallengeFormat | null>(initialFormat ?? null);
  const [draft, setDraft] = useState('');
  const [confidence, setConfidence] = useState<ConfidenceLevel | null>(null);
  const lastConfidenceRef = useRef<ConfidenceLevel | null>(null);
  const [evaluatedConfidence, setEvaluatedConfidence] = useState<SelfConfidence | undefined>(
    undefined,
  );
  const [addingCandidateId, setAddingCandidateId] = useState<string | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setFormat(initialFormat ?? null);
  }, [initialFormat, sessionContext.targetNode.id]);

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
    activeContext,
    messages,
    streamingText,
    isStreaming,
    isModelReasoning,
    isEvaluating,
    error,
    isMissingKeyError,
    evaluation,
    addedCandidateIds,
    lastServedModel,
    userTurnCount,
    sendMessage,
    cancelStreaming,
    retryLastTurn,
    completeAndEvaluate,
    restartSession,
    markCandidateAdded,
  } = useChallengeSession({
    enabled: format === 'socratic',
    sessionContext,
    existingNodeIds,
    providerId,
    modelId,
    fallbackModelIds,
    evalModelId,
    evalFallbackModelIds,
    routingMode,
    apiKey,
    mockChunkDelayMs,
    onCommitEvaluation,
  });

  const remediation = useRemediation({
    sessionContext: activeContext,
    origin: 'challenge',
    existingNodeIds,
    providerId,
    modelId: evalModelId ?? modelId,
    fallbackModelIds: evalFallbackModelIds ?? fallbackModelIds,
    routingMode,
    apiKey,
  });

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, streamingText, evaluation, remediation.plan, remediation.isLoading]);

  const canRemediate = Boolean(onAddPrerequisiteChain && onLaunchFoundationsSpace);

  const handleRequestRemediation = () => {
    if (!evaluation) return;
    void remediation.requestPlan({
      misconceptions: evaluation.diff.misconceptionsDetected,
      evidenceSummary: evaluation.diff.evidenceSummary,
      reasoningQuality: evaluation.diff.reasoningQuality,
    });
  };

  // Stop active mic and reset recorded self-confidence when switching target node
  useEffect(() => {
    stopListening();
    lastConfidenceRef.current = null;
    setEvaluatedConfidence(undefined);
  }, [activeContext.targetNode.id, stopListening]);

  const modeStyle = MODE_STYLE[activeContext.sessionMode];
  const providerMeta = PROVIDER_CATALOG[providerId];

  const isFrontierCalibrationReady =
    activeContext.sessionMode === 'FRONTIER' &&
    userTurnCount >= activeContext.pedagogicalConstraints.maxTurnsBeforeDiagnostic;

  const handleToggleMic = () => {
    if (isListening) {
      stopListening();
      return;
    }
    startListening({
      onFinalTranscript: (transcript) => {
        setDraft((prev) => {
          const trimmed = prev.trimEnd();
          return trimmed ? `${trimmed} ${transcript}` : transcript;
        });
      },
    });
  };

  const handleSubmit = async () => {
    stopListening();
    const trimmed = draft.trim();
    if (!trimmed || isStreaming || isEvaluating) return;
    const confidenceTag = confidence
      ? `[Self-assessed confidence: ${CONFIDENCE_OPTIONS.find((c) => c.id === confidence)?.label}] `
      : '';
    if (confidence) {
      lastConfidenceRef.current = confidence;
    }
    setDraft('');
    setConfidence(null);
    await sendMessage(`${confidenceTag}${trimmed}`);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void handleSubmit();
    }
  };

  const handleAddSingleCandidate = async (candidate: CandidateNode) => {
    setAddingCandidateId(candidate.id);
    try {
      await onAddCandidates(activeContext.targetNode.id, [candidate]);
      markCandidateAdded(candidate.id);
    } finally {
      setAddingCandidateId(null);
    }
  };

  return (
    <aside
      aria-label="Socratic challenge drawer"
      className="absolute inset-0 z-20 flex h-full w-full flex-col border-l border-slate-200 bg-white/95 shadow-xl backdrop-blur-md sm:relative sm:inset-auto sm:w-[460px] lg:w-[500px] dark:border-slate-800 dark:bg-slate-900/95"
    >
      {/* Header */}
      <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${modeStyle.badgeClass}`}
              >
                {activeContext.sessionMode === 'REVIEW' && <RefreshCw className="h-3 w-3" />}
                {activeContext.sessionMode === 'SCAFFOLD' && <Layers className="h-3 w-3" />}
                {activeContext.sessionMode === 'FRONTIER' && <Compass className="h-3 w-3" />}
                {modeStyle.label}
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

              {activeContext.pedagogicalConstraints.socraticStrict && (
                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                  <ShieldCheck className="h-3 w-3" />
                  Socratic Strict
                </span>
              )}
            </div>

            <h2 className="mt-1.5 truncate text-base font-semibold text-slate-900 dark:text-slate-100">
              {activeContext.targetNode.label}
            </h2>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                stopListening();
                lastConfidenceRef.current = null;
                setEvaluatedConfidence(undefined);
                restartSession();
              }}
              disabled={format === null || isStreaming || isEvaluating}
              className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              aria-label="Restart Socratic session"
              title="Restart session"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                stopListening();
                onClose();
              }}
              className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              aria-label="Close challenge drawer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Context strip: anchors / diagnostic progress */}
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
          {activeContext.sessionMode === 'SCAFFOLD' && activeContext.anchorNodes.length > 0 && (
            <>
              <span className="font-medium text-slate-500 dark:text-slate-400">Anchors:</span>
              {activeContext.anchorNodes.map((anchor) => (
                <span
                  key={anchor.id}
                  className="rounded-md bg-sky-50 px-2 py-0.5 font-medium text-sky-700 dark:bg-sky-500/10 dark:text-sky-300"
                >
                  {anchor.label} ({Math.round(anchor.proficiency * 100)}%)
                </span>
              ))}
            </>
          )}
          {activeContext.sessionMode === 'FRONTIER' && (
            <span>
              Diagnostic calibration progress:{' '}
              <strong className="font-mono text-slate-800 dark:text-slate-200">
                {Math.min(userTurnCount, activeContext.pedagogicalConstraints.maxTurnsBeforeDiagnostic)}
                /{activeContext.pedagogicalConstraints.maxTurnsBeforeDiagnostic}
              </strong>{' '}
              turns
            </span>
          )}
          {activeContext.sessionMode === 'REVIEW' &&
            activeContext.targetNode.retentionProbability !== undefined && (
              <span>
                FSRS retention:{' '}
                <strong className="font-mono text-amber-600 dark:text-amber-400">
                  {Math.round(activeContext.targetNode.retentionProbability * 100)}%
                </strong>
                {' · '}
                Active recall check
              </span>
            )}
        </div>

        {/* Orthogonal Interaction Format Switcher (does not change SessionMode topology) */}
        <div
          role="tablist"
          aria-label="Practice format"
          className="mt-2.5 grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-slate-100/90 p-1 text-[11px] font-semibold dark:border-slate-800 dark:bg-slate-950/70"
        >
          {(
            [
              { id: 'socratic', label: 'Socratic' },
              { id: 'mcq', label: 'MCQ' },
              { id: 'drill', label: 'Drill' },
            ] as const
          ).map((tab) => {
            const active = format === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  stopListening();
                  setFormat(tab.id);
                }}
                className={`rounded-lg px-2 py-1 transition ${
                  active
                    ? 'bg-white text-indigo-700 shadow-2xs dark:bg-slate-800 dark:text-indigo-300'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {format === null ? (
        <div
          aria-label="Choose practice mode"
          className="flex-1 space-y-4 overflow-y-auto px-5 py-5"
        >
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Choose how to practice &ldquo;{activeContext.targetNode.label}&rdquo;
            </h3>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              Pick a mode below to begin—no AI tokens are used until you choose.
            </p>
          </div>

          <div className="flex items-start gap-2.5 rounded-xl border border-indigo-200/90 bg-indigo-50/80 p-3 text-xs text-indigo-950 dark:border-indigo-500/35 dark:bg-indigo-950/40 dark:text-indigo-100">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
            <div className="space-y-1 leading-relaxed">
              <div className="font-semibold">
                Only Socratic Challenge unlocks Mastery (80%+)
              </div>
              <p className="text-[11.5px] opacity-90">
                Multiple Choice and Free-Form Drill build fluency up to 79% and surface
                misconceptions. To cross the 80% Mastery Gate, explain the causal{' '}
                <em>why</em> and <em>how</em> in a Socratic session.
              </p>
              {activeContext.sessionMode === 'REVIEW' && (
                <p className="text-[11px] font-medium text-indigo-800 dark:text-indigo-200">
                  Review tip: Socratic gives full FSRS stability growth; a passed Free-Form
                  Drill can also rescue faded mastered concepts.
                </p>
              )}
            </div>
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => setFormat('socratic')}
              className="group flex w-full items-start gap-3 rounded-2xl border-2 border-indigo-300/90 bg-indigo-50/55 p-3.5 text-left shadow-2xs transition hover:border-indigo-500 hover:bg-indigo-50 dark:border-indigo-500/45 dark:bg-indigo-950/30 dark:hover:border-indigo-400 dark:hover:bg-indigo-950/55"
            >
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-2xs dark:bg-indigo-500">
                <MessageSquareText className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Socratic Challenge
                  </span>
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
                    <Sparkles className="h-2.5 w-2.5" />
                    Unlocks Mastery (80%+)
                  </span>
                  {(activeContext.sessionMode === 'REVIEW' ||
                    activeContext.targetNode.currentProficiency >= 0.65) && (
                    <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-500/25 dark:text-indigo-200">
                      Recommended
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  Guided causal dialogue. Articulate the underlying mechanism in your own words
                  to crack the Mastery Gate and earn full FSRS retention stability.
                </p>
              </div>
              <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-indigo-500 transition group-hover:translate-x-0.5 dark:text-indigo-400" />
            </button>

            <button
              type="button"
              onClick={() => setFormat('mcq')}
              className="group flex w-full items-start gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 text-left shadow-2xs transition hover:border-sky-400 hover:bg-sky-50/40 dark:border-slate-800 dark:bg-slate-950/50 dark:hover:border-sky-500/50 dark:hover:bg-sky-950/25"
            >
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300">
                <ListChecks className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Multiple Choice (MCQ)
                  </span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    Fluency up to 79%
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  Quick recognition warmup (4–6 targeted items). Spots distractor misconceptions
                  and hands off directly to Socratic when ready.
                </p>
              </div>
              <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-sky-500" />
            </button>

            <button
              type="button"
              onClick={() => setFormat('drill')}
              className="group flex w-full items-start gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 text-left shadow-2xs transition hover:border-teal-400 hover:bg-teal-50/40 dark:border-slate-800 dark:bg-slate-950/50 dark:hover:border-teal-500/50 dark:hover:bg-teal-950/25"
            >
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-100 text-teal-700 dark:bg-teal-500/20 dark:text-teal-300">
                <PenLine className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Free-Form Drill
                  </span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    Active Practice · up to 79%
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  Short-answer, numeric, or algebraic problems graded locally with math
                  equivalence—great for arithmetic, formulas, and procedural fluency.
                </p>
              </div>
              <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-teal-500" />
            </button>
          </div>
        </div>
      ) : format === 'mcq' ? (
        <McqPracticeLoop
          sessionContext={sessionContext}
          providerId={providerId}
          modelId={practiceModelId ?? modelId}
          fallbackModelIds={practiceFallbackModelIds ?? fallbackModelIds}
          apiKey={apiKey}
          onCommitEvaluation={onCommitEvaluation}
          onSwitchToSocratic={() => setFormat('socratic')}
          onOpenSettings={onOpenSettings}
          onClose={onClose}
        />
      ) : format === 'drill' ? (
        <DrillPracticeLoop
          sessionContext={sessionContext}
          providerId={providerId}
          modelId={practiceModelId ?? modelId}
          fallbackModelIds={practiceFallbackModelIds ?? fallbackModelIds}
          apiKey={apiKey}
          onCommitEvaluation={onCommitEvaluation}
          onSwitchToSocratic={() => setFormat('socratic')}
          onOpenSettings={onOpenSettings}
          onClose={onClose}
        />
      ) : (
        <>
          {/* Transcript & Evaluation Body */}
      <div className="flex-1 space-y-3.5 overflow-y-auto px-5 py-4">
        {messages.map((message, index) => {
          const isUser = message.role === 'user';
          return (
            <div
              key={`${message.timestamp}-${index}`}
              className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                  isUser
                    ? 'rounded-br-sm bg-indigo-600 text-white shadow-xs dark:bg-indigo-500'
                    : 'rounded-bl-sm border border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-200'
                }`}
              >
                <div
                  className={`mb-1 text-[10px] font-semibold tracking-wider uppercase ${
                    isUser
                      ? 'text-indigo-100/90'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {isUser ? 'You' : `${activeContext.sessionMode} Tutor`}
                </div>
                <RichMessageContent
                  content={message.content}
                  variant={isUser ? 'user' : 'assistant'}
                />
              </div>
            </div>
          );
        })}

        {/* Live streaming assistant bubble */}
        {isStreaming && (
          <div className="flex justify-start">
            <div className="max-w-[88%] rounded-2xl rounded-bl-sm border border-indigo-200 bg-indigo-50/60 px-3.5 py-2.5 text-sm leading-relaxed text-slate-700 dark:border-indigo-500/30 dark:bg-indigo-950/30 dark:text-slate-200">
              <div className="mb-1 flex items-center justify-between gap-3 text-[10px] font-semibold tracking-wider text-indigo-600 uppercase dark:text-indigo-300">
                <span className="flex items-center gap-1.5">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span>
                    {isModelReasoning && !streamingText
                      ? `${activeContext.sessionMode} Tutor reasoning...`
                      : `${activeContext.sessionMode} Tutor streaming...`}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={cancelStreaming}
                  aria-label="Stop generating response"
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold normal-case text-rose-600 transition hover:bg-rose-100 dark:text-rose-300 dark:hover:bg-rose-500/20"
                >
                  <Square className="h-2.5 w-2.5 fill-current" />
                  <span>Stop</span>
                </button>
              </div>
              {streamingText ? (
                <RichMessageContent content={streamingText} variant="assistant" />
              ) : (
                <span className="text-slate-500 dark:text-slate-400">
                  {isModelReasoning
                    ? 'Model is reasoning internally before replying...'
                    : 'Thinking...'}
                </span>
              )}
            </div>
          </div>
        )}

        {/* Error banner */}
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-300 bg-rose-50 p-3.5 text-xs text-rose-800 dark:border-rose-500/40 dark:bg-rose-950/40 dark:text-rose-200"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <div className="flex-1 space-y-2">
                <p className="font-medium">{error}</p>
                <div className="flex flex-wrap items-center gap-2">
                  {!isMissingKeyError && (
                    <button
                      type="button"
                      onClick={retryLastTurn}
                      disabled={isStreaming || isEvaluating}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-medium text-white transition hover:bg-rose-700 disabled:opacity-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Retry
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                      isMissingKeyError
                        ? 'bg-rose-600 text-white hover:bg-rose-700'
                        : 'border border-rose-300 bg-white text-rose-700 hover:bg-rose-50 dark:border-rose-700 dark:bg-slate-900 dark:text-rose-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                    {isMissingKeyError ? 'Configure Provider Settings' : 'Switch Model'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Cartographer Evaluation Card */}
        {evaluation && (
          <section
            aria-label="Cartographer session evaluation"
            className="space-y-3.5 rounded-2xl border border-emerald-300 bg-emerald-50/70 p-4 text-xs shadow-xs dark:border-emerald-500/40 dark:bg-emerald-950/30"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-emerald-900 dark:text-emerald-200">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <span>Cartographer Evaluation Applied Live</span>
              </div>
              <span className="rounded-md bg-emerald-100 px-2 py-0.5 font-mono font-semibold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200">
                {QUALITY_LABELS[evaluation.diff.reasoningQuality]}
              </span>
            </div>

            {/* Mastery Gate Ceremony & Confidence Calibration Reveal */}
            <MasteryCeremonyCard
              evaluation={evaluation}
              sessionMode={activeContext.sessionMode}
              selfConfidence={evaluatedConfidence}
              gamificationLevel={gamificationLevel}
            />

            <p className="leading-relaxed text-slate-700 dark:text-slate-200">
              {evaluation.diff.evidenceSummary}
            </p>

            {evaluation.diff.misconceptionsDetected.length > 0 && (
              <div className="rounded-lg bg-amber-50/90 p-2.5 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                <div className="font-semibold">Misconceptions Flagged:</div>
                <ul className="mt-1 list-disc pl-4">
                  {evaluation.diff.misconceptionsDetected.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            {evaluation.diff.resolvedMisconceptions.length > 0 && (
              <div className="rounded-lg bg-emerald-100/80 p-2.5 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-200">
                <div className="font-semibold">Misconceptions Resolved:</div>
                <ul className="mt-1 list-disc pl-4">
                  {evaluation.diff.resolvedMisconceptions.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* On-Demand Inward Remediation (Tailored to Session Misconceptions & Gaps) */}
            {canRemediate && (
              <div className="space-y-2.5 pt-1">
                {!remediation.plan && !remediation.isLoading && (
                  <button
                    type="button"
                    onClick={handleRequestRemediation}
                    className={`flex w-full items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                      evaluation.diff.reasoningQuality <= 2 ||
                      evaluation.diff.misconceptionsDetected.length > 0
                        ? 'border-amber-400 bg-amber-100/90 text-amber-950 shadow-2xs hover:bg-amber-200/80 dark:border-amber-500/50 dark:bg-amber-950/60 dark:text-amber-200 dark:hover:bg-amber-900/60'
                        : 'border-slate-300 bg-white text-slate-700 hover:border-amber-400 hover:bg-amber-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-amber-500/50'
                    }`}
                  >
                    <Layers className="h-3.5 w-3.5" />
                    <span>
                      {evaluation.diff.misconceptionsDetected.length > 0
                        ? 'Remediate Flagged Gaps · Build Foundations'
                        : 'Need Foundations? Suggest Prerequisites'}
                    </span>
                  </button>
                )}

                {(remediation.isLoading || remediation.error || remediation.plan) && (
                  <RemediationPlanPanel
                    plan={remediation.plan}
                    isLoading={remediation.isLoading}
                    error={remediation.error}
                    isMissingKeyError={remediation.isMissingKeyError}
                    existingNodeIds={existingNodeIds}
                    onRetry={handleRequestRemediation}
                    onCancel={remediation.cancel}
                    onOpenSettings={onOpenSettings}
                    onAddSinglePrerequisite={(candidate) =>
                      onAddCandidates(activeContext.targetNode.id, [candidate])
                    }
                    onAddAllPrerequisites={(prerequisites) =>
                      onAddPrerequisiteChain!(activeContext.targetNode.id, prerequisites)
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
              </div>
            )}

            {/* Proposed Adjacent Candidate Nodes */}
            {evaluation.diff.proposedAdjacentNodes.length > 0 && (
              <div className="space-y-2 pt-1">
                <div className="font-semibold text-slate-800 dark:text-slate-100">
                  Proposed Adjacent Frontier Nodes
                </div>
                {evaluation.diff.proposedAdjacentNodes.map((candidate) => {
                  const isAdded =
                    addedCandidateIds.includes(candidate.id) ||
                    existingNodeIds.includes(candidate.id);
                  return (
                    <div
                      key={candidate.id}
                      className="flex items-start justify-between gap-2 rounded-xl border border-slate-200 bg-white p-2.5 dark:border-slate-700 dark:bg-slate-900"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {candidate.label}
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                          {candidate.rationale}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={isAdded || addingCandidateId === candidate.id}
                        onClick={() => void handleAddSingleCandidate(candidate)}
                        className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition ${
                          isAdded
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                            : 'bg-indigo-600 text-white hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-400'
                        }`}
                      >
                        {isAdded ? (
                          <>
                            <CheckCircle2 className="h-3 w-3" />
                            Added
                          </>
                        ) : (
                          <>
                            <Plus className="h-3 w-3" />
                            Add to Map
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  remediation.reset();
                  restartSession();
                }}
                className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Practice Again
              </button>
              <button
                type="button"
                onClick={onClose}
                className="flex-1 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-400"
              >
                Return to Atlas
              </button>
            </div>
          </section>
        )}

        <div ref={scrollEndRef} />
      </div>

      {/* Composer & Session Evaluation Footer */}
      {!evaluation && (
        <div className="space-y-2.5 border-t border-slate-200 bg-slate-50/70 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] dark:border-slate-800 dark:bg-slate-950/60">
          {isFrontierCalibrationReady && (
            <div
              role="status"
              className="flex items-center justify-between gap-2 rounded-xl border border-emerald-300 bg-emerald-50/90 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-950/40 dark:text-emerald-200"
            >
              <span className="font-medium">
                Diagnostic calibration complete ({activeContext.pedagogicalConstraints.maxTurnsBeforeDiagnostic}/
                {activeContext.pedagogicalConstraints.maxTurnsBeforeDiagnostic} turns) — ready to illuminate this node!
              </span>
            </div>
          )}

          {/* Micro-Assessment Confidence Pulse & Quick Socratic Probes */}
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Confidence self-check">
              <span className="text-[10px] font-semibold tracking-wide text-slate-400 uppercase dark:text-slate-500">
                Confidence:
              </span>
              {CONFIDENCE_OPTIONS.map((opt) => {
                const active = confidence === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={isStreaming || isEvaluating}
                    onClick={() => setConfidence((prev) => (prev === opt.id ? null : opt.id))}
                    className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium transition ${
                      active
                        ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-500/20 dark:text-indigo-200'
                        : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {QUICK_MICRO_PROBES.map((probe) => (
                <button
                  key={probe.label}
                  type="button"
                  disabled={isStreaming || isEvaluating || messages.length === 0}
                  onClick={() => void sendMessage(probe.prompt)}
                  className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 transition hover:border-indigo-400 hover:text-indigo-600 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-indigo-400 dark:hover:text-indigo-300"
                >
                  {probe.label}
                </button>
              ))}
            </div>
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
                      : 'Listening — speak your explanation...')}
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

          <div className="flex items-end gap-2">
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={handleKeyDown}
              disabled={isStreaming || isEvaluating}
              rows={2}
              placeholder={
                isSttSupported
                  ? 'Type or tap the mic to explain why/how in your own words...'
                  : 'Explain why or how this works in your own words...'
              }
              aria-label="Your Socratic response"
              className="flex-1 resize-none rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:opacity-60 sm:text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
            {isSttSupported && (
              <button
                type="button"
                onClick={handleToggleMic}
                disabled={isStreaming || isEvaluating}
                aria-pressed={isListening}
                aria-label={isListening ? 'Stop voice dictation' : 'Start voice dictation'}
                title={isListening ? 'Stop listening' : 'Dictate response with voice'}
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border shadow-xs transition disabled:cursor-not-allowed disabled:opacity-40 ${
                  isListening
                    ? 'animate-pulse border-rose-500 bg-rose-600 text-white hover:bg-rose-700'
                    : 'border-slate-300 bg-white text-slate-700 hover:border-indigo-400 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-indigo-400 dark:hover:text-indigo-300'
                }`}
              >
                {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleSubmit()}
              disabled={!draft.trim() || isStreaming || isEvaluating}
              aria-label="Send response"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-indigo-500 dark:hover:bg-indigo-400"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {userTurnCount === 0
                ? 'Submit at least 1 response before evaluating.'
                : `${userTurnCount} learner turn${userTurnCount === 1 ? '' : 's'} recorded`}
            </span>

            <button
              type="button"
              onClick={() => {
                const submittedConfidence = confidence ?? lastConfidenceRef.current ?? undefined;
                setEvaluatedConfidence(submittedConfidence);
                void completeAndEvaluate(submittedConfidence);
              }}
              disabled={userTurnCount === 0 || isStreaming || isEvaluating}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-emerald-500 dark:hover:bg-emerald-400"
            >
              {isEvaluating ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Evaluating...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Complete &amp; Evaluate Session</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}
        </>
      )}
    </aside>
  );
}
