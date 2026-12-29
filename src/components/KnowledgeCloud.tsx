import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ForceGraph2D, {
  type ForceGraphMethods,
  type LinkObject,
  type NodeObject,
} from 'react-force-graph-2d';
import {
  Award,
  CloudFog,
  Eye,
  HelpCircle,
  Maximize2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  DomainMasteryStatus,
  EdgeRelation,
  FogVisibility,
  GamificationLevel,
  KnowledgeGraph,
  KnowledgeNode,
} from '../schema';
import {
  RADIAL_FRONTIER_OUTER_PX,
  RADIAL_SCAFFOLD_BOUNDARY_PX,
  computeEffectiveLinkDistancePx,
  computePrerequisiteEntryRoots,
  computeRadialTargetRadiusPx,
  type ComputedNodeMetrics,
  type NodeVisualCategory,
} from '../services/useAtlasState';
import type { Theme } from '../services/theme';

type CloudNode = KnowledgeNode & {
  metrics: ComputedNodeMetrics;
};

type CloudLink = {
  source: string;
  target: string;
  relation: EdgeRelation;
  weight: number;
};

type ForceCloudNode = NodeObject<CloudNode>;
type ForceCloudLink = LinkObject<CloudNode, CloudLink>;

type CanvasPalette = {
  background: string;
  linkDefault: string;
  linkAnalogous: string;
  linkPrerequisite: string;
  linkPrerequisiteArrow: string;
  linkFogged: string;
  masteredFill: string;
  masteredRing: string;
  learningFill: string;
  learningRing: string;
  reviewFill: string;
  reviewRing: string;
  reviewHalo: string;
  scaffoldFill: string;
  scaffoldStroke: string;
  frontierFill: string;
  frontierStroke: string;
  entryRootRing: string;
  entryRootBadgeBg: string;
  entryRootBadgeText: string;
  fogHalo: string;
  fogFill: string;
  fogStroke: string;
  fogLabelBg: string;
  fogLabelText: string;
  chartedCrestFill: string;
  chartedCrestStroke: string;
  rippleMastery: string;
  rippleProgress: string;
  ringTrack: string;
  selectedHalo: string;
  labelBg: string;
  labelText: string;
  labelMutedText: string;
  scaffoldBoundaryRing: string;
  frontierBoundaryRing: string;
  centerOfMassDot: string;
};

const LIGHT_PALETTE: CanvasPalette = {
  background: '#f8fafc',
  linkDefault: 'rgba(100, 116, 139, 0.26)',
  linkAnalogous: 'rgba(139, 92, 246, 0.42)',
  linkPrerequisite: 'rgba(79, 70, 229, 0.65)',
  linkPrerequisiteArrow: '#4f46e5',
  linkFogged: 'rgba(148, 163, 184, 0.12)',
  masteredFill: '#4f46e5',
  masteredRing: '#10b981',
  learningFill: '#6366f1',
  learningRing: '#3b82f6',
  reviewFill: '#d97706',
  reviewRing: '#f59e0b',
  reviewHalo: 'rgba(245, 158, 11, 0.32)',
  scaffoldFill: 'rgba(14, 165, 233, 0.14)',
  scaffoldStroke: '#0284c7',
  frontierFill: 'rgba(148, 163, 184, 0.14)',
  frontierStroke: '#64748b',
  entryRootRing: 'rgba(13, 148, 136, 0.72)',
  entryRootBadgeBg: 'rgba(13, 148, 136, 0.92)',
  entryRootBadgeText: '#ffffff',
  fogHalo: 'rgba(148, 163, 184, 0.22)',
  fogFill: 'rgba(203, 213, 225, 0.42)',
  fogStroke: 'rgba(100, 116, 139, 0.36)',
  fogLabelBg: 'rgba(241, 245, 249, 0.78)',
  fogLabelText: '#94a3b8',
  chartedCrestFill: '#f59e0b',
  chartedCrestStroke: '#ffffff',
  rippleMastery: '#10b981',
  rippleProgress: '#6366f1',
  ringTrack: 'rgba(148, 163, 184, 0.35)',
  selectedHalo: 'rgba(79, 70, 229, 0.28)',
  labelBg: 'rgba(255, 255, 255, 0.88)',
  labelText: '#0f172a',
  labelMutedText: '#475569',
  scaffoldBoundaryRing: 'rgba(2, 132, 199, 0.18)',
  frontierBoundaryRing: 'rgba(100, 116, 139, 0.14)',
  centerOfMassDot: 'rgba(79, 70, 229, 0.28)',
};

const DARK_PALETTE: CanvasPalette = {
  background: '#020617',
  linkDefault: 'rgba(148, 163, 184, 0.22)',
  linkAnalogous: 'rgba(167, 139, 250, 0.42)',
  linkPrerequisite: 'rgba(129, 140, 248, 0.72)',
  linkPrerequisiteArrow: '#a5b4fc',
  linkFogged: 'rgba(100, 116, 139, 0.12)',
  masteredFill: '#6366f1',
  masteredRing: '#34d399',
  learningFill: '#818cf8',
  learningRing: '#60a5fa',
  reviewFill: '#f59e0b',
  reviewRing: '#fbbf24',
  reviewHalo: 'rgba(251, 191, 36, 0.34)',
  scaffoldFill: 'rgba(56, 189, 248, 0.14)',
  scaffoldStroke: '#38bdf8',
  frontierFill: 'rgba(148, 163, 184, 0.10)',
  frontierStroke: '#94a3b8',
  entryRootRing: 'rgba(45, 212, 191, 0.78)',
  entryRootBadgeBg: 'rgba(20, 184, 166, 0.92)',
  entryRootBadgeText: '#020617',
  fogHalo: 'rgba(51, 65, 85, 0.36)',
  fogFill: 'rgba(30, 41, 59, 0.56)',
  fogStroke: 'rgba(100, 116, 139, 0.36)',
  fogLabelBg: 'rgba(15, 23, 42, 0.74)',
  fogLabelText: '#64748b',
  chartedCrestFill: '#fbbf24',
  chartedCrestStroke: '#020617',
  rippleMastery: '#34d399',
  rippleProgress: '#818cf8',
  ringTrack: 'rgba(71, 85, 105, 0.55)',
  selectedHalo: 'rgba(129, 140, 248, 0.36)',
  labelBg: 'rgba(15, 23, 42, 0.84)',
  labelText: '#f1f5f9',
  labelMutedText: '#cbd5e1',
  scaffoldBoundaryRing: 'rgba(56, 189, 248, 0.18)',
  frontierBoundaryRing: 'rgba(148, 163, 184, 0.14)',
  centerOfMassDot: 'rgba(129, 140, 248, 0.35)',
};

// Pre-allocated dash arrays so canvas callbacks remain allocation-free inside animation frames.
const DASH_SCAFFOLD: number[] = [3, 2.5];
const DASH_FRONTIER: number[] = [2, 3];
const DASH_ENTRY_ROOT: number[] = [3.5, 2];
const DASH_FOG: number[] = [1.5, 3];
const DASH_NONE: number[] = [];
const DASH_BOUNDARY_RING: number[] = [6, 6];
const LINK_DASH_ANALOGOUS: number[] = [4, 3];

type MasteryRipple = {
  nodeId: string;
  startedAt: number;
  durationMs: number;
  isMasteryUnlock: boolean;
};

export type EpistemicDebugSnapshot = {
  graphId: string;
  theme: Theme;
  nodeCount: number;
  edgeCount: number;
  selectedNodeId: string | null;
  fogOfWarEnabled: boolean;
  foggedCount: number;
  entryRootIds: string[];
  prerequisiteEdgeCount: number;
  categories: Record<NodeVisualCategory, number>;
  nodes: Array<{
    id: string;
    label: string;
    status: KnowledgeNode['status'];
    visualCategory: NodeVisualCategory;
    fogVisibility: FogVisibility;
    isEntryRoot: boolean;
    score: number;
    retentionProbability: number;
    needsReview: boolean;
    semanticDistance: number;
    recommendedMode: ComputedNodeMetrics['recommendedMode'];
    x: number | null;
    y: number | null;
  }>;
  selectNodeById: (id: string | null) => void;
};

declare global {
  interface Window {
    __EPISTEMIC_DEBUG__?: EpistemicDebugSnapshot;
  }
}

export type KnowledgeCloudProps = {
  graph: KnowledgeGraph;
  nodeMetrics: Map<string, ComputedNodeMetrics>;
  theme: Theme;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string | null) => void;
  fogOfWarEnabled?: boolean;
  fogVisibilityByNodeId?: Record<string, FogVisibility>;
  onToggleFogOfWar?: (enabled: boolean) => void;
  domainMastery?: readonly DomainMasteryStatus[];
  gamificationLevel?: GamificationLevel;
};

export function KnowledgeCloud({
  graph,
  nodeMetrics,
  theme,
  selectedNodeId,
  onSelectNode,
  fogOfWarEnabled = false,
  fogVisibilityByNodeId,
  onToggleFogOfWar,
  domainMastery,
  gamificationLevel = 'subtle',
}: KnowledgeCloudProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const fgRef = useRef<ForceGraphMethods<ForceCloudNode, ForceCloudLink> | undefined>(undefined);
  const [dimensions, setDimensions] = useState<{ width: number; height: number }>({
    width: 900,
    height: 600,
  });
  const [isMobileLegendOpen, setIsMobileLegendOpen] = useState(false);
  const isCoarsePointerRef = useRef<boolean>(false);

  useEffect(() => {
    try {
      isCoarsePointerRef.current = Boolean(window.matchMedia?.('(pointer: coarse)').matches);
    } catch {
      isCoarsePointerRef.current = false;
    }
  }, []);
  const hoveredIdRef = useRef<string | null>(null);
  const positionCacheRef = useRef<Map<string, { x: number; y: number }>>(new Map());
  const lastGraphIdRef = useRef<string>(graph.id);
  const latestGraphRef = useRef<KnowledgeGraph>(graph);
  latestGraphRef.current = graph;
  const nodeByIdRef = useRef<Map<string, KnowledgeNode>>(new Map());
  const nodeMetricsRef = useRef<Map<string, ComputedNodeMetrics>>(nodeMetrics);
  nodeMetricsRef.current = nodeMetrics;
  const ripplesRef = useRef<MasteryRipple[]>([]);
  const prevNodeStateRef = useRef<{
    graphId: string;
    scores: Map<string, { score: number; mastered: boolean }>;
  }>({ graphId: graph.id, scores: new Map() });

  const palette = theme === 'dark' ? DARK_PALETTE : LIGHT_PALETTE;
  const fogActive = fogOfWarEnabled && gamificationLevel !== 'off';

  const entryRootIds = useMemo(() => computePrerequisiteEntryRoots(graph), [graph]);
  const visitedCount = useMemo(
    () => graph.nodes.filter((n) => n.status === 'VISITED').length,
    [graph.nodes],
  );
  const hasPrerequisiteEdges = useMemo(
    () => graph.edges.some((e) => e.relation === 'prerequisite'),
    [graph.edges],
  );
  const chartedDomains = useMemo(
    () => (domainMastery ?? []).filter((d) => d.isCharted),
    [domainMastery],
  );
  const chartedDomainSet = useMemo(
    () => new Set(chartedDomains.map((d) => d.domain)),
    [chartedDomains],
  );
  const potentialFoggedCount = useMemo(() => {
    if (!fogVisibilityByNodeId) return 0;
    let count = 0;
    for (const node of graph.nodes) {
      if (fogVisibilityByNodeId[node.id] === 'fogged') count += 1;
    }
    return count;
  }, [fogVisibilityByNodeId, graph.nodes]);

  // Detect live proficiency jumps / mastery unlocks on the active graph and enqueue
  // lightweight allocation-free canvas ripples.
  useEffect(() => {
    const prev = prevNodeStateRef.current;
    if (prev.graphId !== graph.id) {
      const nextScores = new Map<string, { score: number; mastered: boolean }>();
      for (const n of graph.nodes) {
        nextScores.set(n.id, {
          score: n.proficiency.score,
          mastered: nodeMetrics.get(n.id)?.visualCategory === 'VISITED_MASTERED',
        });
      }
      prevNodeStateRef.current = { graphId: graph.id, scores: nextScores };
      ripplesRef.current = [];
      return;
    }

    const now = performance.now();
    for (const n of graph.nodes) {
      const isMasteredNow = nodeMetrics.get(n.id)?.visualCategory === 'VISITED_MASTERED';
      const prior = prev.scores.get(n.id);
      if (prior && gamificationLevel !== 'off') {
        const crossedMastery = !prior.mastered && isMasteredNow;
        const roseMeaningfully = n.proficiency.score - prior.score >= 0.04;
        if (crossedMastery || roseMeaningfully) {
          ripplesRef.current.push({
            nodeId: n.id,
            startedAt: now,
            durationMs: crossedMastery ? 1700 : 1150,
            isMasteryUnlock: crossedMastery,
          });
        }
      }
      prev.scores.set(n.id, { score: n.proficiency.score, mastered: isMasteredNow });
    }
  }, [gamificationLevel, graph.id, graph.nodes, nodeMetrics]);

  const nodeById = useMemo<Map<string, KnowledgeNode>>(() => {
    const map = new Map<string, KnowledgeNode>();
    for (const node of graph.nodes) {
      map.set(node.id, node);
    }
    nodeByIdRef.current = map;
    return map;
  }, [graph.nodes]);

  // Only rebuild ForceGraph2D's `graphData` when the graph identity or topology
  // (node IDs / edge structure) changes. Session completions update proficiency/metrics
  // in place without restarting the force simulation or shifting the camera.
  const topologyKey = useMemo(() => {
    const nodeKey = graph.nodes.map((n) => n.id).join(',');
    const edgeKey = graph.edges
      .map((e) => `${e.source}->${e.target}:${e.relation}:${e.weight}`)
      .join(',');
    return `${graph.id}|${nodeKey}|${edgeKey}`;
  }, [graph.edges, graph.id, graph.nodes]);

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

  const graphData = useMemo<{ nodes: ForceCloudNode[]; links: ForceCloudLink[] }>(() => {
    const currentGraph = latestGraphRef.current;
    if (lastGraphIdRef.current !== currentGraph.id) {
      positionCacheRef.current.clear();
      lastGraphIdRef.current = currentGraph.id;
    }

    const nodes: ForceCloudNode[] = currentGraph.nodes.map((node) => {
      const metrics: ComputedNodeMetrics = {
        nodeId: node.id,
        retentionProbability: 0,
        needsReview: false,
        semanticDistance: 1,
        recommendedMode: 'FRONTIER',
        visualCategory: 'UNVISITED_FRONTIER',
        anchorNodes: [],
      };
      const cachedPos = positionCacheRef.current.get(node.id);
      return {
        ...node,
        metrics,
        ...(cachedPos ? { x: cachedPos.x, y: cachedPos.y } : {}),
      };
    });

    const links: ForceCloudLink[] = currentGraph.edges.map((edge) => ({
      source: edge.source,
      target: edge.target,
      relation: edge.relation,
      weight: edge.weight,
    }));

    return { nodes, links };
    // Intentionally keyed by `topologyKey` so proficiency-only updates do not rebuild graphData.
  }, [topologyKey]);

  // Configure link force distances, charge repulsion, and radial semantic-distance projection
  // around the visited center of mass (0, 0) when graph topology changes.
  useEffect(() => {
    const fg = fgRef.current;
    if (!fg) return;

    const linkForce = fg.d3Force('link');
    if (linkForce && typeof linkForce.distance === 'function') {
      linkForce.distance((link: ForceCloudLink) => {
        const rawSrc = link.source as unknown;
        const rawTgt = link.target as unknown;
        const srcId =
          typeof rawSrc === 'string'
            ? rawSrc
            : typeof rawSrc === 'object' && rawSrc !== null && 'id' in rawSrc
              ? String((rawSrc as { id: unknown }).id)
              : undefined;
        const tgtId =
          typeof rawTgt === 'string'
            ? rawTgt
            : typeof rawTgt === 'object' && rawTgt !== null && 'id' in rawTgt
              ? String((rawTgt as { id: unknown }).id)
              : undefined;
        const srcNode = srcId ? nodeByIdRef.current.get(srcId) : undefined;
        const tgtNode = tgtId ? nodeByIdRef.current.get(tgtId) : undefined;
        return computeEffectiveLinkDistancePx(link.weight ?? 0.5, srcNode, tgtNode);
      });
    }
    const chargeForce = fg.d3Force('charge');
    if (chargeForce && typeof chargeForce.strength === 'function') {
      chargeForce.strength(-240);
    }

    // Custom radial force projecting mastered nodes toward the core (0,0) and unvisited
    // nodes outward to their semantic-distance shell without per-frame heap allocations.
    let simNodes: ForceCloudNode[] = [];
    const semanticRadialForce = (alpha: number) => {
      const strength = 0.16 * alpha;
      for (let i = 0; i < simNodes.length; i += 1) {
        const simNode = simNodes[i]!;
        const liveNode = nodeByIdRef.current.get(simNode.id) ?? simNode;
        const liveMetrics = nodeMetricsRef.current.get(simNode.id) ?? simNode.metrics;
        const targetR = computeRadialTargetRadiusPx(liveNode, liveMetrics);

        const nx = simNode.x ?? 0;
        const ny = simNode.y ?? 0;
        const currentR = Math.hypot(nx, ny);
        if (currentR < 0.001) {
          const angle = ((i * 137.508) % 360) * (Math.PI / 180);
          simNode.vx = (simNode.vx ?? 0) + Math.cos(angle) * targetR * strength;
          simNode.vy = (simNode.vy ?? 0) + Math.sin(angle) * targetR * strength;
        } else {
          const delta = (targetR - currentR) * strength;
          simNode.vx = (simNode.vx ?? 0) + (nx / currentR) * delta;
          simNode.vy = (simNode.vy ?? 0) + (ny / currentR) * delta;
        }
      }
    };
    (semanticRadialForce as unknown as { initialize: (nodes: ForceCloudNode[]) => void }).initialize =
      (nodes: ForceCloudNode[]) => {
        simNodes = nodes;
      };

    fg.d3Force('semanticRadial', semanticRadialForce as never);
    fg.d3ReheatSimulation();
  }, [graphData]);

  // Auto-fit camera ONLY on initial load or when switching to a different graph/profile,
  // never when completing a session or updating nodes on the current graph.
  useEffect(() => {
    const fg = fgRef.current;
    if (!fg) return;

    const fitTimer = window.setTimeout(() => {
      fg.zoomToFit(450, 110);
    }, 320);
    return () => window.clearTimeout(fitTimer);
  }, [graph.id]);

  // Expose debug state hook for canvas verification (AGENTS.md Section 6.4).
  useEffect(() => {
    const syncDebug = () => {
      const categories: Record<NodeVisualCategory, number> = {
        VISITED_MASTERED: 0,
        VISITED_LEARNING: 0,
        VISITED_REVIEW_DUE: 0,
        UNVISITED_SCAFFOLD: 0,
        UNVISITED_FRONTIER: 0,
      };

      const debugNodes = graphData.nodes.map((node) => {
        const liveNode = nodeById.get(node.id) ?? node;
        const liveMetrics = nodeMetrics.get(node.id) ?? node.metrics;
        const fogVis: FogVisibility =
          fogVisibilityByNodeId?.[liveNode.id] ??
          (liveNode.status === 'VISITED' ? 'illuminated' : 'visible');
        categories[liveMetrics.visualCategory] += 1;
        return {
          id: liveNode.id,
          label: liveNode.label,
          status: liveNode.status,
          visualCategory: liveMetrics.visualCategory,
          fogVisibility: fogVis,
          isEntryRoot: entryRootIds.has(liveNode.id),
          score: liveNode.proficiency.score,
          retentionProbability: liveMetrics.retentionProbability,
          needsReview: liveMetrics.needsReview,
          semanticDistance: liveMetrics.semanticDistance,
          recommendedMode: liveMetrics.recommendedMode,
          x: typeof node.x === 'number' ? Math.round(node.x) : null,
          y: typeof node.y === 'number' ? Math.round(node.y) : null,
        };
      });

      const foggedCount = fogActive
        ? debugNodes.filter((n) => n.fogVisibility === 'fogged').length
        : 0;

      window.__EPISTEMIC_DEBUG__ = {
        graphId: graph.id,
        theme,
        nodeCount: graphData.nodes.length,
        edgeCount: graphData.links.length,
        selectedNodeId,
        fogOfWarEnabled: fogActive,
        foggedCount,
        entryRootIds: Array.from(entryRootIds),
        prerequisiteEdgeCount: graphData.links.filter((l) => l.relation === 'prerequisite').length,
        categories,
        nodes: debugNodes,
        selectNodeById: onSelectNode,
      };
    };

    syncDebug();
    const timer = window.setTimeout(syncDebug, 600);
    return () => window.clearTimeout(timer);
  }, [
    entryRootIds,
    fogActive,
    fogVisibilityByNodeId,
    graph.id,
    graphData,
    nodeById,
    nodeMetrics,
    onSelectNode,
    selectedNodeId,
    theme,
  ]);

  const drawNode = useCallback(
    (node: ForceCloudNode, ctx: CanvasRenderingContext2D, globalScale: number) => {
      const x = node.x ?? 0;
      const y = node.y ?? 0;
      const liveNode = nodeById.get(node.id) ?? node;
      const liveMetrics = nodeMetrics.get(node.id) ?? node.metrics;
      const category = liveMetrics.visualCategory;
      const isSelected = liveNode.id === selectedNodeId;
      const isHovered = liveNode.id === hoveredIdRef.current;
      const fogVis: FogVisibility =
        fogVisibilityByNodeId?.[liveNode.id] ??
        (liveNode.status === 'VISITED' ? 'illuminated' : 'visible');
      const isFogged = fogActive && fogVis === 'fogged';
      const isEntryRoot = liveNode.status === 'UNVISITED' && entryRootIds.has(liveNode.id);

      const baseRadius =
        liveNode.status === 'VISITED'
          ? 7.5 + liveNode.proficiency.score * 4.5
          : category === 'UNVISITED_SCAFFOLD'
            ? 8
            : isEntryRoot
              ? 7.8
              : 6.5;

      // 0. Live Mastery Ripple pulse (allocation-free)
      const ripples = ripplesRef.current;
      if (ripples.length > 0) {
        const now = performance.now();
        for (let i = 0; i < ripples.length; i += 1) {
          const r = ripples[i]!;
          if (r.nodeId !== liveNode.id) continue;
          const elapsed = now - r.startedAt;
          if (elapsed < 0 || elapsed >= r.durationMs) continue;
          const t = elapsed / r.durationMs;
          const eased = 1 - Math.pow(1 - t, 3);
          const ringRadius = baseRadius + 4 + eased * (r.isMasteryUnlock ? 34 : 22);
          ctx.save();
          ctx.globalAlpha = Math.max(0, (1 - t) * 0.78);
          ctx.beginPath();
          ctx.arc(x, y, ringRadius, 0, Math.PI * 2, false);
          ctx.lineWidth = (r.isMasteryUnlock ? 2.8 : 2) / Math.max(globalScale, 0.55);
          ctx.strokeStyle = r.isMasteryUnlock ? palette.rippleMastery : palette.rippleProgress;
          ctx.stroke();
          if (r.isMasteryUnlock && t > 0.14) {
            const t2 = Math.min(1, (t - 0.14) / 0.86);
            const eased2 = 1 - Math.pow(1 - t2, 3);
            ctx.globalAlpha = Math.max(0, (1 - t2) * 0.45);
            ctx.beginPath();
            ctx.arc(x, y, baseRadius + 4 + eased2 * 24, 0, Math.PI * 2, false);
            ctx.lineWidth = 1.6 / Math.max(globalScale, 0.55);
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      // 1. Selected / hovered focus halo
      if (isSelected || isHovered) {
        ctx.beginPath();
        ctx.arc(x, y, baseRadius + 6.5, 0, Math.PI * 2, false);
        ctx.fillStyle = palette.selectedHalo;
        ctx.fill();
      }

      // 2. Fogged uncharted node rendering (mysterious veil; reveals label on hover/select)
      if (isFogged) {
        ctx.beginPath();
        ctx.arc(x, y, baseRadius + 6, 0, Math.PI * 2, false);
        ctx.fillStyle = palette.fogHalo;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(x, y, baseRadius, 0, Math.PI * 2, false);
        ctx.fillStyle = palette.fogFill;
        ctx.fill();

        ctx.setLineDash(DASH_FOG);
        ctx.lineWidth = 1.3;
        ctx.strokeStyle = palette.fogStroke;
        ctx.stroke();
        ctx.setLineDash(DASH_NONE);

        const fontSize = Math.max(9.5, Math.min(12.5, 11.5 / Math.sqrt(Math.max(globalScale, 0.45))));
        ctx.font = `${isSelected || isHovered ? '600' : '500'} ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
        const label = isSelected || isHovered ? liveNode.label : '???';
        const textWidth = ctx.measureText(label).width;
        const padX = 4.5;
        const padY = 2;
        const boxW = textWidth + padX * 2;
        const boxH = fontSize + padY * 2;
        const labelY = y + baseRadius + 5.5;

        ctx.fillStyle = isSelected || isHovered ? palette.labelBg : palette.fogLabelBg;
        ctx.fillRect(x - boxW / 2, labelY, boxW, boxH);

        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillStyle = isSelected || isHovered ? palette.labelMutedText : palette.fogLabelText;
        ctx.fillText(label, x, labelY + padY);
        return;
      }

      // 3. Decayed retention amber halo (REVIEW due)
      if (category === 'VISITED_REVIEW_DUE') {
        ctx.beginPath();
        ctx.arc(x, y, baseRadius + 5.2, 0, Math.PI * 2, false);
        ctx.fillStyle = palette.reviewHalo;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(x, y, baseRadius + 5.2, 0, Math.PI * 2, false);
        ctx.lineWidth = 1.4 / Math.max(globalScale, 0.6);
        ctx.strokeStyle = palette.reviewRing;
        ctx.stroke();
      }

      // 4. Foundational Prerequisite Entry-Point ring (helps new learners know where to begin)
      if (isEntryRoot) {
        ctx.beginPath();
        ctx.arc(x, y, baseRadius + 4, 0, Math.PI * 2, false);
        ctx.setLineDash(DASH_ENTRY_ROOT);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = palette.entryRootRing;
        ctx.stroke();
        ctx.setLineDash(DASH_NONE);
      }

      // 5. Node core & visual state encoding
      if (liveNode.status === 'VISITED') {
        // Core fill
        ctx.beginPath();
        ctx.arc(x, y, baseRadius - 1.6, 0, Math.PI * 2, false);
        ctx.fillStyle =
          category === 'VISITED_REVIEW_DUE'
            ? palette.reviewFill
            : category === 'VISITED_MASTERED'
              ? palette.masteredFill
              : palette.learningFill;
        ctx.fill();

        // Outer proficiency ring track
        ctx.beginPath();
        ctx.arc(x, y, baseRadius + 1.2, 0, Math.PI * 2, false);
        ctx.lineWidth = 2.2;
        ctx.strokeStyle = palette.ringTrack;
        ctx.stroke();

        // Solid proficiency progress arc (starts at 12 o'clock)
        const startAngle = -Math.PI / 2;
        const endAngle = startAngle + Math.PI * 2 * Math.max(0.05, liveNode.proficiency.score);
        ctx.beginPath();
        ctx.arc(x, y, baseRadius + 1.2, startAngle, endAngle, false);
        ctx.lineWidth = 2.6;
        ctx.strokeStyle =
          category === 'VISITED_REVIEW_DUE'
            ? palette.reviewRing
            : category === 'VISITED_MASTERED'
              ? palette.masteredRing
              : palette.learningRing;
        ctx.stroke();

        // Charted Domain miniature crest accent on mastered nodes in a 100%-charted domain
        if (
          gamificationLevel !== 'off' &&
          category === 'VISITED_MASTERED' &&
          liveNode.domain &&
          chartedDomainSet.has(liveNode.domain.trim())
        ) {
          const crestX = x + (baseRadius + 1.4) * 0.72;
          const crestY = y - (baseRadius + 1.4) * 0.72;
          ctx.beginPath();
          ctx.arc(crestX, crestY, 2.7, 0, Math.PI * 2, false);
          ctx.fillStyle = palette.chartedCrestFill;
          ctx.fill();
          ctx.lineWidth = 1;
          ctx.strokeStyle = palette.chartedCrestStroke;
          ctx.stroke();
        }
      } else {
        // UNVISITED ghost node: translucent fill + dashed border
        ctx.beginPath();
        ctx.arc(x, y, baseRadius, 0, Math.PI * 2, false);
        ctx.fillStyle =
          category === 'UNVISITED_SCAFFOLD' ? palette.scaffoldFill : palette.frontierFill;
        ctx.fill();

        ctx.setLineDash(category === 'UNVISITED_SCAFFOLD' ? DASH_SCAFFOLD : DASH_FRONTIER);
        ctx.lineWidth = 1.6;
        ctx.strokeStyle =
          category === 'UNVISITED_SCAFFOLD' ? palette.scaffoldStroke : palette.frontierStroke;
        ctx.stroke();
        ctx.setLineDash(DASH_NONE);

        // Compact "START" micro-pill above foundational entry roots on fresh/early spaces
        if (isEntryRoot && visitedCount < 2) {
          const tagFont = Math.max(7, Math.min(9.5, 8.5 / Math.sqrt(Math.max(globalScale, 0.5))));
          ctx.font = `700 ${tagFont}px ui-sans-serif, system-ui, sans-serif`;
          const tagText = 'START';
          const tagW = ctx.measureText(tagText).width + 7;
          const tagH = tagFont + 3.5;
          const tagY = y - baseRadius - 6 - tagH;
          ctx.fillStyle = palette.entryRootBadgeBg;
          ctx.beginPath();
          ctx.roundRect(x - tagW / 2, tagY, tagW, tagH, 3);
          ctx.fill();
          ctx.fillStyle = palette.entryRootBadgeText;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(tagText, x, tagY + tagH / 2);
        }
      }

      // 6. Label pill below node
      const fontSize = Math.max(10, Math.min(13, 12 / Math.sqrt(Math.max(globalScale, 0.45))));
      ctx.font = `${isSelected ? '600' : '500'} ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
      const label = liveNode.label;
      const textWidth = ctx.measureText(label).width;
      const padX = 4;
      const padY = 2;
      const boxW = textWidth + padX * 2;
      const boxH = fontSize + padY * 2;
      const labelY = y + baseRadius + 5.5;

      ctx.fillStyle = palette.labelBg;
      ctx.fillRect(x - boxW / 2, labelY, boxW, boxH);

      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = liveNode.status === 'VISITED' ? palette.labelText : palette.labelMutedText;
      ctx.fillText(label, x, labelY + padY);
    },
    [
      chartedDomainSet,
      entryRootIds,
      fogActive,
      fogVisibilityByNodeId,
      gamificationLevel,
      nodeById,
      nodeMetrics,
      palette,
      selectedNodeId,
      visitedCount,
    ],
  );

  const pruneExpiredRipples = useCallback(() => {
    const ripples = ripplesRef.current;
    if (ripples.length === 0) return;
    const now = performance.now();
    let writeIdx = 0;
    for (let i = 0; i < ripples.length; i += 1) {
      const r = ripples[i]!;
      if (now - r.startedAt < r.durationMs) {
        ripples[writeIdx] = r;
        writeIdx += 1;
      }
    }
    ripples.length = writeIdx;
  }, []);

  const isLinkBothFogged = useCallback(
    (link: ForceCloudLink): boolean => {
      if (!fogActive || !fogVisibilityByNodeId) return false;
      const rawSrc = link.source as unknown;
      const rawTgt = link.target as unknown;
      const srcId =
        typeof rawSrc === 'string'
          ? rawSrc
          : typeof rawSrc === 'object' && rawSrc !== null && 'id' in rawSrc
            ? String((rawSrc as { id: unknown }).id)
            : '';
      const tgtId =
        typeof rawTgt === 'string'
          ? rawTgt
          : typeof rawTgt === 'object' && rawTgt !== null && 'id' in rawTgt
            ? String((rawTgt as { id: unknown }).id)
            : '';
      return (
        fogVisibilityByNodeId[srcId] === 'fogged' && fogVisibilityByNodeId[tgtId] === 'fogged'
      );
    },
    [fogActive, fogVisibilityByNodeId],
  );

  const drawSemanticBackdrop = useCallback(
    (ctx: CanvasRenderingContext2D, globalScale: number) => {
      const invScale = 1 / Math.max(globalScale, 0.5);

      // Subtle visited center-of-mass anchor dot at (0, 0)
      ctx.beginPath();
      ctx.arc(0, 0, 3.2 * invScale, 0, Math.PI * 2, false);
      ctx.fillStyle = palette.centerOfMassDot;
      ctx.fill();

      // Inner Scaffold Boundary ring (semantic distance < 0.35)
      ctx.beginPath();
      ctx.arc(0, 0, RADIAL_SCAFFOLD_BOUNDARY_PX, 0, Math.PI * 2, false);
      ctx.setLineDash(DASH_BOUNDARY_RING);
      ctx.lineWidth = 1.1 * invScale;
      ctx.strokeStyle = palette.scaffoldBoundaryRing;
      ctx.stroke();

      // Outer Frontier ring
      ctx.beginPath();
      ctx.arc(0, 0, RADIAL_FRONTIER_OUTER_PX, 0, Math.PI * 2, false);
      ctx.strokeStyle = palette.frontierBoundaryRing;
      ctx.stroke();
      ctx.setLineDash(DASH_NONE);

      // Faint ring labels at 12 o'clock
      const labelFontSize = Math.max(8, Math.min(11, 10 / Math.sqrt(Math.max(globalScale, 0.5))));
      ctx.font = `500 ${labelFontSize}px ui-sans-serif, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = palette.scaffoldBoundaryRing;
      ctx.fillText('SCAFFOLD BOUNDARY', 0, -RADIAL_SCAFFOLD_BOUNDARY_PX - 4);
      ctx.fillStyle = palette.frontierBoundaryRing;
      ctx.fillText('FRONTIER TERRITORY', 0, -RADIAL_FRONTIER_OUTER_PX - 4);
    },
    [palette],
  );

  const paintPointerArea = useCallback(
    (node: ForceCloudNode, paintColor: string, ctx: CanvasRenderingContext2D) => {
      const x = node.x ?? 0;
      const y = node.y ?? 0;
      const liveNode = nodeById.get(node.id) ?? node;
      const touchBoost = isCoarsePointerRef.current ? 6 : 0;
      const hitRadius = (liveNode.status === 'VISITED' ? 16 : 13) + touchBoost;
      ctx.beginPath();
      ctx.arc(x, y, hitRadius, 0, Math.PI * 2, false);
      ctx.fillStyle = paintColor;
      ctx.fill();
    },
    [nodeById],
  );

  const handleZoomIn = () => {
    const fg = fgRef.current;
    if (!fg) return;
    fg.zoom(fg.zoom() * 1.3, 250);
  };

  const handleZoomOut = () => {
    const fg = fgRef.current;
    if (!fg) return;
    fg.zoom(fg.zoom() / 1.3, 250);
  };

  const handleFitView = () => {
    fgRef.current?.zoomToFit(400, 110);
  };

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden">
      <ForceGraph2D
        ref={fgRef}
        width={dimensions.width}
        height={dimensions.height}
        graphData={graphData}
        backgroundColor={palette.background}
        cooldownTicks={120}
        warmupTicks={35}
        onRenderFramePre={drawSemanticBackdrop}
        onRenderFramePost={pruneExpiredRipples}
        nodeCanvasObject={drawNode}
        nodePointerAreaPaint={paintPointerArea}
        linkColor={(link: ForceCloudLink) => {
          if (isLinkBothFogged(link)) return palette.linkFogged;
          if (link.relation === 'prerequisite') return palette.linkPrerequisite;
          if (link.relation === 'analogous') return palette.linkAnalogous;
          return palette.linkDefault;
        }}
        linkWidth={(link: ForceCloudLink) =>
          link.relation === 'prerequisite'
            ? 1.35 + (link.weight ?? 0.5) * 1.4
            : 1 + (link.weight ?? 0.5) * 1.3
        }
        linkLineDash={(link: ForceCloudLink) =>
          link.relation === 'analogous' ? LINK_DASH_ANALOGOUS : null
        }
        linkDirectionalArrowLength={(link: ForceCloudLink) =>
          link.relation === 'prerequisite' ? (isLinkBothFogged(link) ? 5 : 9.5) : 0
        }
        linkDirectionalArrowRelPos={0.5}
        linkDirectionalArrowColor={(link: ForceCloudLink) =>
          isLinkBothFogged(link) ? palette.linkFogged : palette.linkPrerequisiteArrow
        }
        onNodeClick={(node: ForceCloudNode) => {
          onSelectNode(node.id);
          if (typeof node.x === 'number' && typeof node.y === 'number') {
            fgRef.current?.centerAt(node.x, node.y, 350);
          }
        }}
        onNodeHover={(node: ForceCloudNode | null) => {
          hoveredIdRef.current = node ? node.id : null;
        }}
        onBackgroundClick={() => onSelectNode(null)}
        onEngineStop={() => {
          for (const n of graphData.nodes) {
            if (typeof n.x === 'number' && typeof n.y === 'number') {
              positionCacheRef.current.set(n.id, { x: n.x, y: n.y });
            }
          }
          if (window.__EPISTEMIC_DEBUG__) {
            for (const n of graphData.nodes) {
              const entry = window.__EPISTEMIC_DEBUG__.nodes.find((d) => d.id === n.id);
              if (entry && typeof n.x === 'number' && typeof n.y === 'number') {
                entry.x = Math.round(n.x);
                entry.y = Math.round(n.y);
              }
            }
          }
        }}
      />

      {/* Charted Domain Crests Strip (top-left below ExploreTopicBar, shown only when >= 1 domain is 100% mastered) */}
      {gamificationLevel !== 'off' && chartedDomains.length > 0 && (
        <div
          aria-label="Charted domain crests"
          className="pointer-events-auto absolute top-[68px] left-3 z-10 flex max-w-[calc(100%-5rem)] flex-wrap items-center gap-1.5 sm:top-[72px] sm:left-4 sm:max-w-md"
        >
          {chartedDomains.map((d) => (
            <span
              key={d.domain}
              className="inline-flex items-center gap-1 rounded-full border border-amber-300/90 bg-amber-50/92 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900 shadow-xs backdrop-blur-md dark:border-amber-500/40 dark:bg-amber-950/75 dark:text-amber-200"
              title={`All ${d.totalCount} concepts in ${d.domain} mastered`}
            >
              <Award className="h-3 w-3 text-amber-500 dark:text-amber-400" />
              <span>Charted: {d.domain}</span>
            </span>
          ))}
        </div>
      )}

      {/* Floating Legend — Always visible on sm+, collapsible toggle on mobile phones */}
      <div className="pointer-events-auto absolute bottom-3 left-3 z-10 sm:hidden">
        {isMobileLegendOpen ? (
          <div className="w-56 rounded-xl border border-slate-200/95 bg-white/95 p-3 text-xs text-slate-700 shadow-lg backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95 dark:text-slate-200">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                Map Legend
              </span>
              <button
                type="button"
                onClick={() => setIsMobileLegendOpen(false)}
                aria-label="Close map legend"
                className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="space-y-1.5 text-[11px]">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-indigo-600 ring-2 ring-emerald-500 dark:bg-indigo-500 dark:ring-emerald-400" />
                <span>Mastered</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-amber-500 ring-2 ring-amber-400/60" />
                <span>Review Due (&lt;80%)</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full border border-dashed border-sky-600 bg-sky-500/20 dark:border-sky-400" />
                <span>Scaffold Neighbor</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full border border-dashed border-slate-500 bg-slate-400/15 dark:border-slate-400" />
                <span>{fogActive ? 'Uncharted Mist' : 'Frontier'}</span>
              </div>
              {hasPrerequisiteEdges && (
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400">
                    →
                  </span>
                  <span>Prerequisite</span>
                </div>
              )}
              {entryRootIds.size > 0 && visitedCount < 2 && (
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full border border-dashed border-teal-600 bg-teal-500/20 dark:border-teal-400" />
                  <span>Start Here Root</span>
                </div>
              )}
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setIsMobileLegendOpen(true)}
            aria-label="Show map legend"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white/92 px-2.5 py-2 text-[11px] font-medium text-slate-700 shadow-sm backdrop-blur-md transition hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900/90 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <HelpCircle className="h-3.5 w-3.5 text-indigo-500" />
            <span>Legend</span>
          </button>
        )}
      </div>

      <div className="pointer-events-auto absolute bottom-4 left-4 hidden max-w-[calc(100%-4.75rem)] flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-slate-200/90 bg-white/90 px-3.5 py-2 text-xs text-slate-700 shadow-sm backdrop-blur-md sm:flex dark:border-slate-800/90 dark:bg-slate-900/85 dark:text-slate-200">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-indigo-600 ring-2 ring-emerald-500 dark:bg-indigo-500 dark:ring-emerald-400" />
          Mastered
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-amber-500 ring-2 ring-amber-400/60" />
          Review Due (&lt;80% retention)
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border border-dashed border-sky-600 bg-sky-500/20 dark:border-sky-400" />
          Scaffold Neighbor
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border border-dashed border-slate-500 bg-slate-400/15 dark:border-slate-400" />
          {fogActive ? 'Uncharted Mist' : 'Frontier'}
        </span>
        {hasPrerequisiteEdges && (
          <span className="flex items-center gap-1">
            <span className="font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400">
              →
            </span>
            Prerequisite
          </span>
        )}
        {entryRootIds.size > 0 && visitedCount < 2 && (
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full border border-dashed border-teal-600 bg-teal-500/20 dark:border-teal-400" />
            Start Here
          </span>
        )}
      </div>

      {/* Floating Canvas Controls (Fog-of-War + Zoom) */}
      <div className="pointer-events-auto absolute right-3 bottom-3 flex flex-col items-end gap-1.5 sm:right-4 sm:bottom-4">
        {onToggleFogOfWar && gamificationLevel !== 'off' && (
          <button
            type="button"
            onClick={() => onToggleFogOfWar(!fogOfWarEnabled)}
            aria-pressed={fogOfWarEnabled}
            className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium shadow-sm backdrop-blur-md transition ${
              fogOfWarEnabled
                ? 'border-indigo-400 bg-indigo-600 text-white hover:bg-indigo-700 dark:border-indigo-400 dark:bg-indigo-500 dark:hover:bg-indigo-400'
                : 'border-slate-200 bg-white/92 text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900/90 dark:text-slate-200 dark:hover:bg-slate-800'
            }`}
            aria-label={fogOfWarEnabled ? 'Disable Fog of War exploration mode' : 'Enable Fog of War exploration mode'}
            title={
              fogOfWarEnabled
                ? 'Fog of War ON — uncharted distant nodes are veiled until you reach nearby concepts'
                : 'Fog of War OFF — click to veil uncharted frontier nodes in exploration mist'
            }
          >
            {fogOfWarEnabled ? <CloudFog className="h-4 w-4 shrink-0" /> : <Eye className="h-4 w-4 shrink-0" />}
            <span className="hidden sm:inline">
              {fogOfWarEnabled
                ? potentialFoggedCount > 0
                  ? `Fog ON · ${potentialFoggedCount} veiled`
                  : 'Fog ON'
                : 'Fog of War'}
            </span>
          </button>
        )}
        <button
          type="button"
          onClick={handleZoomIn}
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white/90 text-slate-700 shadow-sm backdrop-blur-md transition hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900/90 dark:text-slate-200 dark:hover:bg-slate-800"
          aria-label="Zoom in"
          title="Zoom in"
        >
          <ZoomIn className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={handleZoomOut}
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white/90 text-slate-700 shadow-sm backdrop-blur-md transition hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900/90 dark:text-slate-200 dark:hover:bg-slate-800"
          aria-label="Zoom out"
          title="Zoom out"
        >
          <ZoomOut className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={handleFitView}
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white/90 text-slate-700 shadow-sm backdrop-blur-md transition hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900/90 dark:text-slate-200 dark:hover:bg-slate-800"
          aria-label="Fit knowledge cloud to view"
          title="Fit to view"
        >
          <Maximize2 className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
