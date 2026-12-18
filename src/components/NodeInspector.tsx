import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Compass,
  GitBranch,
  History,
  Layers,
  Link2,
  Loader2,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { KnowledgeNode, SessionContext, SessionMode, SessionRecord, SpaceLink } from '../schema';
import type { ComputedNodeMetrics, GraphSpaceSummary } from '../services/useAtlasState';

const MODE_META: Record<
  SessionMode,
  {
    label: string;
    description: string;
    badgeClass: string;
  }
> = {
  REVIEW: {
    label: 'REVIEW Mode',
    description: 'High-signal active recall probe with minimal hints to restore memory stability.',
    badgeClass:
      'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300',
  },
  SCAFFOLD: {
    label: 'SCAFFOLD Mode',
    description: 'Analogical bridging from your strongest anchor concepts into nearby territory.',
    badgeClass:
      'border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-500/40 dark:bg-sky-500/10 dark:text-sky-300',
  },
  FRONTIER: {
    label: 'FRONTIER Mode',
    description: '3–4 turn adaptive diagnostic calibration to map your intuition in new territory.',
    badgeClass:
      'border-violet-300 bg-violet-50 text-violet-800 dark:border-violet-500/40 dark:bg-violet-500/10 dark:text-violet-300',
  },
};

export type NodeInspectorProps = {
  node: KnowledgeNode;
  metrics: ComputedNodeMetrics;
  sessionContext: SessionContext;
  sessionHistory?: SessionRecord[];
  visitedNodes?: KnowledgeNode[];
  linkedSpaces?: Array<{ link: SpaceLink; summary: GraphSpaceSummary }>;
  onOpenLinkedSpace?: (graphId: string) => void;
  isSpawningBridge?: boolean;
  onSpawnBridge?: (options: {
    anchorNodeId: string;
    stepCount: number;
  }) => Promise<KnowledgeNode[] | null>;
  onSelectNode?: (nodeId: string) => void;
  onOpenPrimer?: () => void;
  onStartSession: () => void;
  onRemoveNode?: () => void;
  onClose: () => void;
};

export function NodeInspector({
  node,
  metrics,
  sessionContext,
  sessionHistory = [],
  visitedNodes = [],
  linkedSpaces = [],
  onOpenLinkedSpace,
  isSpawningBridge = false,
  onSpawnBridge,
  onSelectNode,
  onOpenPrimer,
  onStartSession,
  onRemoveNode,
  onClose,
}: NodeInspectorProps) {
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [selectedAnchorId, setSelectedAnchorId] = useState<string>('');
  const [bridgeStepCount, setBridgeStepCount] = useState<number>(2);
  const [spawnedSteps, setSpawnedSteps] = useState<KnowledgeNode[]>([]);

  const sortedVisitedNodes = [...visitedNodes]
    .filter((n) => n.id !== node.id)
    .sort((a, b) => b.proficiency.score - a.proficiency.score);

  const defaultAnchorId =
    sessionContext.anchorNodes[0]?.id ?? sortedVisitedNodes[0]?.id ?? '';

  useEffect(() => {
    setConfirmingRemove(false);
    setSpawnedSteps([]);
    setSelectedAnchorId(defaultAnchorId);
  }, [defaultAnchorId, node.id]);

  const modeInfo = MODE_META[metrics.recommendedMode];
  const scorePct = Math.round(node.proficiency.score * 100);
  const retentionPct = Math.round(metrics.retentionProbability * 100);

  const handleSpawnBridge = async () => {
    if (!onSpawnBridge || !selectedAnchorId || isSpawningBridge) return;
    const created = await onSpawnBridge({
      anchorNodeId: selectedAnchorId,
      stepCount: bridgeStepCount,
    });
    if (created && created.length > 0) {
      setSpawnedSteps(created);
    }
  };

  return (
    <aside
      aria-label="Selected knowledge node inspector"
      className="absolute inset-0 z-20 flex h-full w-full flex-col border-l border-slate-200 bg-white/95 backdrop-blur-md sm:relative sm:inset-auto sm:w-96 dark:border-slate-800 dark:bg-slate-900/95"
    >
      <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            {node.domain && (
              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {node.domain}
              </span>
            )}
            <span
              className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                node.status === 'VISITED'
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'
                  : 'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {node.status}
            </span>
          </div>
          <h2 className="mt-1.5 text-base font-semibold text-slate-900 dark:text-slate-100">
            {node.label}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          aria-label="Close node inspector"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4 text-sm">
        <p className="leading-relaxed text-slate-600 dark:text-slate-300">{node.summary}</p>

        {/* Deterministic Metrics */}
        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
          <div>
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-600 dark:text-slate-400">Proficiency</span>
              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                {scorePct}%
              </span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-indigo-600 transition-all dark:bg-indigo-400"
                style={{ width: `${scorePct}%` }}
              />
            </div>
          </div>

          {node.status === 'VISITED' && (
            <div>
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1 font-medium text-slate-600 dark:text-slate-400">
                  {metrics.needsReview && (
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
                  )}
                  FSRS Retention
                </span>
                <span
                  className={`font-mono font-semibold ${
                    metrics.needsReview
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {retentionPct}%
                </span>
              </div>
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  className={`h-full rounded-full transition-all ${
                    metrics.needsReview ? 'bg-amber-500' : 'bg-emerald-500'
                  }`}
                  style={{ width: `${retentionPct}%` }}
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
            <div className="rounded-lg border border-slate-200/80 bg-white px-2.5 py-2 dark:border-slate-800 dark:bg-slate-900">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Semantic Distance
              </div>
              <div className="mt-0.5 font-mono font-semibold text-slate-900 dark:text-slate-100">
                {metrics.semanticDistance.toFixed(2)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200/80 bg-white px-2.5 py-2 dark:border-slate-800 dark:bg-slate-900">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Evidence / Stability</div>
              <div className="mt-0.5 font-mono font-semibold text-slate-900 dark:text-slate-100">
                {node.proficiency.evidenceCount} · {node.proficiency.stabilityDays}d
              </div>
            </div>
          </div>
        </div>

        {/* Sub-Agent Routing */}
        <div className={`rounded-xl border p-3.5 ${modeInfo.badgeClass}`}>
          <div className="flex items-center gap-2 text-xs font-semibold">
            {metrics.recommendedMode === 'REVIEW' && <RefreshCw className="h-3.5 w-3.5" />}
            {metrics.recommendedMode === 'SCAFFOLD' && <Layers className="h-3.5 w-3.5" />}
            {metrics.recommendedMode === 'FRONTIER' && <Compass className="h-3.5 w-3.5" />}
            <span>{modeInfo.label}</span>
          </div>
          <p className="mt-1 text-xs opacity-90">{modeInfo.description}</p>
        </div>

        {/* Linked Foundations / Remediation Space Portals */}
        {linkedSpaces.length > 0 && onOpenLinkedSpace && (
          <div className="space-y-2 rounded-xl border border-amber-300/80 bg-amber-50/70 p-3 text-xs dark:border-amber-500/35 dark:bg-amber-950/30">
            <div className="flex items-center gap-1.5 font-semibold text-amber-950 dark:text-amber-200">
              <Link2 className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
              <span>Linked Foundations Space{linkedSpaces.length === 1 ? '' : 's'}</span>
            </div>
            <div className="space-y-1.5">
              {linkedSpaces.map(({ link, summary }) => (
                <button
                  key={link.id}
                  type="button"
                  onClick={() => onOpenLinkedSpace(summary.graphId)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white px-2.5 py-2 text-left transition hover:border-amber-400 hover:bg-amber-50/60 dark:border-amber-500/30 dark:bg-slate-900 dark:hover:border-amber-400"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-slate-900 dark:text-slate-100">
                      {summary.title}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {summary.masteredCount}/{summary.totalNodes} mastered
                    </div>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-amber-700 dark:text-amber-300">
                    <span>Open</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Stepping-Stone Bridge Generator for Unvisited / Frontier Nodes */}
        {node.status === 'UNVISITED' && sortedVisitedNodes.length > 0 && onSpawnBridge && (
          <div className="space-y-2.5 rounded-xl border border-indigo-200/90 bg-indigo-50/55 p-3.5 text-xs dark:border-indigo-500/30 dark:bg-indigo-950/25">
            <div className="flex items-center gap-1.5 font-semibold text-indigo-900 dark:text-indigo-200">
              <GitBranch className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>Stepping-Stone Bridge</span>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
              Spawn intermediate concepts spanning a mastered concept to{' '}
              <strong className="font-semibold text-slate-800 dark:text-slate-100">
                {node.label}
              </strong>{' '}
              so you can scaffold across the gap step by step.
            </p>

            <div className="space-y-2">
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Bridge from known node:
                <select
                  value={selectedAnchorId}
                  disabled={isSpawningBridge}
                  onChange={(event) => setSelectedAnchorId(event.target.value)}
                  aria-label="Bridge from known node"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  {sortedVisitedNodes.map((anchor) => (
                    <option key={anchor.id} value={anchor.id}>
                      {anchor.label} ({Math.round(anchor.proficiency.score * 100)}%)
                    </option>
                  ))}
                </select>
              </label>

              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1" role="group" aria-label="Bridge step count">
                  {[2, 3].map((count) => (
                    <button
                      key={count}
                      type="button"
                      disabled={isSpawningBridge}
                      onClick={() => setBridgeStepCount(count)}
                      className={`rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                        bridgeStepCount === count
                          ? 'border-indigo-500 bg-indigo-600 text-white dark:border-indigo-400 dark:bg-indigo-500'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                      }`}
                    >
                      {count} steps
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  disabled={!selectedAnchorId || isSpawningBridge}
                  onClick={() => void handleSpawnBridge()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-indigo-500 dark:hover:bg-indigo-400"
                >
                  {isSpawningBridge ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Building...</span>
                    </>
                  ) : (
                    <>
                      <GitBranch className="h-3.5 w-3.5" />
                      <span>Spawn Bridge Nodes</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {spawnedSteps.length > 0 && (
              <div className="space-y-1.5 border-t border-indigo-200/70 pt-2.5 dark:border-indigo-500/20">
                <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                  Stepping Stones Added to Map:
                </div>
                <ol className="space-y-1">
                  {spawnedSteps.map((step, index) => (
                    <li key={step.id}>
                      <button
                        type="button"
                        onClick={() => onSelectNode?.(step.id)}
                        className="flex w-full items-center justify-between gap-2 rounded-lg border border-indigo-200/80 bg-white px-2.5 py-1.5 text-left text-[11px] font-medium text-slate-800 transition hover:border-indigo-400 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-indigo-400 dark:hover:text-indigo-300"
                      >
                        <span className="truncate">
                          {index + 1}. {step.label}
                        </span>
                        <ArrowRight className="h-3 w-3 shrink-0 text-indigo-500" />
                      </button>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        )}

        {/* Anchor Nodes injected into Sub-Agent Context */}
        {sessionContext.anchorNodes.length > 0 && (
          <div>
            <h3 className="text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
              Injected Anchor Nodes
            </h3>
            <ul className="mt-2 space-y-2">
              {sessionContext.anchorNodes.map((anchor) => (
                <li
                  key={anchor.id}
                  className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                    {anchor.label}
                  </span>
                  <span className="ml-2 font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
                    {Math.round(anchor.proficiency * 100)}%
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {/* Existing Misconceptions */}
        {node.misconceptions.length > 0 && (
          <div>
            <h3 className="text-xs font-semibold tracking-wider text-amber-600 uppercase dark:text-amber-400">
              Active Misconceptions to Probe
            </h3>
            <ul className="mt-2 space-y-1.5">
              {node.misconceptions.map((item) => (
                <li
                  key={item}
                  className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/30 dark:text-amber-200"
                >
                  {item}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Recent Persisted Session History */}
        {sessionHistory.length > 0 && (
          <div>
            <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
              <History className="h-3.5 w-3.5" />
              Recent Evidence ({sessionHistory.length})
            </h3>
            <ul className="mt-2 space-y-2">
              {sessionHistory.slice(0, 4).map((record) => (
                <li
                  key={record.id}
                  className="rounded-lg border border-slate-200 bg-slate-50/80 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {record.mode} · Quality {record.diff.reasoningQuality}/4
                    </span>
                    <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                      {new Date(record.completedAt).toLocaleDateString()}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                    {record.diff.evidenceSummary}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="space-y-2 border-t border-slate-200 p-4 dark:border-slate-800">
        {onOpenPrimer && (
          <button
            type="button"
            onClick={onOpenPrimer}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-teal-300 bg-teal-50 px-4 py-2 text-xs font-semibold text-teal-800 shadow-xs transition hover:bg-teal-100 dark:border-teal-500/40 dark:bg-teal-500/15 dark:text-teal-200 dark:hover:bg-teal-500/25"
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>Learn Concept (Expository Primer)</span>
          </button>
        )}

        <button
          type="button"
          onClick={onStartSession}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-400"
        >
          <Sparkles className="h-4 w-4" />
          <span>Launch {metrics.recommendedMode} Session</span>
        </button>

        {onRemoveNode && (
          <div className="flex items-center justify-between gap-2 pt-0.5">
            {confirmingRemove ? (
              <>
                <span className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                  Remove node &amp; edges?
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setConfirmingRemove(false)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={onRemoveNode}
                    className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-rose-700"
                  >
                    Confirm Remove
                  </button>
                </div>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmingRemove(true)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 transition hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400"
              >
                <Trash2 className="h-3 w-3" />
                <span>Remove node from atlas</span>
              </button>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
