import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ForceGraph2D, {
  type ForceGraphMethods,
  type LinkObject,
  type NodeObject,
} from 'react-force-graph-2d';
import {
  AlertTriangle,
  ArrowRight,
  FolderPlus,
  Link2,
  Maximize2,
  Orbit,
  Pencil,
  Sparkles,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { AudienceLevel } from '../schema';
import type { Theme } from '../services/theme';
import type {
  ConstellationSpaceEdge,
  ConstellationSpaceNode,
  SpaceConstellationData,
} from '../services/useAtlasState';

type ForceSpaceNode = NodeObject<ConstellationSpaceNode>;
type ForceSpaceLink = LinkObject<ConstellationSpaceNode, ConstellationSpaceEdge>;

type ConstellationPalette = {
  background: string;
  orbFillMastered: string;
  orbFillLearning: string;
  orbFillNaive: string;
  orbStrokeNaive: string;
  ringTrack: string;
  masteryArc: string;
  reviewHalo: string;
  activeHalo: string;
  selectedHalo: string;
  orbTextSolid: string;
  orbTextNaive: string;
  labelBg: string;
  labelText: string;
  edgeRemediates: string;
  edgePrerequisite: string;
  edgeRelated: string;
  edgeSemantic: string;
  chartedCrestHalo: string;
  chartedCrestFill: string;
  chartedCrestText: string;
};

const LIGHT_PALETTE: ConstellationPalette = {
  background: '#f8fafc',
  orbFillMastered: '#4f46e5',
  orbFillLearning: '#6366f1',
  orbFillNaive: '#ffffff',
  orbStrokeNaive: '#94a3b8',
  ringTrack: 'rgba(148, 163, 184, 0.35)',
  masteryArc: '#10b981',
  reviewHalo: 'rgba(245, 158, 11, 0.34)',
  activeHalo: 'rgba(79, 70, 229, 0.24)',
  selectedHalo: 'rgba(79, 70, 229, 0.34)',
  orbTextSolid: '#ffffff',
  orbTextNaive: '#334155',
  labelBg: 'rgba(255, 255, 255, 0.92)',
  labelText: '#0f172a',
  edgeRemediates: 'rgba(217, 119, 6, 0.85)',
  edgePrerequisite: 'rgba(79, 70, 229, 0.78)',
  edgeRelated: 'rgba(100, 116, 139, 0.58)',
  edgeSemantic: 'rgba(14, 165, 233, 0.55)',
  chartedCrestHalo: 'rgba(245, 158, 11, 0.28)',
  chartedCrestFill: '#f59e0b',
  chartedCrestText: '#ffffff',
};

const DARK_PALETTE: ConstellationPalette = {
  background: '#020617',
  orbFillMastered: '#6366f1',
  orbFillLearning: '#818cf8',
  orbFillNaive: '#0f172a',
  orbStrokeNaive: '#64748b',
  ringTrack: 'rgba(71, 85, 105, 0.6)',
  masteryArc: '#34d399',
  reviewHalo: 'rgba(251, 191, 36, 0.36)',
  activeHalo: 'rgba(129, 140, 248, 0.28)',
  selectedHalo: 'rgba(129, 140, 248, 0.42)',
  orbTextSolid: '#ffffff',
  orbTextNaive: '#e2e8f0',
  labelBg: 'rgba(15, 23, 42, 0.88)',
  labelText: '#f1f5f9',
  edgeRemediates: 'rgba(251, 191, 36, 0.85)',
  edgePrerequisite: 'rgba(129, 140, 248, 0.82)',
  edgeRelated: 'rgba(148, 163, 184, 0.55)',
  edgeSemantic: 'rgba(56, 189, 248, 0.55)',
  chartedCrestHalo: 'rgba(251, 191, 36, 0.30)',
  chartedCrestFill: '#fbbf24',
  chartedCrestText: '#020617',
};

const AUDIENCE_BADGE: Record<AudienceLevel, string> = {
  child_elementary: 'Elementary',
  youth_middle_high: 'Kids / Youth',
  adult_general: 'Adult General',
  adult_expert: 'Adult Expert',
};

const DASH_SEMANTIC: number[] = [5, 4];
const DASH_NONE: number[] = [];

export type ConstellationDebugSnapshot = {
  spaceCount: number;
  explicitLinkCount: number;
  semanticLinkCount: number;
  activeGraphId: string;
  focusedSpaceId: string | null;
  theme: Theme;
  spaces: Array<{
    id: string;
    title: string;
    masteredCount: number;
    totalNodes: number;
    reviewDueCount: number;
    hasCentroid: boolean;
  }>;
};

declare global {
  interface Window {
    __EPISTEMIC_CONSTELLATION_DEBUG__?: ConstellationDebugSnapshot;
  }
}

export type SpaceConstellationProps = {
  constellation: SpaceConstellationData;
  activeGraphId: string;
  theme: Theme;
  onEnterSpace: (graphId: string, options?: { selectNodeId?: string | null }) => void;
  onRenameSpace?: (
    graphId: string,
    updates: { title: string; description?: string },
  ) => Promise<unknown>;
  onDeleteSpace?: (graphId: string) => Promise<unknown>;
  onOpenNewSpace: () => void;
};

function getOrbRadius(totalNodes: number): number {
  return Math.min(27, Math.max(17, 14 + Math.sqrt(Math.max(1, totalNodes)) * 2.4));
}

export function SpaceConstellation({
  constellation,
  activeGraphId,
  theme,
  onEnterSpace,
  onRenameSpace,
  onDeleteSpace,
  onOpenNewSpace,
}: SpaceConstellationProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const fgRef = useRef<ForceGraphMethods<ForceSpaceNode, ForceSpaceLink> | undefined>(undefined);
  const [dimensions, setDimensions] = useState({ width: 900, height: 600 });
  const [focusedSpaceId, setFocusedSpaceId] = useState<string | null>(activeGraphId);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [isEditingMeta, setIsEditingMeta] = useState(false);
  const [editTitleDraft, setEditTitleDraft] = useState('');
  const [editDescDraft, setEditDescDraft] = useState('');
  const hoveredIdRef = useRef<string | null>(null);
  const lastClickRef = useRef<{ id: string; time: number } | null>(null);

  const palette = theme === 'dark' ? DARK_PALETTE : LIGHT_PALETTE;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setDimensions({
          width: Math.floor(rect.width),
          height: Math.floor(rect.height),
        });
      }
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Ensure focusedSpaceId always points to a valid space if spaces change
  useEffect(() => {
    setConfirmingDelete(false);
    setIsEditingMeta(false);
    if (focusedSpaceId && !constellation.nodes.some((n) => n.id === focusedSpaceId)) {
      setFocusedSpaceId(activeGraphId);
    }
  }, [activeGraphId, constellation.nodes, focusedSpaceId]);

  const graphData = useMemo<{ nodes: ForceSpaceNode[]; links: ForceSpaceLink[] }>(() => {
    const nodes: ForceSpaceNode[] = constellation.nodes.map((node) => ({ ...node }));
    const links: ForceSpaceLink[] = constellation.edges.map((edge) => ({ ...edge }));
    return { nodes, links };
  }, [constellation]);

  useEffect(() => {
    const fg = fgRef.current;
    if (!fg) return;

    const linkForce = fg.d3Force('link');
    if (linkForce && typeof linkForce.distance === 'function') {
      linkForce.distance((link: ForceSpaceLink) => {
        if (link.kind === 'explicit') {
          return link.relation === 'remediates' ? 115 : 135;
        }
        return Math.round(185 - Math.max(0, Math.min(1, link.weight)) * 65);
      });
    }

    const chargeForce = fg.d3Force('charge');
    if (chargeForce && typeof chargeForce.strength === 'function') {
      chargeForce.strength(-420);
    }

    const fitViewport = () => {
      const currentFg = fgRef.current;
      if (!currentFg) return;
      if (graphData.nodes.length <= 1) {
        const onlyNode = graphData.nodes[0];
        currentFg.centerAt(onlyNode?.x ?? 0, onlyNode?.y ?? 0, 260);
        currentFg.zoom(1.45, 260);
      } else {
        currentFg.zoomToFit(350, 88);
      }
    };

    fg.d3ReheatSimulation();
    const timer = window.setTimeout(fitViewport, 220);
    return () => window.clearTimeout(timer);
  }, [graphData]);

  useEffect(() => {
    window.__EPISTEMIC_CONSTELLATION_DEBUG__ = {
      spaceCount: constellation.nodes.length,
      explicitLinkCount: constellation.explicitLinkCount,
      semanticLinkCount: constellation.semanticLinkCount,
      activeGraphId,
      focusedSpaceId,
      theme,
      spaces: constellation.nodes.map((n) => ({
        id: n.id,
        title: n.title,
        masteredCount: n.masteredCount,
        totalNodes: n.totalNodes,
        reviewDueCount: n.reviewDueCount,
        hasCentroid: n.hasCentroid,
      })),
    };
    return () => {
      delete window.__EPISTEMIC_CONSTELLATION_DEBUG__;
    };
  }, [activeGraphId, constellation, focusedSpaceId, theme]);

  const drawNode = useCallback(
    (node: ForceSpaceNode, ctx: CanvasRenderingContext2D, globalScale: number) => {
      const x = node.x ?? 0;
      const y = node.y ?? 0;
      const r = getOrbRadius(node.totalNodes);
      const isFocused = node.id === focusedSpaceId;
      const isActive = node.id === activeGraphId;
      const isHovered = node.id === hoveredIdRef.current;

      // 1. Amber halo if any node inside this space has decayed FSRS retention
      const isFullyCharted = node.totalNodes > 0 && node.masteredCount >= node.totalNodes;
      if (node.reviewDueCount > 0) {
        ctx.beginPath();
        ctx.arc(x, y, r + 9, 0, Math.PI * 2);
        ctx.fillStyle = palette.reviewHalo;
        ctx.fill();
      } else if (isFullyCharted) {
        ctx.beginPath();
        ctx.arc(x, y, r + 8.5, 0, Math.PI * 2);
        ctx.fillStyle = palette.chartedCrestHalo;
        ctx.fill();
      }

      // 2. Active / Focused halo
      if (isFocused || isHovered) {
        ctx.beginPath();
        ctx.arc(x, y, r + 6.5, 0, Math.PI * 2);
        ctx.fillStyle = palette.selectedHalo;
        ctx.fill();
      } else if (isActive) {
        ctx.beginPath();
        ctx.arc(x, y, r + 5, 0, Math.PI * 2);
        ctx.fillStyle = palette.activeHalo;
        ctx.fill();
      }

      // 3. Orb fill (naive vs visited/mastered)
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      if (node.visitedCount === 0) {
        ctx.fillStyle = palette.orbFillNaive;
        ctx.fill();
        ctx.lineWidth = 1.6 / Math.sqrt(Math.max(0.5, globalScale));
        ctx.strokeStyle = palette.orbStrokeNaive;
        ctx.stroke();
      } else {
        ctx.fillStyle =
          node.masteryRatio >= 0.75 ? palette.orbFillMastered : palette.orbFillLearning;
        ctx.fill();
      }

      // 4. Mastery progress ring around perimeter
      const ringRadius = r + 2.6;
      const ringWidth = 2.6 / Math.sqrt(Math.max(0.6, globalScale));
      ctx.beginPath();
      ctx.arc(x, y, ringRadius, 0, Math.PI * 2);
      ctx.strokeStyle = palette.ringTrack;
      ctx.lineWidth = ringWidth;
      ctx.stroke();

      if (node.masteryRatio > 0) {
        const startAngle = -Math.PI / 2;
        const endAngle = startAngle + Math.PI * 2 * Math.min(1, node.masteryRatio);
        ctx.beginPath();
        ctx.arc(x, y, ringRadius, startAngle, endAngle);
        ctx.strokeStyle = palette.masteryArc;
        ctx.lineWidth = ringWidth;
        ctx.lineCap = 'round';
        ctx.stroke();
      }

      // 5. Inner compact readout (`4/12` or `NEW`)
      const innerFontSize = Math.max(7.5, Math.min(11, 9.5 / Math.sqrt(Math.max(0.6, globalScale))));
      ctx.font = `700 ${innerFontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = node.visitedCount === 0 ? palette.orbTextNaive : palette.orbTextSolid;
      const centerText =
        node.visitedCount === 0 ? 'NEW' : `${node.masteredCount}/${node.totalNodes}`;
      ctx.fillText(centerText, x, y);

      // 5b. Charted Space golden crest badge at 12 o'clock when 100% mastered
      if (isFullyCharted) {
        const crestR = 6.2;
        const crestY = y - r - 3;
        ctx.beginPath();
        ctx.arc(x, crestY, crestR, 0, Math.PI * 2);
        ctx.fillStyle = palette.chartedCrestFill;
        ctx.fill();
        ctx.font = '700 8px ui-sans-serif, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = palette.chartedCrestText;
        ctx.fillText('★', x, crestY + 0.3);
      }

      // 6. Title label pill below orb
      const labelFontSize = Math.max(9.5, 11.5 / Math.sqrt(Math.max(0.55, globalScale)));
      ctx.font = `600 ${labelFontSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
      const displayTitle =
        node.title.length > 34 ? `${node.title.slice(0, 32)}…` : node.title;
      const textWidth = ctx.measureText(displayTitle).width;
      const padX = 6;
      const padY = 3;
      const pillW = textWidth + padX * 2;
      const pillH = labelFontSize + padY * 2;
      const pillY = y + r + 8;

      ctx.fillStyle = palette.labelBg;
      ctx.beginPath();
      ctx.roundRect(x - pillW / 2, pillY, pillW, pillH, 5);
      ctx.fill();

      ctx.fillStyle = palette.labelText;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(displayTitle, x, pillY + pillH / 2);
    },
    [activeGraphId, focusedSpaceId, palette],
  );

  const paintNodeHitArea = useCallback(
    (node: ForceSpaceNode, color: string, ctx: CanvasRenderingContext2D) => {
      const r = getOrbRadius(node.totalNodes) + 7;
      ctx.beginPath();
      ctx.arc(node.x ?? 0, node.y ?? 0, r, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    },
    [],
  );

  const getLinkColor = useCallback(
    (link: ForceSpaceLink) => {
      if (link.kind === 'semantic') return palette.edgeSemantic;
      if (link.relation === 'remediates') return palette.edgeRemediates;
      if (link.relation === 'prerequisite') return palette.edgePrerequisite;
      return palette.edgeRelated;
    },
    [palette],
  );

  const getLinkDash = useCallback((link: ForceSpaceLink) => {
    return link.kind === 'semantic' ? DASH_SEMANTIC : DASH_NONE;
  }, []);

  const getLinkWidth = useCallback((link: ForceSpaceLink) => {
    if (link.kind === 'semantic') return 1.4;
    return link.relation === 'remediates' ? 2.4 : 1.9;
  }, []);

  const getLinkArrowLength = useCallback((link: ForceSpaceLink) => {
    return link.kind === 'explicit' && link.directed ? 6 : 0;
  }, []);

  const handleNodeClick = useCallback(
    (node: ForceSpaceNode) => {
      const now = Date.now();
      const prev = lastClickRef.current;
      lastClickRef.current = { id: node.id, time: now };

      // Double-click (or clicking an already focused orb rapidly) jumps straight into the space
      if (prev && prev.id === node.id && now - prev.time < 420) {
        onEnterSpace(node.id);
        return;
      }
      setFocusedSpaceId(node.id);
    },
    [onEnterSpace],
  );

  const focusedSpace = useMemo(
    () => constellation.nodes.find((n) => n.id === focusedSpaceId) ?? null,
    [constellation.nodes, focusedSpaceId],
  );

  const focusedSpaceEdges = useMemo(() => {
    if (!focusedSpace) return [];
    return constellation.edges.filter(
      (e) => e.source === focusedSpace.id || e.target === focusedSpace.id,
    );
  }, [constellation.edges, focusedSpace]);

  const titleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const n of constellation.nodes) {
      map.set(n.id, n.title);
    }
    return map;
  }, [constellation.nodes]);

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full overflow-hidden bg-slate-50 dark:bg-slate-950"
      aria-label="All Knowledge Spaces constellation view"
    >
      <ForceGraph2D
        ref={fgRef}
        width={dimensions.width}
        height={dimensions.height}
        graphData={graphData}
        backgroundColor={palette.background}
        nodeCanvasObject={drawNode}
        nodePointerAreaPaint={paintNodeHitArea}
        linkColor={getLinkColor}
        linkLineDash={getLinkDash}
        linkWidth={getLinkWidth}
        linkDirectionalArrowLength={getLinkArrowLength}
        linkDirectionalArrowRelPos={0.82}
        linkCurvature={0.08}
        cooldownTicks={120}
        onNodeClick={handleNodeClick}
        onNodeHover={(node) => {
          hoveredIdRef.current = node?.id ?? null;
          if (containerRef.current) {
            containerRef.current.style.cursor = node ? 'pointer' : 'grab';
          }
        }}
        onBackgroundClick={() => setFocusedSpaceId(null)}
      />

      {/* Top Constellation Toolbar */}
      <div className="pointer-events-none absolute top-3 right-3 left-3 z-10 flex items-center justify-between gap-2 sm:top-4 sm:right-4 sm:left-4">
        <div className="pointer-events-auto inline-flex min-w-0 items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/92 px-2.5 py-2 text-xs shadow-sm backdrop-blur-md sm:gap-2 sm:px-3 dark:border-slate-800/90 dark:bg-slate-900/90">
          <Orbit className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
          <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
            Constellation
          </span>
          <span className="text-slate-400 dark:text-slate-600">·</span>
          <span className="shrink-0 text-[11px] text-slate-600 dark:text-slate-300">
            {constellation.nodes.length} space{constellation.nodes.length === 1 ? '' : 's'}
            <span className="hidden sm:inline">
              {' '}· {constellation.explicitLinkCount} portal
              {constellation.explicitLinkCount === 1 ? '' : 's'} · {constellation.semanticLinkCount}{' '}
              semantic cluster{constellation.semanticLinkCount === 1 ? '' : 's'}
            </span>
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenNewSpace}
          className="pointer-events-auto inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-400"
        >
          <FolderPlus className="h-3.5 w-3.5" />
          <span>New Space</span>
        </button>
      </div>

      {/* Focused Space Preview Card */}
      {focusedSpace && (
        <aside
          aria-label="Focused knowledge space details"
          className="absolute right-4 bottom-16 left-4 z-20 mx-auto w-auto max-w-md rounded-2xl border border-slate-200/95 bg-white/96 p-4 shadow-xl backdrop-blur-md sm:right-auto sm:bottom-4 sm:left-4 sm:mx-0 sm:w-88 dark:border-slate-800 dark:bg-slate-900/95"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-200">
                  {AUDIENCE_BADGE[focusedSpace.defaultAudienceLevel]}
                </span>
                {focusedSpace.id === activeGraphId && (
                  <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200">
                    Active
                  </span>
                )}
                {focusedSpace.reviewDueCount > 0 && (
                  <span className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                    <AlertTriangle className="h-2.5 w-2.5" />
                    {focusedSpace.reviewDueCount} review due
                  </span>
                )}
              </div>
              <h3 className="mt-1.5 truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                {focusedSpace.title}
              </h3>
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              {onRenameSpace && !isEditingMeta && (
                <button
                  type="button"
                  onClick={() => {
                    setEditTitleDraft(focusedSpace.title);
                    setEditDescDraft(focusedSpace.description);
                    setIsEditingMeta(true);
                  }}
                  aria-label="Rename space"
                  title="Rename or edit description"
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-indigo-600 dark:hover:bg-slate-800 dark:hover:text-indigo-300"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setFocusedSpaceId(null)}
                aria-label="Dismiss space preview"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {isEditingMeta && onRenameSpace ? (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (!editTitleDraft.trim()) return;
                void onRenameSpace(focusedSpace.id, {
                  title: editTitleDraft.trim(),
                  description: editDescDraft,
                }).then(() => setIsEditingMeta(false));
              }}
              className="mt-2 space-y-1.5"
            >
              <input
                type="text"
                value={editTitleDraft}
                onChange={(event) => setEditTitleDraft(event.target.value)}
                required
                maxLength={120}
                aria-label="Space title"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-base text-slate-900 focus:border-indigo-500 focus:outline-none sm:text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <textarea
                rows={2}
                value={editDescDraft}
                onChange={(event) => setEditDescDraft(event.target.value)}
                maxLength={500}
                aria-label="Space description"
                placeholder="Short description (optional)"
                className="w-full resize-none rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-base text-slate-700 focus:border-indigo-500 focus:outline-none sm:text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
              />
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setIsEditingMeta(false)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!editTitleDraft.trim()}
                  className="rounded-lg bg-indigo-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  Save
                </button>
              </div>
            </form>
          ) : (
            focusedSpace.description && (
              <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {focusedSpace.description}
              </p>
            )
          )}

          <div className="mt-3">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-500 dark:text-slate-400">
                Mastery Progress ({focusedSpace.visitedCount}/{focusedSpace.totalNodes} visited)
              </span>
              <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                {focusedSpace.masteredCount}/{focusedSpace.totalNodes}
              </span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all"
                style={{ width: `${Math.round(focusedSpace.masteryRatio * 100)}%` }}
              />
            </div>
          </div>

          {focusedSpaceEdges.length > 0 && (
            <div className="mt-3 space-y-1 border-t border-slate-200/80 pt-2.5 dark:border-slate-800">
              <div className="text-[10px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                Connections
              </div>
              {focusedSpaceEdges.slice(0, 3).map((edge) => {
                const isSource = edge.source === focusedSpace.id;
                const peerId = isSource ? edge.target : edge.source;
                const peerTitle = titleById.get(peerId) ?? peerId;
                return (
                  <div
                    key={edge.id}
                    className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300"
                  >
                    <span className="flex min-w-0 items-center gap-1 truncate">
                      {edge.kind === 'explicit' ? (
                        <Link2 className="h-3 w-3 shrink-0 text-amber-600 dark:text-amber-400" />
                      ) : (
                        <Sparkles className="h-3 w-3 shrink-0 text-sky-500" />
                      )}
                      <span className="truncate">
                        {edge.kind === 'semantic'
                          ? `Similar to ${peerTitle} (${edge.similarity.toFixed(2)})`
                          : isSource
                            ? `${edge.relation === 'remediates' ? 'Foundations for' : edge.relation === 'prerequisite' ? 'Prerequisite for' : 'Related to'} ${peerTitle}`
                            : `Backed by ${peerTitle}`}
                      </span>
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          <div className="mt-3.5 space-y-2">
            <button
              type="button"
              onClick={() => onEnterSpace(focusedSpace.id)}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-400"
            >
              <span>Enter Space</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>

            {onDeleteSpace && constellation.nodes.length > 1 && (
              confirmingDelete ? (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] dark:border-rose-500/35 dark:bg-rose-950/40">
                  <span className="font-medium text-rose-800 dark:text-rose-200">
                    Remove this space?
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmingDelete(false);
                        void onDeleteSpace(focusedSpace.id);
                      }}
                      className="rounded-md bg-rose-600 px-2 py-0.5 font-semibold text-white hover:bg-rose-700"
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmingDelete(false)}
                      className="rounded-md border border-slate-300 bg-white px-2 py-0.5 font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmingDelete(true)}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-medium text-slate-600 transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400 dark:hover:border-rose-500/40 dark:hover:bg-rose-950/40 dark:hover:text-rose-300"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Remove Space</span>
                </button>
              )
            )}
          </div>
        </aside>
      )}

      {/* Compact Legend (hidden when preview card occupies bottom-left on narrow screens) */}
      {!focusedSpace && (
        <div className="pointer-events-none absolute bottom-4 left-4 z-10 hidden flex-wrap items-center gap-3 rounded-xl border border-slate-200/90 bg-white/90 px-3 py-2 text-[11px] text-slate-600 shadow-xs backdrop-blur-md sm:flex dark:border-slate-800/90 dark:bg-slate-900/85 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full border-2 border-emerald-500 bg-indigo-600" />
            Mastery Ring
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400/70 ring-2 ring-amber-500/40" />
            Review Due
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 bg-amber-600" />
            Foundations / Prereq Portal
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-sky-500" />
            Semantic Cluster (MiniLM)
          </span>
        </div>
      )}

      {/* Zoom Controls */}
      <div className="absolute right-4 bottom-4 z-10 flex items-center gap-1 rounded-xl border border-slate-200/90 bg-white/90 p-1 shadow-xs backdrop-blur-md dark:border-slate-800/90 dark:bg-slate-900/85">
        <button
          type="button"
          onClick={() => {
            const fg = fgRef.current;
            if (!fg) return;
            const currentZoom = fg.zoom();
            fg.zoom(currentZoom * 1.25, 220);
          }}
          aria-label="Zoom in constellation"
          className="rounded-lg p-1.5 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
        >
          <ZoomIn className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            const fg = fgRef.current;
            if (!fg) return;
            const currentZoom = fg.zoom();
            fg.zoom(currentZoom * 0.8, 220);
          }}
          aria-label="Zoom out constellation"
          className="rounded-lg p-1.5 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
        >
          <ZoomOut className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            const fg = fgRef.current;
            if (!fg) return;
            if (graphData.nodes.length <= 1) {
              const onlyNode = graphData.nodes[0];
              fg.centerAt(onlyNode?.x ?? 0, onlyNode?.y ?? 0, 260);
              fg.zoom(1.45, 260);
            } else {
              fg.zoomToFit(320, 88);
            }
          }}
          aria-label="Fit all spaces to viewport"
          className="rounded-lg p-1.5 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
        >
          <Maximize2 className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
