import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  Gauge,
  Loader2,
  Play,
  Square,
  Trash2,
  Zap,
} from 'lucide-react';
import type { BenchmarkComparison, ModelRoutingMode, ProviderId } from '../schema';
import {
  pickDefaultBaselineModel,
  runRoutingBenchmark,
  type BenchmarkProgress,
} from '../services/benchmark';
import type { DiscoveredModel, TierModelMap } from '../services/useProviderSettings';
import type { TelemetryBucketSummary } from '../services/useUsageTelemetry';

export type UsageTelemetryPanelProps = {
  activeProvider: ProviderId;
  activeProviderLabel: string;
  hasApiKey: boolean;
  apiKey: string | null;
  manualModelId: string;
  resolvedTiers?: TierModelMap;
  discoveredModels: DiscoveredModel[];
  routingSummary: Record<ModelRoutingMode, TelemetryBucketSummary>;
  modelBreakdown: TelemetryBucketSummary[];
  totalProviderCalls: number;
  onClearTelemetry: () => void;
};

function formatTokens(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return value.toLocaleString();
}

function formatMs(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  if (value >= 1000) return `${(value / 1000).toFixed(2)}s`;
  return `${Math.round(value)}ms`;
}

function formatPercentDelta(autoVal: number, baselineVal: number): {
  label: string;
  tone: 'good' | 'warn' | 'neutral';
} {
  if (baselineVal <= 0 && autoVal <= 0) {
    return { label: '0%', tone: 'neutral' };
  }
  if (baselineVal <= 0) {
    return { label: 'N/A', tone: 'neutral' };
  }
  const pct = Math.round(((autoVal - baselineVal) / baselineVal) * 100);
  if (pct === 0) return { label: '0%', tone: 'neutral' };
  if (pct < 0) return { label: `${pct}%`, tone: 'good' };
  return { label: `+${pct}%`, tone: 'warn' };
}

export function UsageTelemetryPanel({
  activeProvider,
  activeProviderLabel,
  hasApiKey,
  apiKey,
  manualModelId,
  resolvedTiers,
  discoveredModels,
  routingSummary,
  modelBreakdown,
  totalProviderCalls,
  onClearTelemetry,
}: UsageTelemetryPanelProps) {
  const discoveredIds = useMemo(() => discoveredModels.map((m) => m.id), [discoveredModels]);
  const defaultBaseline = useMemo(
    () => pickDefaultBaselineModel(activeProvider, discoveredIds, manualModelId),
    [activeProvider, discoveredIds, manualModelId],
  );

  const [baselineModelDraft, setBaselineModelDraft] = useState<string>(defaultBaseline);
  const [isRunning, setIsRunning] = useState(false);
  const [progress, setProgress] = useState<BenchmarkProgress | null>(null);
  const [benchmarkResult, setBenchmarkResult] = useState<BenchmarkComparison | null>(null);
  const [benchmarkError, setBenchmarkError] = useState<string | null>(null);
  const [copiedBenchmark, setCopiedBenchmark] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setBaselineModelDraft(defaultBaseline);
    setBenchmarkError(null);
  }, [defaultBaseline]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const quickBaselineOptions = useMemo(() => {
    const candidates: string[] = [];
    if (activeProvider === 'google') {
      for (const id of discoveredIds) {
        if (/^gemini-3\.(?:8|5|1)-flash(?!-lite|-image|-tts|-audio)/i.test(id)) {
          candidates.push(id);
        }
      }
      if (candidates.length === 0) {
        candidates.push('gemini-3.8-flash', 'gemini-2.5-flash');
      }
    } else if (manualModelId) {
      candidates.push(manualModelId);
    }
    return Array.from(new Set(candidates)).slice(0, 4);
  }, [activeProvider, discoveredIds, manualModelId]);

  const handleRunBenchmark = async () => {
    const trimmedBaseline = baselineModelDraft.trim() || defaultBaseline;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsRunning(true);
    setBenchmarkError(null);
    setProgress({ completed: 0, total: 6, currentStepLabel: 'Starting A/B benchmark...' });

    try {
      const result = await runRoutingBenchmark({
        providerId: activeProvider,
        apiKey,
        baselineModelId: trimmedBaseline,
        discoveredModelIds: discoveredIds,
        signal: controller.signal,
        onProgress: setProgress,
      });
      if (!controller.signal.aborted) {
        setBenchmarkResult(result);
      }
    } catch (err) {
      if (!controller.signal.aborted && !(err instanceof DOMException && err.name === 'AbortError')) {
        setBenchmarkError(err instanceof Error ? err.message : 'Benchmark failed.');
      }
    } finally {
      if (!controller.signal.aborted) {
        setIsRunning(false);
      }
    }
  };

  const handleCancelBenchmark = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsRunning(false);
    setProgress(null);
  };

  const handleCopyBenchmark = () => {
    if (!benchmarkResult) return;
    void navigator.clipboard?.writeText(JSON.stringify(benchmarkResult, null, 2)).then(() => {
      setCopiedBenchmark(true);
      window.setTimeout(() => setCopiedBenchmark(false), 2000);
    });
  };

  const canRunBenchmark = activeProvider === 'mock' || hasApiKey;
  const totalDelta = benchmarkResult
    ? formatPercentDelta(
        benchmarkResult.autoArm.totalTokens,
        benchmarkResult.baselineArm.totalTokens,
      )
    : null;
  const latencyDelta = benchmarkResult
    ? formatPercentDelta(
        benchmarkResult.autoArm.totalLatencyMs,
        benchmarkResult.baselineArm.totalLatencyMs,
      )
    : null;
  const thinkingDelta = benchmarkResult
    ? formatPercentDelta(
        benchmarkResult.autoArm.totalReasoningTokens,
        benchmarkResult.baselineArm.totalReasoningTokens,
      )
    : null;

  return (
    <div className="space-y-5">
      {/* 1-Click A/B Routing Benchmark */}
      <div className="space-y-3 rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-4 dark:border-indigo-500/30 dark:bg-indigo-950/20">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-start gap-2">
            <Gauge className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                A/B Routing Benchmark ({activeProviderLabel})
              </h3>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                Runs 3 standardized Epistemic Atlas tasks (Tutor Turn, Rubric Eval, Intent Gate) on{' '}
                <strong>Auto Tiered</strong> vs a single pinned baseline model—never modifies your
                maps.
              </p>
            </div>
          </div>
        </div>

        {resolvedTiers && activeProvider !== 'mock' && (
          <div className="rounded-lg border border-slate-200/80 bg-white/80 px-3 py-2 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-300">
            <span className="font-semibold text-indigo-700 dark:text-indigo-300">Auto Arm:</span>{' '}
            <code className="font-mono">{resolvedTiers.balanced}</code> (chat) ·{' '}
            <code className="font-mono">{resolvedTiers.deep}</code> (eval) ·{' '}
            <code className="font-mono">{resolvedTiers.lite}</code> (gate)
          </div>
        )}

        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label
              htmlFor="benchmark-baseline-input"
              className="block text-[11px] font-medium text-slate-700 dark:text-slate-300"
            >
              Pinned Baseline Model (Arm B)
            </label>
            <input
              id="benchmark-baseline-input"
              type="text"
              value={baselineModelDraft}
              disabled={isRunning || activeProvider === 'mock'}
              onChange={(event) => setBaselineModelDraft(event.target.value)}
              placeholder="e.g. gemini-3.8-flash"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-base sm:text-xs text-slate-900 focus:border-indigo-500 focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>

          {isRunning ? (
            <button
              type="button"
              onClick={handleCancelBenchmark}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 dark:border-rose-500/40 dark:bg-rose-950/40 dark:text-rose-300"
            >
              <Square className="h-3.5 w-3.5" />
              Cancel
            </button>
          ) : (
            <button
              type="button"
              disabled={!canRunBenchmark}
              onClick={() => void handleRunBenchmark()}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-indigo-500 dark:hover:bg-indigo-400"
            >
              <Play className="h-3.5 w-3.5" />
              Run A/B Benchmark
            </button>
          )}
        </div>

        {quickBaselineOptions.length > 0 && activeProvider !== 'mock' && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
              Quick baseline:
            </span>
            {quickBaselineOptions.map((option) => (
              <button
                key={option}
                type="button"
                disabled={isRunning}
                onClick={() => setBaselineModelDraft(option)}
                className={`rounded border px-2 py-0.5 font-mono text-[10px] transition ${
                  baselineModelDraft === option
                    ? 'border-indigo-500 bg-indigo-100/80 text-indigo-800 dark:border-indigo-400 dark:bg-indigo-500/20 dark:text-indigo-200'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                {option}
              </button>
            ))}
          </div>
        )}

        {!canRunBenchmark && (
          <p className="text-[11px] text-amber-700 dark:text-amber-300">
            Save a {activeProviderLabel} API key in the Provider &amp; Routing tab to run a live A/B
            comparison.
          </p>
        )}

        {isRunning && progress && (
          <div className="space-y-1.5 rounded-lg border border-indigo-200 bg-white p-2.5 text-xs dark:border-indigo-500/30 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1.5 font-medium text-indigo-700 dark:text-indigo-300">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>{progress.currentStepLabel}</span>
              </span>
              <span className="font-mono text-slate-500 dark:text-slate-400">
                {progress.completed}/{progress.total}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-indigo-600 transition-all dark:bg-indigo-400"
                style={{ width: `${Math.round((progress.completed / progress.total) * 100)}%` }}
              />
            </div>
          </div>
        )}

        {benchmarkError && (
          <p className="text-xs text-rose-600 dark:text-rose-400">{benchmarkError}</p>
        )}

        {benchmarkResult && (
          <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Comparison Results: Auto vs {benchmarkResult.baselineModelId}
              </span>
              <button
                type="button"
                onClick={handleCopyBenchmark}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-medium text-slate-600 transition hover:border-indigo-400 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
              >
                {copiedBenchmark ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-600" />
                    <span>Copied JSON</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    <span>Copy JSON</span>
                  </>
                )}
              </button>
            </div>

            {/* Headline KPI comparison cards */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  Total Tokens
                </div>
                <div className="mt-0.5 flex items-baseline gap-1.5">
                  <span className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                    {formatTokens(benchmarkResult.autoArm.totalTokens)}
                  </span>
                  {totalDelta && (
                    <span
                      className={`rounded px-1 py-0.5 font-mono text-[10px] font-semibold ${
                        totalDelta.tone === 'good'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                          : totalDelta.tone === 'warn'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                            : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {totalDelta.label}
                    </span>
                  )}
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  vs {formatTokens(benchmarkResult.baselineArm.totalTokens)}
                </div>
              </div>

              <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  Thinking Tokens
                </div>
                <div className="mt-0.5 flex items-baseline gap-1.5">
                  <span className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                    {formatTokens(benchmarkResult.autoArm.totalReasoningTokens)}
                  </span>
                  {thinkingDelta && (
                    <span
                      className={`rounded px-1 py-0.5 font-mono text-[10px] font-semibold ${
                        thinkingDelta.tone === 'good'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                          : thinkingDelta.tone === 'warn'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                            : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {thinkingDelta.label}
                    </span>
                  )}
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  vs {formatTokens(benchmarkResult.baselineArm.totalReasoningTokens)}
                </div>
              </div>

              <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  Tutor TTFT
                </div>
                <div className="mt-0.5 font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                  {formatMs(benchmarkResult.autoArm.avgTtftMs)}
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  vs {formatMs(benchmarkResult.baselineArm.avgTtftMs)}
                </div>
              </div>

              <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  Suite Latency
                </div>
                <div className="mt-0.5 flex items-baseline gap-1.5">
                  <span className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                    {formatMs(benchmarkResult.autoArm.totalLatencyMs)}
                  </span>
                  {latencyDelta && (
                    <span
                      className={`rounded px-1 py-0.5 font-mono text-[10px] font-semibold ${
                        latencyDelta.tone === 'good'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                          : latencyDelta.tone === 'warn'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                            : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {latencyDelta.label}
                    </span>
                  )}
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  vs {formatMs(benchmarkResult.baselineArm.totalLatencyMs)}
                </div>
              </div>
            </div>

            {/* Per-task breakdown table */}
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-[11px]">
                <thead>
                  <tr className="border-b border-slate-200 text-[10px] text-slate-500 uppercase dark:border-slate-800 dark:text-slate-400">
                    <th className="py-1.5 pr-2 font-semibold">Task</th>
                    <th className="py-1.5 pr-2 font-semibold">Auto Arm</th>
                    <th className="py-1.5 font-semibold">Baseline Arm</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {benchmarkResult.autoArm.tasks.map((autoTask, idx) => {
                    const baseTask = benchmarkResult.baselineArm.tasks[idx];
                    return (
                      <tr key={autoTask.taskRole} className="align-top">
                        <td className="py-2 pr-2 font-medium text-slate-800 dark:text-slate-200">
                          <div>{autoTask.label}</div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400">
                            {autoTask.tier} tier
                          </div>
                        </td>
                        <td className="py-2 pr-2">
                          <div className="font-mono text-[10px] font-semibold text-indigo-700 dark:text-indigo-300">
                            {autoTask.modelId}
                            {autoTask.fallbackUsed ? ' (fallback)' : ''}
                          </div>
                          <div className="font-mono text-[10px] text-slate-600 dark:text-slate-400">
                            {autoTask.ok
                              ? `${formatTokens(autoTask.totalTokens)} tok (${formatTokens(autoTask.reasoningTokens)} think) · ${formatMs(autoTask.latencyMs)}`
                              : `Error: ${autoTask.detail ?? 'Failed'}`}
                          </div>
                        </td>
                        <td className="py-2">
                          {baseTask ? (
                            <>
                              <div className="font-mono text-[10px] font-semibold text-slate-700 dark:text-slate-300">
                                {baseTask.modelId}
                              </div>
                              <div className="font-mono text-[10px] text-slate-600 dark:text-slate-400">
                                {baseTask.ok
                                  ? `${formatTokens(baseTask.totalTokens)} tok (${formatTokens(baseTask.reasoningTokens)} think) · ${formatMs(baseTask.latencyMs)}`
                                  : `Error: ${baseTask.detail ?? 'Failed'}`}
                              </div>
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Recorded Live Session Telemetry */}
      <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-950/60">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Recorded Local Usage ({totalProviderCalls} calls)
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Rolling log of the last 200 calls in <code className="font-mono">localStorage</code>{' '}
                only (zero prompt text, never exported).
              </p>
            </div>
          </div>
          {totalProviderCalls > 0 && (
            <button
              type="button"
              onClick={onClearTelemetry}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:border-rose-300 hover:text-rose-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
            >
              <Trash2 className="h-3 w-3" />
              Clear Log
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {(['auto', 'manual'] as const).map((mode) => {
            const bucket = routingSummary[mode];
            return (
              <div
                key={mode}
                className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-900 dark:text-slate-100">
                    <Zap className="h-3.5 w-3.5 text-indigo-500" />
                    {bucket.label}
                  </span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {bucket.calls} calls
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
                  <div className="text-slate-500 dark:text-slate-400">Avg Total Tokens</div>
                  <div className="text-right font-mono font-semibold text-slate-900 dark:text-slate-100">
                    {formatTokens(bucket.avgTotalTokens)}
                  </div>
                  <div className="text-slate-500 dark:text-slate-400">Avg Thinking Tokens</div>
                  <div className="text-right font-mono text-slate-700 dark:text-slate-300">
                    {formatTokens(bucket.avgReasoningTokens)}
                  </div>
                  <div className="text-slate-500 dark:text-slate-400">Avg TTFT / Latency</div>
                  <div className="text-right font-mono text-slate-700 dark:text-slate-300">
                    {formatMs(bucket.avgTtftMs)} / {formatMs(bucket.calls > 0 ? bucket.avgLatencyMs : null)}
                  </div>
                  <div className="text-slate-500 dark:text-slate-400">Fallbacks</div>
                  <div className="text-right font-mono text-slate-700 dark:text-slate-300">
                    {bucket.fallbackCalls}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {modelBreakdown.length > 0 ? (
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900">
            <table className="w-full border-collapse text-left text-[11px]">
              <thead>
                <tr className="border-b border-slate-200 text-[10px] text-slate-500 uppercase dark:border-slate-800 dark:text-slate-400">
                  <th className="py-1 pr-2 font-semibold">Model</th>
                  <th className="py-1 pr-2 text-right font-semibold">Calls</th>
                  <th className="py-1 pr-2 text-right font-semibold">Avg In / Out</th>
                  <th className="py-1 pr-2 text-right font-semibold">Thinking</th>
                  <th className="py-1 text-right font-semibold">Avg Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {modelBreakdown.map((row) => (
                  <tr key={row.key}>
                    <td className="py-1.5 pr-2 font-mono text-[10px] font-medium text-slate-800 dark:text-slate-200">
                      {row.label}
                    </td>
                    <td className="py-1.5 pr-2 text-right font-mono text-[10px] text-slate-600 dark:text-slate-400">
                      {row.calls}
                    </td>
                    <td className="py-1.5 pr-2 text-right font-mono text-[10px] text-slate-600 dark:text-slate-400">
                      {formatTokens(row.avgInputTokens)} / {formatTokens(row.avgOutputTokens)}
                    </td>
                    <td className="py-1.5 pr-2 text-right font-mono text-[10px] text-slate-600 dark:text-slate-400">
                      {formatTokens(row.avgReasoningTokens)}
                    </td>
                    <td className="py-1.5 text-right font-mono text-[10px] text-slate-600 dark:text-slate-400">
                      {formatMs(row.avgLatencyMs)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-center text-xs text-slate-500 dark:text-slate-400">
            No {activeProviderLabel} calls logged yet. Run the A/B benchmark above or start a
            tutoring session to collect live metrics.
          </p>
        )}
      </div>
    </div>
  );
}
