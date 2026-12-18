import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  FolderPlus,
  Layers,
  Link2,
  Pencil,
  Plus,
  Trash2,
  Unlink,
} from 'lucide-react';
import type { KnowledgeGraph, SpaceLink, SpaceLinkRelation } from '../schema';
import type { GraphSpaceSummary } from '../services/useAtlasState';

const RELATION_LABEL: Record<SpaceLinkRelation, string> = {
  remediates: 'Foundations for',
  prerequisite: 'Prerequisite for',
  related: 'Related to',
};

export type SpaceSwitcherProps = {
  graphs: KnowledgeGraph[];
  activeGraph: KnowledgeGraph;
  graphSummaries: Map<string, GraphSpaceSummary>;
  spaceLinks: SpaceLink[];
  onSelectGraph: (graphId: string, options?: { selectNodeId?: string | null }) => Promise<void>;
  onRenameGraph?: (
    graphId: string,
    updates: { title: string; description?: string },
  ) => Promise<unknown>;
  onDeleteGraph?: (graphId: string) => Promise<unknown>;
  onLinkSpaces: (input: {
    sourceGraphId: string;
    targetGraphId: string;
    relation: SpaceLinkRelation;
  }) => Promise<unknown>;
  onUnlinkSpaces: (linkId: string) => Promise<void>;
  onOpenNewSpace: () => void;
};

export function SpaceSwitcher({
  graphs,
  activeGraph,
  graphSummaries,
  spaceLinks,
  onSelectGraph,
  onRenameGraph,
  onDeleteGraph,
  onLinkSpaces,
  onUnlinkSpaces,
  onOpenNewSpace,
}: SpaceSwitcherProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isAddingLink, setIsAddingLink] = useState(false);
  const [confirmDeleteGraphId, setConfirmDeleteGraphId] = useState<string | null>(null);
  const [editingGraphId, setEditingGraphId] = useState<string | null>(null);
  const [editTitleDraft, setEditTitleDraft] = useState('');
  const [editDescDraft, setEditDescDraft] = useState('');
  const [targetLinkGraphId, setTargetLinkGraphId] = useState('');
  const [linkRelation, setLinkRelation] = useState<SpaceLinkRelation>('prerequisite');
  const containerRef = useRef<HTMLDivElement | null>(null);

  const otherGraphs = graphs.filter((g) => g.id !== activeGraph.id);

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setIsAddingLink(false);
        setConfirmDeleteGraphId(null);
        setEditingGraphId(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
        setIsAddingLink(false);
        setConfirmDeleteGraphId(null);
        setEditingGraphId(null);
      }
    };
    window.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  useEffect(() => {
    if (otherGraphs.length > 0 && !otherGraphs.some((g) => g.id === targetLinkGraphId)) {
      setTargetLinkGraphId(otherGraphs[0]!.id);
    }
  }, [otherGraphs, targetLinkGraphId]);

  const activeLinks = spaceLinks.filter(
    (link) => link.sourceGraphId === activeGraph.id || link.targetGraphId === activeGraph.id,
  );

  const getTitle = (graphId: string) =>
    graphSummaries.get(graphId)?.title ?? graphs.find((g) => g.id === graphId)?.title ?? graphId;

  const describeLinkForGraph = (graphId: string): string | null => {
    const outgoing = spaceLinks.find((l) => l.sourceGraphId === graphId);
    if (outgoing) {
      const targetTitle = getTitle(outgoing.targetGraphId);
      return outgoing.targetNodeLabel
        ? `${RELATION_LABEL[outgoing.relation]} ${targetTitle} · ${outgoing.targetNodeLabel}`
        : `${RELATION_LABEL[outgoing.relation]} ${targetTitle}`;
    }
    const incomingCount = spaceLinks.filter((l) => l.targetGraphId === graphId).length;
    if (incomingCount > 0) {
      return `${incomingCount} linked foundation${incomingCount === 1 ? '' : 's'}`;
    }
    return null;
  };

  const handleCreateManualLink = async () => {
    if (!targetLinkGraphId || targetLinkGraphId === activeGraph.id) return;
    await onLinkSpaces({
      sourceGraphId: activeGraph.id,
      targetGraphId: targetLinkGraphId,
      relation: linkRelation,
    });
    setIsAddingLink(false);
  };

  return (
    <div ref={containerRef} className="relative min-w-0 flex-1 sm:flex-initial">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        aria-haspopup="menu"
        aria-label="Switch or link knowledge spaces"
        className="inline-flex max-w-full items-center gap-1 rounded-md border border-slate-200 bg-slate-100/90 px-2 py-1 text-[11px] font-medium text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50/70 hover:text-indigo-700 sm:max-w-[260px] sm:py-0.5 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-indigo-500/50 dark:hover:bg-indigo-950/60 dark:hover:text-indigo-300"
      >
        <Layers className="h-3 w-3 shrink-0 text-indigo-500" />
        <span className="truncate">{activeGraph.title}</span>
        {activeLinks.length > 0 && (
          <span
            className="inline-flex shrink-0 items-center gap-0.5 rounded bg-indigo-100 px-1 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300"
            title={`${activeLinks.length} linked knowledge space${activeLinks.length === 1 ? '' : 's'}`}
          >
            <Link2 className="h-2.5 w-2.5" />
            {activeLinks.length}
          </span>
        )}
        <ChevronDown className="h-3 w-3 shrink-0 opacity-70" />
      </button>

      {isOpen && (
        <div
          role="menu"
          aria-label="Knowledge spaces menu"
          className="fixed inset-x-3 top-14 z-40 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl sm:absolute sm:inset-x-auto sm:top-full sm:left-0 sm:mt-2 sm:w-80 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-center justify-between border-b border-slate-200 px-3.5 py-2.5 dark:border-slate-800">
            <span className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
              Knowledge Spaces ({graphs.length})
            </span>
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                onOpenNewSpace();
              }}
              className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2 py-1 text-[11px] font-semibold text-white transition hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-400"
            >
              <FolderPlus className="h-3 w-3" />
              <span>New Space</span>
            </button>
          </div>

          <div className="max-h-64 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800/70">
            {graphs.map((graph) => {
              const summary = graphSummaries.get(graph.id);
              const isActive = graph.id === activeGraph.id;
              const linkCaption = describeLinkForGraph(graph.id);
              const isConfirmingDelete = confirmDeleteGraphId === graph.id;
              const isEditing = editingGraphId === graph.id;
              const canDelete = Boolean(onDeleteGraph && graphs.length > 1);
              if (isEditing && onRenameGraph) {
                return (
                  <form
                    key={graph.id}
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (!editTitleDraft.trim()) return;
                      void onRenameGraph(graph.id, {
                        title: editTitleDraft.trim(),
                        description: editDescDraft,
                      }).then(() => setEditingGraphId(null));
                    }}
                    className="space-y-1.5 bg-indigo-50/70 px-3.5 py-2.5 dark:bg-indigo-950/35"
                  >
                    <input
                      type="text"
                      value={editTitleDraft}
                      onChange={(event) => setEditTitleDraft(event.target.value)}
                      maxLength={120}
                      required
                      aria-label="Edit space title"
                      placeholder="Space title"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-base text-slate-900 focus:border-indigo-500 focus:outline-none sm:text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <input
                      type="text"
                      value={editDescDraft}
                      onChange={(event) => setEditDescDraft(event.target.value)}
                      maxLength={500}
                      aria-label="Edit space description"
                      placeholder="Short description (optional)"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-base text-slate-700 focus:border-indigo-500 focus:outline-none sm:text-[11px] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                    />
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditingGraphId(null)}
                        className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[10px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={!editTitleDraft.trim()}
                        className="rounded-md bg-indigo-600 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                      >
                        Save
                      </button>
                    </div>
                  </form>
                );
              }
              return (
                <div
                  key={graph.id}
                  className={`flex items-start justify-between gap-1.5 px-3.5 py-2.5 transition ${
                    isActive
                      ? 'bg-indigo-50/80 dark:bg-indigo-950/40'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsOpen(false);
                      setIsAddingLink(false);
                      setConfirmDeleteGraphId(null);
                      setEditingGraphId(null);
                      void onSelectGraph(graph.id);
                    }}
                    className="flex min-w-0 flex-1 items-start justify-between gap-2 text-left"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`truncate text-xs font-semibold ${
                            isActive
                              ? 'text-indigo-700 dark:text-indigo-300'
                              : 'text-slate-800 dark:text-slate-100'
                          }`}
                        >
                          {graph.title}
                        </span>
                        {isActive && (
                          <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[9px] font-semibold text-indigo-700 uppercase dark:bg-indigo-500/20 dark:text-indigo-200">
                            Active
                          </span>
                        )}
                      </div>
                      {linkCaption && (
                        <div className="mt-0.5 flex items-center gap-1 truncate text-[10px] text-slate-500 dark:text-slate-400">
                          <Link2 className="h-2.5 w-2.5 shrink-0 text-indigo-500" />
                          <span className="truncate">{linkCaption}</span>
                        </div>
                      )}
                    </div>

                    {summary && !isConfirmingDelete && (
                      <div className="flex shrink-0 items-center gap-1.5 pt-0.5 font-mono text-[10px]">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {summary.masteredCount}/{summary.totalNodes}
                        </span>
                        {summary.reviewDueCount > 0 && (
                          <span
                            className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                            title={`${summary.reviewDueCount} due for review`}
                          >
                            <AlertTriangle className="h-2.5 w-2.5" />
                            {summary.reviewDueCount}
                          </span>
                        )}
                      </div>
                    )}
                  </button>

                  {(onRenameGraph || canDelete) && (
                    <div className="flex shrink-0 items-center gap-0.5 pt-0.5">
                      {isConfirmingDelete ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteGraphId(null);
                              void onDeleteGraph!(graph.id);
                            }}
                            className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-semibold text-white hover:bg-rose-700"
                          >
                            Remove
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteGraphId(null)}
                            className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <>
                          {onRenameGraph && (
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteGraphId(null);
                                setEditingGraphId(graph.id);
                                setEditTitleDraft(graph.title);
                                setEditDescDraft(graph.description);
                              }}
                              aria-label={`Rename knowledge space ${graph.title}`}
                              title={`Rename "${graph.title}"`}
                              className="rounded p-1 text-slate-400 transition hover:bg-indigo-50 hover:text-indigo-600 dark:hover:bg-indigo-950/50 dark:hover:text-indigo-300"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteGraphId(graph.id)}
                              aria-label={`Remove knowledge space ${graph.title}`}
                              title={`Remove "${graph.title}"`}
                              className="rounded p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Linked Spaces Management for Active Space */}
          {otherGraphs.length > 0 && (
            <div className="border-t border-slate-200 bg-slate-50/80 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                  Links for Active Space
                </span>
                <button
                  type="button"
                  onClick={() => setIsAddingLink((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 dark:hover:text-indigo-300"
                >
                  <Plus className="h-3 w-3" />
                  <span>{isAddingLink ? 'Cancel' : 'Link Space'}</span>
                </button>
              </div>

              {activeLinks.length > 0 && (
                <div className="mt-2 space-y-1.5">
                  {activeLinks.map((link) => {
                    const isOutgoing = link.sourceGraphId === activeGraph.id;
                    const peerGraphId = isOutgoing ? link.targetGraphId : link.sourceGraphId;
                    const peerTitle = getTitle(peerGraphId);
                    return (
                      <div
                        key={link.id}
                        className="flex items-center justify-between gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-900"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setIsOpen(false);
                            void onSelectGraph(peerGraphId, {
                              selectNodeId: isOutgoing ? link.targetNodeId : undefined,
                            });
                          }}
                          className="flex min-w-0 flex-1 items-center gap-1 text-left text-slate-700 hover:text-indigo-600 dark:text-slate-200 dark:hover:text-indigo-300"
                        >
                          <span className="truncate">
                            {isOutgoing
                              ? `${RELATION_LABEL[link.relation]} ${peerTitle}`
                              : `Backed by ${peerTitle}`}
                          </span>
                          <ArrowRight className="h-3 w-3 shrink-0 opacity-60" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void onUnlinkSpaces(link.id)}
                          aria-label={`Remove link to ${peerTitle}`}
                          title="Remove link"
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                        >
                          <Unlink className="h-3 w-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {isAddingLink && (
                <div className="mt-2 space-y-2 rounded-xl border border-indigo-200 bg-white p-2.5 dark:border-indigo-500/30 dark:bg-slate-900">
                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      aria-label="Space link relation"
                      value={linkRelation}
                      onChange={(event) =>
                        setLinkRelation(event.target.value as SpaceLinkRelation)
                      }
                      className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                    >
                      <option value="prerequisite">Prerequisite for</option>
                      <option value="remediates">Foundations for</option>
                      <option value="related">Related to</option>
                    </select>
                    <select
                      aria-label="Target space to link"
                      value={targetLinkGraphId}
                      onChange={(event) => setTargetLinkGraphId(event.target.value)}
                      className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                    >
                      {otherGraphs.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.title}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCreateManualLink()}
                    className="w-full rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-400"
                  >
                    Save Space Link
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
