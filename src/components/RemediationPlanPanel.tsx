import { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  FolderPlus,
  Layers,
  Loader2,
  Plus,
  RotateCcw,
  Settings2,
  Square,
} from 'lucide-react';
import type {
  AudienceLevel,
  CandidateNode,
  RemediationPlan,
  RemediationSpaceSuggestion,
} from '../schema';

const AUDIENCE_LABELS: Record<AudienceLevel, string> = {
  child_elementary: 'Elementary',
  youth_middle_high: 'Kids / Youth',
  adult_general: 'Adult General',
  adult_expert: 'Adult Expert',
};

export type RemediationPlanPanelProps = {
  plan: RemediationPlan | null;
  isLoading: boolean;
  error: string | null;
  isMissingKeyError: boolean;
  existingNodeIds: readonly string[];
  onRetry: () => void;
  onCancel: () => void;
  onOpenSettings: () => void;
  onAddSinglePrerequisite: (candidate: CandidateNode) => Promise<unknown>;
  onAddAllPrerequisites: (
    prerequisites: readonly CandidateNode[],
  ) => Promise<{ addedNodeIds: string[]; chainNodeIds: string[] }>;
  onLaunchFoundationsSpace: (suggestion: RemediationSpaceSuggestion) => void;
  onJumpToNode?: (nodeId: string) => void;
};

export function RemediationPlanPanel({
  plan,
  isLoading,
  error,
  isMissingKeyError,
  existingNodeIds,
  onRetry,
  onCancel,
  onOpenSettings,
  onAddSinglePrerequisite,
  onAddAllPrerequisites,
  onLaunchFoundationsSpace,
  onJumpToNode,
}: RemediationPlanPanelProps) {
  const [addedIds, setAddedIds] = useState<string[]>([]);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [isAddingChain, setIsAddingChain] = useState(false);
  const [firstChainNodeId, setFirstChainNodeId] = useState<string | null>(null);

  if (isLoading) {
    return (
      <div
        role="status"
        aria-label="Generating remediation plan"
        className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900 dark:border-amber-500/35 dark:bg-amber-950/30 dark:text-amber-200"
      >
        <div className="flex items-center gap-2">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-600 dark:text-amber-400" />
          <span>Mapping foundational prerequisites &amp; remediation options...</span>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-rose-600 transition hover:bg-rose-100 dark:text-rose-300 dark:hover:bg-rose-500/20"
        >
          <Square className="h-2.5 w-2.5 fill-current" />
          <span>Stop</span>
        </button>
      </div>
    );
  }

  if (error) {
    return (
      <div
        role="alert"
        className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-500/35 dark:bg-rose-950/40 dark:text-rose-200"
      >
        <div className="flex items-start gap-2">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="flex-1 space-y-2">
            <p className="font-medium">{error}</p>
            <div className="flex flex-wrap items-center gap-2">
              {!isMissingKeyError && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-700"
                >
                  <RotateCcw className="h-3 w-3" />
                  Retry
                </button>
              )}
              <button
                type="button"
                onClick={onOpenSettings}
                className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-700 dark:bg-slate-900 dark:text-rose-200"
              >
                <Settings2 className="h-3 w-3" />
                Provider Settings
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!plan) return null;

  const isNodeAlreadyAdded = (id: string) =>
    addedIds.includes(id) || existingNodeIds.includes(id);

  const remainingCount = plan.prerequisiteNodes.filter(
    (node) => !isNodeAlreadyAdded(node.id),
  ).length;

  const handleAddSingle = async (candidate: CandidateNode) => {
    setAddingId(candidate.id);
    try {
      await onAddSinglePrerequisite({ ...candidate, relationToTarget: 'prerequisite' });
      setAddedIds((prev) => (prev.includes(candidate.id) ? prev : [...prev, candidate.id]));
      if (!firstChainNodeId) {
        setFirstChainNodeId(candidate.id);
      }
    } finally {
      setAddingId(null);
    }
  };

  const handleAddAll = async () => {
    setIsAddingChain(true);
    try {
      const result = await onAddAllPrerequisites(plan.prerequisiteNodes);
      setAddedIds((prev) => [
        ...new Set([...prev, ...plan.prerequisiteNodes.map((n) => n.id), ...result.addedNodeIds]),
      ]);
      const entryNodeId = result.chainNodeIds[0];
      if (entryNodeId && entryNodeId !== plan.targetNodeId) {
        setFirstChainNodeId(entryNodeId);
      }
    } finally {
      setIsAddingChain(false);
    }
  };

  const entryPrerequisite = firstChainNodeId
    ? plan.prerequisiteNodes.find((n) => n.id === firstChainNodeId) ?? plan.prerequisiteNodes[0]
    : null;

  return (
    <section
      aria-label="Inward remediation and prerequisite options"
      className="space-y-3 rounded-2xl border border-amber-300/90 bg-amber-50/60 p-3.5 text-xs shadow-xs dark:border-amber-500/40 dark:bg-amber-950/25"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold text-amber-950 dark:text-amber-200">
          <Layers className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <span>Foundations &amp; Remediation Pathway</span>
        </div>
        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-500/20 dark:text-amber-200">
          Inward Step-Down
        </span>
      </div>

      <p className="leading-relaxed text-slate-700 dark:text-slate-300">{plan.diagnosisSummary}</p>

      {/* Option 1: Add Prerequisite Staircase to Current Map */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-slate-800 dark:text-slate-100">
            1. Add Prerequisites to Current Map
          </span>
          {remainingCount > 0 && (
            <button
              type="button"
              disabled={isAddingChain || addingId !== null}
              onClick={() => void handleAddAll()}
              className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white shadow-xs transition hover:bg-amber-700 disabled:opacity-50 dark:bg-amber-500 dark:hover:bg-amber-400"
            >
              {isAddingChain ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Plus className="h-3 w-3" />
              )}
              <span>Add All ({plan.prerequisiteNodes.length}) as Staircase</span>
            </button>
          )}
        </div>

        <div className="space-y-1.5">
          {plan.prerequisiteNodes.map((prereq, index) => {
            const added = isNodeAlreadyAdded(prereq.id);
            return (
              <div
                key={prereq.id}
                className="flex items-start justify-between gap-2 rounded-xl border border-slate-200/90 bg-white p-2.5 dark:border-slate-700/80 dark:bg-slate-900/90"
              >
                <div className="flex min-w-0 items-start gap-2">
                  <span className="mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full bg-amber-100 font-mono text-[10px] font-bold text-amber-800 dark:bg-amber-500/20 dark:text-amber-200">
                    {index + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {prereq.label}
                    </div>
                    <p className="mt-0.5 text-[11px] leading-snug text-slate-600 dark:text-slate-300">
                      {prereq.rationale}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={added || addingId === prereq.id || isAddingChain}
                  onClick={() => void handleAddSingle(prereq)}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                    added
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                      : 'border border-slate-300 bg-white text-slate-700 hover:border-amber-400 hover:bg-amber-50 hover:text-amber-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-amber-500/60 dark:hover:bg-amber-950/50'
                  }`}
                >
                  {added ? (
                    <>
                      <CheckCircle2 className="h-3 w-3" />
                      Added
                    </>
                  ) : (
                    <>
                      <Plus className="h-3 w-3" />
                      Add
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>

        {firstChainNodeId && entryPrerequisite && onJumpToNode && (
          <button
            type="button"
            onClick={() => onJumpToNode(firstChainNodeId)}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-[11px] font-semibold text-emerald-800 transition hover:bg-emerald-100 dark:border-emerald-500/40 dark:bg-emerald-950/40 dark:text-emerald-200 dark:hover:bg-emerald-900/50"
          >
            <span>Start with Step 1: {entryPrerequisite.label}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Option 2: Spin Up Dedicated Foundations Space */}
      <div className="space-y-2 rounded-xl border border-indigo-200/90 bg-white/95 p-3 dark:border-indigo-500/35 dark:bg-slate-900/90">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            2. Or Build a Dedicated Foundations Space
          </span>
          <span className="rounded-md bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-200">
            {AUDIENCE_LABELS[plan.recommendedSpace.suggestedAudienceLevel]}
          </span>
        </div>
        <div className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">
          {plan.recommendedSpace.topic}
        </div>
        <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
          {plan.recommendedSpace.rationale}
        </p>
        <button
          type="button"
          onClick={() => onLaunchFoundationsSpace(plan.recommendedSpace)}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-400"
        >
          <FolderPlus className="h-3.5 w-3.5" />
          <span>Create Foundations Space</span>
        </button>
      </div>
    </section>
  );
}
