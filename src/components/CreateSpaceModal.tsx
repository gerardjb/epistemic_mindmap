import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Compass,
  FolderPlus,
  Loader2,
  Settings2,
  Sparkles,
  X,
} from 'lucide-react';
import {
  CARTRIDGE_NODE_COUNT_BY_PRESET,
  RIGOR_LEVELS,
  defaultRigorForAudience,
  type AudienceLevel,
  type CartridgeSizePreset,
  type ProviderId,
  type RigorLevel,
} from '../schema';
import { RIGOR_TIER_META } from '../services/useAtlasState';

const AUDIENCE_OPTIONS: Array<{ value: AudienceLevel; label: string; hint: string }> = [
  {
    value: 'child_elementary',
    label: 'Elementary',
    hint: 'Warm, concrete, everyday concepts',
  },
  {
    value: 'youth_middle_high',
    label: 'Kids / Youth',
    hint: 'Relatable school & real-world framing',
  },
  {
    value: 'adult_general',
    label: 'Adult General',
    hint: 'Clear intuition without heavy jargon',
  },
  {
    value: 'adult_expert',
    label: 'Adult Expert',
    hint: 'Rigorous formal structure & mechanisms',
  },
];

const SIZE_OPTIONS: Array<{ preset: CartridgeSizePreset; label: string; hint: string }> = [
  {
    preset: 'focused',
    label: 'Focused',
    hint: `${CARTRIDGE_NODE_COUNT_BY_PRESET.focused} nodes`,
  },
  {
    preset: 'standard',
    label: 'Standard',
    hint: `${CARTRIDGE_NODE_COUNT_BY_PRESET.standard} nodes`,
  },
  {
    preset: 'deep',
    label: 'Deep',
    hint: `${CARTRIDGE_NODE_COUNT_BY_PRESET.deep} nodes`,
  },
];

export type CreateSpaceModalProps = {
  isOpen: boolean;
  initialTopic?: string;
  initialFocusContext?: string;
  initialAudienceLevel?: AudienceLevel;
  defaultUpdateProfileAudience?: boolean;
  defaultAudienceLevel: AudienceLevel;
  activeProvider: ProviderId;
  activeProviderLabel: string;
  activeModelId: string;
  hasActiveApiKey: boolean;
  isGenerating: boolean;
  onCreateSpace: (input: {
    topic: string;
    focusContext?: string;
    audienceLevel: AudienceLevel;
    rigorLevel?: RigorLevel;
    alsoUpdateProfileAudience: boolean;
    nodeCount: number;
    signal: AbortSignal;
  }) => Promise<unknown>;
  onOpenSettings: () => void;
  onClose: () => void;
};

export function CreateSpaceModal({
  isOpen,
  initialTopic = '',
  initialFocusContext = '',
  initialAudienceLevel,
  defaultUpdateProfileAudience = false,
  defaultAudienceLevel,
  activeProvider,
  activeProviderLabel,
  activeModelId,
  hasActiveApiKey,
  isGenerating,
  onCreateSpace,
  onOpenSettings,
  onClose,
}: CreateSpaceModalProps) {
  const [topic, setTopic] = useState(initialTopic);
  const [focusContext, setFocusContext] = useState(initialFocusContext);
  const [audienceLevel, setAudienceLevel] = useState<AudienceLevel>(
    initialAudienceLevel ?? defaultAudienceLevel,
  );
  const [rigorLevel, setRigorLevel] = useState<RigorLevel>(
    defaultRigorForAudience(initialAudienceLevel ?? defaultAudienceLevel),
  );
  const [rigorManuallySet, setRigorManuallySet] = useState(false);
  const [alsoUpdateProfileAudience, setAlsoUpdateProfileAudience] = useState<boolean>(
    defaultUpdateProfileAudience,
  );
  const [sizePreset, setSizePreset] = useState<CartridgeSizePreset>('standard');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [needsApiKey, setNeedsApiKey] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const topicInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const resolvedAudience = initialAudienceLevel ?? defaultAudienceLevel;
    setTopic(initialTopic);
    setFocusContext(initialFocusContext);
    setAudienceLevel(resolvedAudience);
    setRigorLevel(defaultRigorForAudience(resolvedAudience));
    setRigorManuallySet(false);
    setAlsoUpdateProfileAudience(
      defaultUpdateProfileAudience && resolvedAudience !== defaultAudienceLevel,
    );
    setSizePreset('standard');
    setErrorMessage(null);
    setNeedsApiKey(false);

    const timer = window.setTimeout(() => {
      topicInputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [
    isOpen,
    initialTopic,
    initialFocusContext,
    initialAudienceLevel,
    defaultUpdateProfileAudience,
    defaultAudienceLevel,
  ]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isGenerating) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isGenerating, onClose]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  if (!isOpen) return null;

  const nodeCount = CARTRIDGE_NODE_COUNT_BY_PRESET[sizePreset];

  const handleCancelGeneration = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedTopic = topic.trim();
    if (trimmedTopic.length < 2 || isGenerating) return;

    setErrorMessage(null);
    setNeedsApiKey(false);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      await onCreateSpace({
        topic: trimmedTopic,
        focusContext: focusContext.trim() || undefined,
        audienceLevel,
        rigorLevel,
        alsoUpdateProfileAudience:
          alsoUpdateProfileAudience && audienceLevel !== defaultAudienceLevel,
        nodeCount,
        signal: controller.signal,
      });
      abortControllerRef.current = null;
      onClose();
    } catch (error) {
      abortControllerRef.current = null;
      if (
        controller.signal.aborted ||
        (error instanceof Error && error.name === 'AbortError')
      ) {
        setErrorMessage('Generation cancelled. You can adjust your prompt and try again.');
        return;
      }
      const missingKey = error instanceof Error && error.name === 'MissingApiKeyError';
      setNeedsApiKey(missingKey);
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Failed to generate knowledge space. Please try again.',
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-space-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget && !isGenerating) {
          onClose();
        }
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-xs dark:bg-indigo-500">
              <FolderPlus className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="create-space-modal-title"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                New Knowledge Space
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Spin up a dedicated, naive learning cartridge on any subject
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isGenerating}
            aria-label="Close new knowledge space dialog"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 disabled:opacity-40 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Form Body */}
        <form
          onSubmit={(event) => void handleSubmit(event)}
          className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-4"
        >
          {/* Provider Badge */}
          <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex min-w-0 items-center gap-2">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
              <span className="truncate text-slate-600 dark:text-slate-300">
                Curator:{' '}
                <strong className="font-semibold text-slate-900 dark:text-slate-100">
                  {activeProviderLabel}
                </strong>
                {activeProvider !== 'mock' && (
                  <span className="ml-1 text-[11px] text-slate-500 dark:text-slate-400">
                    ({activeModelId})
                  </span>
                )}
              </span>
            </div>
            <button
              type="button"
              disabled={isGenerating}
              onClick={onOpenSettings}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Settings2 className="h-3 w-3" />
              <span>Settings</span>
            </button>
          </div>

          {!hasActiveApiKey && activeProvider !== 'mock' && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-300/80 bg-amber-50 px-3 py-2.5 text-xs text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <div className="min-w-0 flex-1">
                <p className="font-medium">No API key saved for {activeProviderLabel}.</p>
                <p className="mt-0.5 text-[11px] opacity-90">
                  Add your key in Provider Settings, or switch to offline Mock mode to test layout
                  and export immediately.
                </p>
              </div>
            </div>
          )}

          {/* Subject / Topic */}
          <div>
            <label
              htmlFor="create-space-topic"
              className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
            >
              Subject or Domain
            </label>
            <input
              ref={topicInputRef}
              id="create-space-topic"
              type="text"
              required
              minLength={2}
              maxLength={160}
              disabled={isGenerating}
              value={topic}
              onChange={(event) => setTopic(event.target.value)}
              placeholder="e.g., Tunisia: History & Culture, Organic Chemistry, Jazz Harmony"
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:opacity-60 sm:text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
          </div>

          {/* Optional Focus */}
          <div>
            <label
              htmlFor="create-space-focus"
              className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
            >
              Focus or Learning Goals{' '}
              <span className="font-normal text-slate-400 dark:text-slate-500">(optional)</span>
            </label>
            <textarea
              id="create-space-focus"
              rows={2}
              maxLength={400}
              disabled={isGenerating}
              value={focusContext}
              onChange={(event) => setFocusContext(event.target.value)}
              placeholder="e.g., Emphasize Carthage, regional cuisine, and modern society rather than dates..."
              className="mt-1.5 w-full resize-none rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:opacity-60 sm:text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
          </div>

          {/* Atlas Size Preset */}
          <div>
            <span className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
              Atlas Size
            </span>
            <div className="mt-1.5 grid grid-cols-3 gap-2">
              {SIZE_OPTIONS.map((option) => {
                const selected = sizePreset === option.preset;
                return (
                  <button
                    key={option.preset}
                    type="button"
                    disabled={isGenerating}
                    onClick={() => setSizePreset(option.preset)}
                    className={`rounded-xl border px-3 py-2 text-left transition ${
                      selected
                        ? 'border-indigo-500 bg-indigo-50/90 text-indigo-900 ring-1 ring-indigo-500/30 dark:border-indigo-400 dark:bg-indigo-950/60 dark:text-indigo-100'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:bg-slate-800/80'
                    }`}
                  >
                    <div className="text-xs font-semibold">{option.label}</div>
                    <div className="text-[11px] opacity-75">{option.hint}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Audience Register */}
          <div>
            <label
              htmlFor="create-space-audience"
              className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
            >
              Audience Register
            </label>
            <select
              id="create-space-audience"
              disabled={isGenerating}
              value={audienceLevel}
              onChange={(event) => {
                const nextAudience = event.target.value as AudienceLevel;
                setAudienceLevel(nextAudience);
                if (!rigorManuallySet) {
                  setRigorLevel(defaultRigorForAudience(nextAudience));
                }
              }}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:opacity-60 sm:text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              {AUDIENCE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label} — {option.hint}
                </option>
              ))}
            </select>
            <div className="mt-2.5">
              <label
                htmlFor="create-space-rigor"
                className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                Starting Space Rigor{' '}
                <span className="font-normal text-slate-400 dark:text-slate-500">
                  (independent of voice/tone)
                </span>
              </label>
              <select
                id="create-space-rigor"
                disabled={isGenerating}
                value={rigorLevel}
                onChange={(event) => {
                  setRigorManuallySet(true);
                  setRigorLevel(event.target.value as RigorLevel);
                }}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:opacity-60 sm:text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {RIGOR_LEVELS.map((level) => {
                  const meta = RIGOR_TIER_META[level];
                  return (
                    <option key={level} value={level}>
                      {meta.shortLabel} · {meta.label} — {meta.description}
                    </option>
                  );
                })}
              </select>
            </div>
            {audienceLevel !== defaultAudienceLevel && (
              <label className="mt-2 flex cursor-pointer items-start gap-2 rounded-xl border border-indigo-200/80 bg-indigo-50/70 px-3 py-2 text-[11px] text-indigo-950 dark:border-indigo-500/35 dark:bg-indigo-950/35 dark:text-indigo-200">
                <input
                  type="checkbox"
                  disabled={isGenerating}
                  checked={alsoUpdateProfileAudience}
                  onChange={(event) => setAlsoUpdateProfileAudience(event.target.checked)}
                  className="mt-0.5 h-3.5 w-3.5 rounded border-indigo-400 text-indigo-600 focus:ring-indigo-500"
                />
                <span>
                  Also switch active profile register to{' '}
                  <strong>
                    {AUDIENCE_OPTIONS.find((o) => o.value === audienceLevel)?.label ?? audienceLevel}
                  </strong>{' '}
                  so live tutors and primers speak at this level.
                </span>
              </label>
            )}
          </div>

          {/* Naive Space Invariant Note */}
          <div className="flex items-start gap-2 rounded-xl border border-slate-200/80 bg-slate-50 px-3 py-2 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-400">
            <Compass className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-500" />
            <span>
              Starts as a <strong>100% naive learning space</strong> (0% visited). Embeddings
              compute locally in the background and the space can be exported as a portable{' '}
              <code>.json</code> cartridge at any time.
            </span>
          </div>

          {/* Error Banner */}
          {errorMessage && (
            <div
              role="alert"
              className="flex flex-col gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800 dark:border-rose-500/30 dark:bg-rose-950/50 dark:text-rose-200"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{errorMessage}</span>
              </div>
              {needsApiKey && (
                <div className="pl-6">
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-700"
                  >
                    <Settings2 className="h-3 w-3" />
                    <span>Open Provider Settings</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Actions */}
          <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
            {isGenerating ? (
              <button
                type="button"
                onClick={handleCancelGeneration}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Cancel
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Close
              </button>
            )}
            <button
              type="submit"
              disabled={topic.trim().length < 2 || isGenerating}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-indigo-500 dark:hover:bg-indigo-400"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Building {nodeCount}-node space...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Generate Space</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
