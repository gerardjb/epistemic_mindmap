import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  Cpu,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { LiveProviderId, ModelRoutingMode, ProviderId, ProviderSettings } from '../schema';
import {
  PROVIDER_LIST,
  type DiscoveredModel,
  type TierModelMap,
} from '../services/useProviderSettings';
import type { TelemetryBucketSummary } from '../services/useUsageTelemetry';
import { UsageTelemetryPanel } from './UsageTelemetryPanel';

export type ProviderSettingsModalProps = {
  isOpen: boolean;
  settings: ProviderSettings;
  configuredKeys: Record<LiveProviderId, boolean>;
  socraticStrict: boolean;
  crossSpaceAnchorsEnabled?: boolean;
  routingMode?: ModelRoutingMode;
  resolvedTiers?: TierModelMap;
  discoveredModels: DiscoveredModel[];
  isLoadingModels: boolean;
  modelDiscoveryError: string | null;
  telemetryRoutingSummary?: Record<ModelRoutingMode, TelemetryBucketSummary>;
  telemetryModelBreakdown?: TelemetryBucketSummary[];
  telemetryTotalCalls?: number;
  onClearTelemetry?: () => void;
  getApiKey: (provider: ProviderId) => string | null;
  onSelectProvider: (provider: ProviderId) => void;
  onChangeRoutingMode?: (mode: ModelRoutingMode) => void;
  onChangeModel: (provider: ProviderId, modelId: string) => void;
  onSaveApiKey: (provider: LiveProviderId, key: string) => void;
  onRemoveApiKey: (provider: LiveProviderId) => void;
  onRefreshModels: (provider: ProviderId, overrideApiKey?: string | null) => Promise<unknown>;
  onToggleSocraticStrict: (strict: boolean) => void;
  onToggleCrossSpaceAnchors?: (enabled: boolean) => void;
  onGetDiagnosticInfo?: () => string;
  onClose: () => void;
};

export function ProviderSettingsModal({
  isOpen,
  settings,
  configuredKeys,
  socraticStrict,
  crossSpaceAnchorsEnabled = true,
  routingMode = 'auto',
  resolvedTiers,
  discoveredModels,
  isLoadingModels,
  modelDiscoveryError,
  telemetryRoutingSummary,
  telemetryModelBreakdown = [],
  telemetryTotalCalls = 0,
  onClearTelemetry,
  getApiKey,
  onSelectProvider,
  onChangeRoutingMode,
  onChangeModel,
  onSaveApiKey,
  onRemoveApiKey,
  onRefreshModels,
  onToggleSocraticStrict,
  onToggleCrossSpaceAnchors,
  onGetDiagnosticInfo,
  onClose,
}: ProviderSettingsModalProps) {
  const [copiedDiag, setCopiedDiag] = useState(false);
  const [activeTab, setActiveTab] = useState<'provider' | 'telemetry'>('provider');
  const activeProvider = settings.activeProvider;
  const activeEntry =
    PROVIDER_LIST.find((entry) => entry.id === activeProvider) ?? PROVIDER_LIST[0]!;

  const [modelDraft, setModelDraft] = useState(settings.models[activeProvider]);
  const [modelFilter, setModelFilter] = useState('');
  const [keyDraft, setKeyDraft] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setModelDraft(settings.models[activeProvider]);
    setModelFilter('');
    setKeyDraft(activeProvider === 'mock' ? '' : (getApiKey(activeProvider) ?? ''));
    setShowKey(false);
    setSavedBanner(null);
  }, [activeProvider, getApiKey, isOpen, settings.models]);

  const filteredDiscoveredModels = useMemo(() => {
    const q = modelFilter.trim().toLowerCase();
    const list = q
      ? discoveredModels.filter(
          (m) => m.id.toLowerCase().includes(q) || m.label.toLowerCase().includes(q),
        )
      : discoveredModels;
    return list.slice(0, 40);
  }, [discoveredModels, modelFilter]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isLiveProvider = activeProvider !== 'mock';

  const handleSaveProviderConfig = () => {
    const trimmedModel = modelDraft.trim();
    if (trimmedModel) {
      onChangeModel(activeProvider, trimmedModel);
    }
    if (isLiveProvider) {
      onSaveApiKey(activeProvider, keyDraft);
    }
    setSavedBanner(`Saved ${activeEntry.label} settings to localStorage.`);
  };

  const handleClearKey = () => {
    if (!isLiveProvider) return;
    onRemoveApiKey(activeProvider);
    setKeyDraft('');
    setSavedBanner(`Removed ${activeEntry.label} API key from localStorage.`);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="provider-settings-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600/10 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300">
              <Cpu className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="provider-settings-title"
                className="text-base font-semibold text-slate-900 dark:text-slate-100"
              >
                AI Provider &amp; Socratic Settings (BYOK)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Zero-backend direct browser inference. Keys stay exclusively in localStorage.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            aria-label="Close provider settings"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Settings Tabs */}
        {telemetryRoutingSummary && onClearTelemetry && (
          <div
            role="tablist"
            aria-label="Provider settings sections"
            className="flex items-center gap-1 border-b border-slate-200 bg-slate-50/70 px-6 py-2 dark:border-slate-800 dark:bg-slate-950/40"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'provider'}
              onClick={() => setActiveTab('provider')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeTab === 'provider'
                  ? 'bg-white text-indigo-700 shadow-2xs ring-1 ring-slate-200 dark:bg-slate-900 dark:text-indigo-300 dark:ring-slate-700'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              <Cpu className="h-3.5 w-3.5" />
              <span>Provider &amp; Routing</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'telemetry'}
              onClick={() => setActiveTab('telemetry')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeTab === 'telemetry'
                  ? 'bg-white text-indigo-700 shadow-2xs ring-1 ring-slate-200 dark:bg-slate-900 dark:text-indigo-300 dark:ring-slate-700'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              <span>Usage &amp; Benchmark</span>
              {telemetryTotalCalls > 0 && (
                <span className="rounded-full bg-indigo-100 px-1.5 py-0.2 font-mono text-[10px] text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300">
                  {telemetryTotalCalls}
                </span>
              )}
            </button>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {activeTab === 'telemetry' && telemetryRoutingSummary && onClearTelemetry ? (
            <UsageTelemetryPanel
              activeProvider={activeProvider}
              activeProviderLabel={activeEntry.shortLabel}
              hasApiKey={activeProvider === 'mock' ? true : configuredKeys[activeProvider]}
              apiKey={activeProvider === 'mock' ? null : getApiKey(activeProvider)}
              manualModelId={settings.models[activeProvider]}
              resolvedTiers={resolvedTiers}
              discoveredModels={discoveredModels}
              routingSummary={telemetryRoutingSummary}
              modelBreakdown={telemetryModelBreakdown}
              totalProviderCalls={telemetryTotalCalls}
              onClearTelemetry={onClearTelemetry}
            />
          ) : (
          <>
          {/* Provider selector grid */}
          <div>
            <div className="text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
              Select Provider
            </div>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {PROVIDER_LIST.map((entry) => {
                const isSelected = entry.id === activeProvider;
                const hasKey = entry.id === 'mock' ? true : configuredKeys[entry.id];
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => onSelectProvider(entry.id)}
                    className={`flex flex-col rounded-xl border p-3 text-left transition ${
                      isSelected
                        ? 'border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-500/40 dark:border-indigo-400 dark:bg-indigo-500/15'
                        : 'border-slate-200 bg-slate-50/60 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/40 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {entry.label}
                      </span>
                      {entry.id === 'mock' ? (
                        <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
                          Free · Offline
                        </span>
                      ) : hasKey ? (
                        <span className="inline-flex items-center gap-0.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
                          <Check className="h-2.5 w-2.5" />
                          Key Saved
                        </span>
                      ) : (
                        <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                          BYOK
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs leading-snug text-slate-600 dark:text-slate-400">
                      {entry.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Active provider config */}
          <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {activeEntry.label} Configuration
              </h3>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {activeEntry.docsHint}
              </span>
            </div>

            {isLiveProvider && onChangeRoutingMode && (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Model Routing
                  </span>
                  <div
                    role="group"
                    aria-label="Model routing mode"
                    className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900"
                  >
                    <button
                      type="button"
                      onClick={() => onChangeRoutingMode('auto')}
                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                        routingMode === 'auto'
                          ? 'bg-indigo-600 text-white shadow-2xs dark:bg-indigo-500'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                      }`}
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>Auto (Recommended)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeRoutingMode('manual')}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                        routingMode === 'manual'
                          ? 'bg-indigo-600 text-white shadow-2xs dark:bg-indigo-500'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                      }`}
                    >
                      Manual Override
                    </button>
                  </div>
                </div>

                {routingMode === 'auto' && resolvedTiers && (
                  <div className="space-y-2 rounded-xl border border-indigo-200/80 bg-white p-3 text-xs dark:border-indigo-500/30 dark:bg-slate-900">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                        {activeProvider === 'google'
                          ? 'Task-Tiered Gemini Routing (with automatic 429/404 step-down)'
                          : activeProvider === 'openrouter'
                            ? 'OpenRouter Free Auto-Router'
                            : 'Automatic Task-Tiered Routing'}
                      </span>
                      <button
                        type="button"
                        disabled={
                          isLoadingModels ||
                          (activeProvider !== 'openrouter' && !keyDraft.trim())
                        }
                        onClick={() => void onRefreshModels(activeProvider, keyDraft)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-600 transition hover:border-indigo-400 hover:text-indigo-600 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
                      >
                        {isLoadingModels ? (
                          <Loader2 className="h-2.5 w-2.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-2.5 w-2.5" />
                        )}
                        <span>Sync Catalog</span>
                      </button>
                    </div>

                    {activeProvider === 'openrouter' ? (
                      <div className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] dark:bg-slate-950/60">
                        <span className="text-slate-600 dark:text-slate-400">
                          All Tutoring, Primers &amp; Evaluation
                        </span>
                        <code className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {resolvedTiers.balanced}
                        </code>
                      </div>
                    ) : (
                      <div className="space-y-1 text-[11px]">
                        <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 dark:bg-slate-950/60">
                          <span className="text-slate-600 dark:text-slate-400">
                            Chat, Primers &amp; Bridges
                          </span>
                          <code className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {resolvedTiers.balanced}
                            {activeProvider === 'openai' || activeProvider === 'anthropic'
                              ? ' (low)'
                              : ''}
                          </code>
                        </div>
                        <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 dark:bg-slate-950/60">
                          <span className="text-slate-600 dark:text-slate-400">
                            Rubric Grading, Remediation &amp; New Spaces
                          </span>
                          <code className="font-mono font-semibold text-indigo-700 dark:text-indigo-300">
                            {resolvedTiers.deep}
                            {activeProvider === 'openai' || activeProvider === 'anthropic'
                              ? ' (medium)'
                              : ''}
                          </code>
                        </div>
                        <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 dark:bg-slate-950/60">
                          <span className="text-slate-600 dark:text-slate-400">
                            Quick Intent Gates &amp; Safety Fallback
                          </span>
                          <code className="font-mono font-semibold text-emerald-700 dark:text-emerald-300">
                            {resolvedTiers.lite}
                            {activeProvider === 'openai' || activeProvider === 'anthropic'
                              ? ' (low)'
                              : ''}
                          </code>
                        </div>
                      </div>
                    )}

                    {modelDiscoveryError && (
                      <p className="text-[11px] text-rose-600 dark:text-rose-400">
                        {modelDiscoveryError}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {(!isLiveProvider || routingMode === 'manual') && (
            <div>
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="provider-model-input"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Pinned Model ID
                </label>
                {isLiveProvider && (
                  <button
                    type="button"
                    disabled={
                      isLoadingModels ||
                      (activeProvider !== 'openrouter' && !keyDraft.trim())
                    }
                    onClick={() => void onRefreshModels(activeProvider, keyDraft)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 transition hover:border-indigo-400 hover:text-indigo-600 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-indigo-400 dark:hover:text-indigo-300"
                    title={
                      activeProvider === 'openrouter'
                        ? 'Fetch latest public OpenRouter model catalog'
                        : 'Fetch live models available for your API key'
                    }
                  >
                    {isLoadingModels ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3 w-3" />
                    )}
                    <span>Refresh Live Models</span>
                  </button>
                )}
              </div>
              <input
                id="provider-model-input"
                type="text"
                value={modelDraft}
                disabled={!isLiveProvider}
                onChange={(event) => setModelDraft(event.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
              {isLiveProvider && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {activeEntry.suggestedModels.map((suggested) => (
                    <button
                      key={suggested}
                      type="button"
                      onClick={() => setModelDraft(suggested)}
                      className="rounded-md border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px] text-slate-600 transition hover:border-indigo-400 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-indigo-400 dark:hover:text-indigo-300"
                    >
                      {suggested}
                    </button>
                  ))}
                </div>
              )}

              {modelDiscoveryError && (
                <p className="mt-1.5 text-[11px] text-rose-600 dark:text-rose-400">
                  {modelDiscoveryError}
                </p>
              )}

              {isLiveProvider && discoveredModels.length > 0 && (
                <div className="mt-2.5 space-y-1.5 rounded-lg border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                      Live Models ({discoveredModels.length})
                    </span>
                    <input
                      type="text"
                      value={modelFilter}
                      onChange={(event) => setModelFilter(event.target.value)}
                      placeholder="Filter models..."
                      aria-label="Filter live models"
                      className="w-40 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-800 focus:border-indigo-400 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                    />
                  </div>
                  <div className="flex max-h-28 flex-wrap gap-1 overflow-y-auto pt-0.5">
                    {filteredDiscoveredModels.map((model) => (
                      <button
                        key={model.id}
                        type="button"
                        onClick={() => setModelDraft(model.id)}
                        className={`rounded border px-2 py-0.5 font-mono text-[10px] transition ${
                          modelDraft === model.id
                            ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-500/20 dark:text-indigo-200'
                            : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                        }`}
                        title={model.label}
                      >
                        {model.id}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            )}

            {isLiveProvider && (
              <div>
                <label
                  htmlFor="provider-api-key-input"
                  className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  <KeyRound className="h-3.5 w-3.5 text-indigo-500" />
                  <span>{activeEntry.shortLabel} API Key (BYOK)</span>
                </label>
                <div className="mt-1 flex items-center gap-2">
                  <div className="relative flex-1">
                    <input
                      id="provider-api-key-input"
                      type={showKey ? 'text' : 'password'}
                      value={keyDraft}
                      onChange={(event) => setKeyDraft(event.target.value)}
                      placeholder={activeEntry.keyPlaceholder}
                      autoComplete="off"
                      className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-9 pl-3 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((prev) => !prev)}
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      aria-label={showKey ? 'Hide API key' : 'Show API key'}
                    >
                      {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>

                  {configuredKeys[activeProvider] && (
                    <button
                      type="button"
                      onClick={handleClearKey}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-2 text-xs font-medium text-rose-700 transition hover:bg-rose-100 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-950/70"
                      title="Remove saved API key"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Clear
                    </button>
                  )}
                </div>

                <p className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                  <Lock className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    Stored only in browser <code className="font-mono">localStorage</code>. Never
                    written to IndexedDB or exported `.json` cartridges.
                  </span>
                </p>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              {savedBanner ? (
                <span className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                  {savedBanner}
                </span>
              ) : (
                <span />
              )}
              {isLiveProvider && (
                <button
                  type="button"
                  onClick={handleSaveProviderConfig}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-400"
                >
                  <Check className="h-3.5 w-3.5" />
                  Save Provider Config
                </button>
              )}
            </div>
          </div>

          {/* Socratic Strict Guardrail toggle */}
          <div className="flex items-start justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950/40">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <div>
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Strict Socratic Mode
                </div>
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                  Forbids sub-agents from giving terminal answers during active challenges and
                  requires causal reasoning (&ldquo;why&rdquo; / &ldquo;how&rdquo;) to unlock
                  mastery (&ge;80%).
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={socraticStrict}
              onClick={() => onToggleSocraticStrict(!socraticStrict)}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
                socraticStrict ? 'bg-emerald-600 dark:bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'
              }`}
              aria-label="Toggle Strict Socratic Mode"
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition ${
                  socraticStrict ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* Cross-Space Anchor Borrowing toggle */}
          {onToggleCrossSpaceAnchors && (
            <div className="flex items-start justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950/40">
              <div className="flex items-start gap-2.5">
                <Link2 className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                <div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Cross-Space Anchor Borrowing
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                    Lets Socratic tutors and primers borrow mastered concepts from explicitly
                    linked prerequisite or foundations spaces—never from unrelated domains.
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={crossSpaceAnchorsEnabled}
                onClick={() => onToggleCrossSpaceAnchors(!crossSpaceAnchorsEnabled)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
                  crossSpaceAnchorsEnabled
                    ? 'bg-indigo-600 dark:bg-indigo-500'
                    : 'bg-slate-300 dark:bg-slate-700'
                }`}
                aria-label="Toggle Cross-Space Anchor Borrowing"
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition ${
                    crossSpaceAnchorsEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          )}
          </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/70 px-6 py-3.5 dark:border-slate-800 dark:bg-slate-950/50">
          {onGetDiagnosticInfo ? (
            <button
              type="button"
              onClick={() => {
                const payload = onGetDiagnosticInfo();
                void navigator.clipboard?.writeText(payload).then(() => {
                  setCopiedDiag(true);
                  window.setTimeout(() => setCopiedDiag(false), 2000);
                });
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              title="Copies non-secret app version, provider, and browser metadata (never API keys or chat text)"
            >
              {copiedDiag ? (
                <>
                  <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                  <span>Diagnostics Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  <span>Copy Diagnostic Info</span>
                </>
              )}
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
