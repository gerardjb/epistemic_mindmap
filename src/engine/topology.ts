import {
  findPrerequisiteRoots,
  sanitizePrerequisiteEdges,
  type AnchorNodeContext,
  type BridgePathProposal,
  type CandidateNode,
  type EdgeRelation,
  type KnowledgeEdge,
  type KnowledgeGraph,
  type KnowledgeNode,
  type SessionMode,
} from '../schema';
import { computeRetentionProbability, needsReview } from './mastery';

export { findPrerequisiteRoots, sanitizePrerequisiteEdges };

export const SCAFFOLD_DISTANCE_THRESHOLD = 0.35;
/**
 * Calibrated for 384-dim MiniLM-L6-v2 sentence embeddings:
 * - Same-field frontier concepts typically score ~0.22–0.45 against at least one node in the atlas.
 * - Unrelated/foreign domains typically score < 0.22 against EVERY node in the active graph.
 */
export const FOREIGN_DOMAIN_SIMILARITY_THRESHOLD = 0.22;
export const MIN_EMBEDDED_NODES_FOR_FIT_CHECK = 3;

export type NodeVisualCategory =
  | 'VISITED_MASTERED'
  | 'VISITED_LEARNING'
  | 'VISITED_REVIEW_DUE'
  | 'UNVISITED_SCAFFOLD'
  | 'UNVISITED_FRONTIER';

export type ComputedNodeMetrics = {
  nodeId: string;
  retentionProbability: number;
  needsReview: boolean;
  semanticDistance: number;
  recommendedMode: SessionMode;
  visualCategory: NodeVisualCategory;
  anchorNodes: AnchorNodeContext[];
};

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function roundTo(value: number, decimals = 4): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Pure cosine similarity in [-1, 1].
 * Returns 0 if either vector has zero magnitude.
 */
export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length) {
    throw new Error(`Vector dimension mismatch: ${a.length} vs ${b.length}`);
  }
  if (a.length === 0) return 0;

  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }

  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) return 0;

  return Math.max(-1, Math.min(1, dot / denom));
}

/**
 * Normalized semantic distance in [0, 1] calibrated for MiniLM sentence embeddings:
 * identical vectors => 0, orthogonal/unrelated => 1.
 */
export function semanticDistanceFromVectors(a: readonly number[], b: readonly number[]): number {
  return roundTo(clamp01(1 - cosineSimilarity(a, b)), 4);
}

/**
 * Computes the proficiency-weighted, L2-normalized center of mass of all VISITED nodes
 * that have cached embeddings. Returns null if no visited node has an embedding yet.
 */
export function computeVisitedCenterOfMass(nodes: readonly KnowledgeNode[]): number[] | null {
  const visitedWithEmbeddings = nodes.filter(
    (node): node is KnowledgeNode & { embedding: number[] } =>
      node.status === 'VISITED' && Array.isArray(node.embedding) && node.embedding.length > 0,
  );

  if (visitedWithEmbeddings.length === 0) {
    return null;
  }

  // Pick the dominant embedding dimension (preferring 384 on ties) so mixed-dimension
  // imported cartridges degrade gracefully instead of throwing during React render.
  const dimCounts = new Map<number, number>();
  for (const node of visitedWithEmbeddings) {
    const len = node.embedding.length;
    dimCounts.set(len, (dimCounts.get(len) ?? 0) + 1);
  }
  let dim = visitedWithEmbeddings[0]!.embedding.length;
  let bestCount = -1;
  for (const [candidateDim, count] of dimCounts.entries()) {
    if (count > bestCount || (count === bestCount && candidateDim === 384)) {
      dim = candidateDim;
      bestCount = count;
    }
  }

  const centroid = new Array<number>(dim).fill(0);

  let totalWeight = 0;
  for (const node of visitedWithEmbeddings) {
    if (node.embedding.length !== dim) {
      continue;
    }
    const weight = Math.max(0.1, node.proficiency.score);
    totalWeight += weight;
    for (let i = 0; i < dim; i += 1) {
      centroid[i] = (centroid[i] ?? 0) + (node.embedding[i] ?? 0) * weight;
    }
  }

  if (totalWeight === 0) {
    return null;
  }

  let normSq = 0;
  for (let i = 0; i < dim; i += 1) {
    const avg = (centroid[i] ?? 0) / totalWeight;
    centroid[i] = avg;
    normSq += avg * avg;
  }

  const norm = Math.sqrt(normSq);
  if (norm === 0) {
    return null;
  }

  return centroid.map((val) => val / norm);
}

/**
 * Builds an undirected adjacency list mapping nodeId -> Array<{ neighborId, weight }>.
 */
function buildAdjacencyMap(
  graph: KnowledgeGraph,
): Map<string, Array<{ neighborId: string; weight: number }>> {
  const adj = new Map<string, Array<{ neighborId: string; weight: number }>>();
  for (const node of graph.nodes) {
    adj.set(node.id, []);
  }
  for (const edge of graph.edges) {
    adj.get(edge.source)?.push({ neighborId: edge.target, weight: edge.weight });
    adj.get(edge.target)?.push({ neighborId: edge.source, weight: edge.weight });
  }
  return adj;
}

/**
 * Fallback topological distance in [0, 1] used before embeddings are computed.
 * - VISITED nodes => 0
 * - 1-hop neighbors of VISITED nodes => 1 - maxEdgeWeightToVisited (e.g. weight 0.85 => 0.15)
 * - 2+ hops => 0.35 + (hops - 1) * 0.25, capped at 1.0
 * - Disconnected or zero visited nodes => 1.0
 */
export function computeTopologicalFallbackDistance(
  node: KnowledgeNode,
  graph: KnowledgeGraph,
  adjacency?: Map<string, Array<{ neighborId: string; weight: number }>>,
): number {
  if (node.status === 'VISITED') {
    return 0;
  }

  const visitedIds = new Set(
    graph.nodes.filter((n) => n.status === 'VISITED').map((n) => n.id),
  );
  if (visitedIds.size === 0) {
    return 1;
  }

  const adj = adjacency ?? buildAdjacencyMap(graph);

  // Check 1-hop adjacency to any VISITED node first using edge strength.
  const directNeighbors = adj.get(node.id) ?? [];
  let maxVisitedEdgeWeight = -1;
  for (const neighbor of directNeighbors) {
    if (visitedIds.has(neighbor.neighborId)) {
      maxVisitedEdgeWeight = Math.max(maxVisitedEdgeWeight, neighbor.weight);
    }
  }
  if (maxVisitedEdgeWeight >= 0) {
    return roundTo(clamp01(1 - maxVisitedEdgeWeight), 4);
  }

  // BFS outward from node to nearest VISITED node.
  const visitedSearch = new Set<string>([node.id]);
  const queue: Array<{ id: string; hops: number }> = [{ id: node.id, hops: 0 }];

  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const neighbor of adj.get(current.id) ?? []) {
      if (visitedIds.has(neighbor.neighborId)) {
        const totalHops = current.hops + 1;
        return roundTo(clamp01(SCAFFOLD_DISTANCE_THRESHOLD + (totalHops - 1) * 0.25), 4);
      }
      if (!visitedSearch.has(neighbor.neighborId)) {
        visitedSearch.add(neighbor.neighborId);
        queue.push({ id: neighbor.neighborId, hops: current.hops + 1 });
      }
    }
  }

  return 1;
}

/**
 * Computes a node's normalized semantic distance from the user's visited knowledge territory.
 * Uses cached 384-dim embeddings + visited center of mass when available; otherwise uses
 * deterministic weighted graph-topology distance.
 */
export function computeNodeSemanticDistance(
  node: KnowledgeNode,
  graph: KnowledgeGraph,
  centerOfMass?: number[] | null,
  adjacency?: Map<string, Array<{ neighborId: string; weight: number }>>,
): number {
  if (node.status === 'VISITED') {
    if (node.embedding && centerOfMass && node.embedding.length === centerOfMass.length) {
      return semanticDistanceFromVectors(node.embedding, centerOfMass);
    }
    return 0;
  }

  const resolvedCenter =
    centerOfMass !== undefined ? centerOfMass : computeVisitedCenterOfMass(graph.nodes);

  if (node.embedding && resolvedCenter && node.embedding.length === resolvedCenter.length) {
    return semanticDistanceFromVectors(node.embedding, resolvedCenter);
  }

  return computeTopologicalFallbackDistance(node, graph, adjacency);
}

/**
 * Selects top-proficiency VISITED anchor nodes for analogical bridging in SCAFFOLD mode.
 * Prioritizes high-proficiency visited nodes that are semantically close or directly linked
 * to the target node.
 */
export function selectAnchorNodes(
  targetNode: KnowledgeNode,
  graph: KnowledgeGraph,
  limit = 3,
  adjacency?: Map<string, Array<{ neighborId: string; weight: number }>>,
): AnchorNodeContext[] {
  const visited = graph.nodes.filter((n) => n.status === 'VISITED' && n.id !== targetNode.id);
  if (visited.length === 0) {
    return [];
  }

  const adj = adjacency ?? buildAdjacencyMap(graph);
  const directWeights = new Map<string, number>();
  for (const neighbor of adj.get(targetNode.id) ?? []) {
    directWeights.set(
      neighbor.neighborId,
      Math.max(directWeights.get(neighbor.neighborId) ?? 0, neighbor.weight),
    );
  }

  const ranked = visited
    .map((candidate) => {
      let proximity = directWeights.get(candidate.id) ?? 0;
      if (
        targetNode.embedding &&
        candidate.embedding &&
        targetNode.embedding.length === candidate.embedding.length
      ) {
        const sim = Math.max(0, cosineSimilarity(targetNode.embedding, candidate.embedding));
        proximity = Math.max(proximity, sim);
      }
      const rankScore = candidate.proficiency.score * 0.65 + proximity * 0.35;
      return { candidate, rankScore };
    })
    .sort((a, b) => b.rankScore - a.rankScore)
    .slice(0, limit);

  return ranked.map(({ candidate }) => ({
    id: candidate.id,
    label: candidate.label,
    summary: candidate.summary,
    proficiency: candidate.proficiency.score,
  }));
}

export function determineSessionMode(
  node: KnowledgeNode,
  graph: KnowledgeGraph,
  semanticDistance?: number,
): SessionMode {
  if (node.status === 'VISITED') {
    return 'REVIEW';
  }

  const hasVisitedAnchors = graph.nodes.some((n) => n.status === 'VISITED');
  if (!hasVisitedAnchors) {
    return 'FRONTIER';
  }

  const dist =
    semanticDistance !== undefined ? semanticDistance : computeNodeSemanticDistance(node, graph);
  return dist < SCAFFOLD_DISTANCE_THRESHOLD ? 'SCAFFOLD' : 'FRONTIER';
}

export function computeGraphMetrics(
  graph: KnowledgeGraph,
  now: Date = new Date(),
): Map<string, ComputedNodeMetrics> {
  const centerOfMass = computeVisitedCenterOfMass(graph.nodes);
  const adjacency = buildAdjacencyMap(graph);
  const metrics = new Map<string, ComputedNodeMetrics>();

  for (const node of graph.nodes) {
    const retentionProbability = computeRetentionProbability(node.proficiency, now);
    const reviewDue = needsReview(node, now);
    const semanticDistance = computeNodeSemanticDistance(node, graph, centerOfMass, adjacency);
    const recommendedMode = determineSessionMode(node, graph, semanticDistance);
    const anchorNodes = selectAnchorNodes(node, graph, 3, adjacency);

    let visualCategory: NodeVisualCategory;
    if (node.status === 'VISITED') {
      if (reviewDue) {
        visualCategory = 'VISITED_REVIEW_DUE';
      } else if (node.proficiency.score >= 0.8 && node.proficiency.hasCausalExplanation) {
        visualCategory = 'VISITED_MASTERED';
      } else {
        visualCategory = 'VISITED_LEARNING';
      }
    } else {
      visualCategory =
        recommendedMode === 'SCAFFOLD' ? 'UNVISITED_SCAFFOLD' : 'UNVISITED_FRONTIER';
    }

    metrics.set(node.id, {
      nodeId: node.id,
      retentionProbability,
      needsReview: reviewDue,
      semanticDistance,
      recommendedMode,
      visualCategory,
      anchorNodes,
    });
  }

  return metrics;
}

/**
 * Pure helper mapping semantic edge weight to force-directed link distance in pixels.
 * Higher weight => tighter spring tension (shorter distance).
 */
export function computeLinkDistancePx(weight: number): number {
  const clamped = clamp01(weight);
  return Math.round(150 - clamped * 85);
}

/**
 * Pure helper computing effective force-directed link distance using cached 384-dim
 * embeddings when both endpoints are embedded, blended with static edge weight.
 */
export function computeEffectiveLinkDistancePx(
  weight: number,
  sourceNode?: Pick<KnowledgeNode, 'embedding'>,
  targetNode?: Pick<KnowledgeNode, 'embedding'>,
): number {
  const baseWeight = clamp01(weight);
  if (
    sourceNode?.embedding &&
    targetNode?.embedding &&
    sourceNode.embedding.length > 0 &&
    sourceNode.embedding.length === targetNode.embedding.length
  ) {
    const sim = clamp01(cosineSimilarity(sourceNode.embedding, targetNode.embedding));
    const blended = baseWeight * 0.45 + sim * 0.55;
    return computeLinkDistancePx(blended);
  }
  return computeLinkDistancePx(baseWeight);
}

export const RADIAL_SCAFFOLD_BOUNDARY_PX = 155;
export const RADIAL_FRONTIER_OUTER_PX = 285;

/**
 * Deterministic radial target radius (in canvas px around the visited center of mass)
 * projecting each node into 2D space according to its mastery and live semantic distance:
 * - VISITED nodes cluster inside the core (0..68px; higher proficiency => closer to center).
 * - UNVISITED SCAFFOLD nodes (< 0.35) sit in the inner scaffold band (95..155px).
 * - UNVISITED FRONTIER nodes (>= 0.35) project outward into the frontier ring (165..285px).
 */
export function computeRadialTargetRadiusPx(
  node: Pick<KnowledgeNode, 'status' | 'proficiency'>,
  metrics: Pick<ComputedNodeMetrics, 'semanticDistance' | 'recommendedMode'>,
): number {
  if (node.status === 'VISITED') {
    const score = clamp01(node.proficiency.score);
    return Math.round(18 + (1 - score) * 52);
  }

  const dist = clamp01(metrics.semanticDistance);
  if (dist < SCAFFOLD_DISTANCE_THRESHOLD) {
    const ratio = dist / SCAFFOLD_DISTANCE_THRESHOLD;
    return Math.round(95 + ratio * (RADIAL_SCAFFOLD_BOUNDARY_PX - 95));
  }

  const frontierRatio = clamp01(
    (dist - SCAFFOLD_DISTANCE_THRESHOLD) / (1 - SCAFFOLD_DISTANCE_THRESHOLD),
  );
  return Math.round(
    RADIAL_SCAFFOLD_BOUNDARY_PX + 15 + frontierRatio * (RADIAL_FRONTIER_OUTER_PX - (RADIAL_SCAFFOLD_BOUNDARY_PX + 15)),
  );
}

/**
 * Pure helper removing a node and all incident edges so GraphSchema referential
 * integrity is strictly preserved.
 */
export function removeNodeFromGraph(graph: KnowledgeGraph, nodeId: string): KnowledgeGraph {
  if (!graph.nodes.some((n) => n.id === nodeId)) {
    return graph;
  }

  return {
    ...graph,
    nodes: graph.nodes.filter((node) => node.id !== nodeId),
    edges: graph.edges.filter((edge) => edge.source !== nodeId && edge.target !== nodeId),
  };
}

function interpolateNormalizedVectors(
  a: readonly number[],
  b: readonly number[],
  t: number,
): number[] {
  const blended = new Array<number>(a.length);
  let normSq = 0;
  for (let i = 0; i < a.length; i += 1) {
    const val = (a[i] ?? 0) * (1 - t) + (b[i] ?? 0) * t;
    blended[i] = val;
    normSq += val * val;
  }
  const norm = Math.sqrt(normSq);
  if (norm === 0) return blended.map(() => 0);
  return blended.map((val) => roundTo(val / norm, 6));
}

export type AddBridgePathResult = {
  graph: KnowledgeGraph;
  addedNodeIds: string[];
  chainNodeIds: string[];
};

/**
 * Pure deterministic helper that inserts an ordered chain of stepping-stone bridge nodes
 * between `proposal.fromAnchorId` (a known/visited node) and `proposal.toTargetId`
 * (a distant frontier node).
 *
 * - Deduplicates against existing node IDs and edges.
 * - Uses worker-computed embeddings when supplied, or L2-normalized vector interpolation
 *   between anchor and target embeddings when both endpoints are embedded.
 * - Links `fromAnchor -> step1 -> ... -> stepK -> toTarget` with strong scaffold weights
 *   so the stepping stones visually and topologically span the gap.
 */
export function addBridgePathToGraph(
  graph: KnowledgeGraph,
  proposal: BridgePathProposal,
  embeddingsById?: Readonly<Record<string, number[]>>,
): AddBridgePathResult {
  const anchorNode = graph.nodes.find((n) => n.id === proposal.fromAnchorId);
  const targetNode = graph.nodes.find((n) => n.id === proposal.toTargetId);

  if (!anchorNode) {
    throw new Error(`Anchor node "${proposal.fromAnchorId}" not found in graph "${graph.id}".`);
  }
  if (!targetNode) {
    throw new Error(`Target node "${proposal.toTargetId}" not found in graph "${graph.id}".`);
  }
  if (proposal.steps.length === 0) {
    return {
      graph,
      addedNodeIds: [],
      chainNodeIds: [anchorNode.id, targetNode.id],
    };
  }

  const existingIds = new Set(graph.nodes.map((n) => n.id));
  const nextNodes: KnowledgeNode[] = [...graph.nodes];
  const nextEdges: KnowledgeEdge[] = [...graph.edges];
  const addedNodeIds: string[] = [];
  const stepNodeIds: string[] = [];

  const hasEdge = (a: string, b: string) =>
    nextEdges.some(
      (edge) =>
        (edge.source === a && edge.target === b) || (edge.source === b && edge.target === a),
    );

  const canInterpolateEndpoints =
    Array.isArray(anchorNode.embedding) &&
    Array.isArray(targetNode.embedding) &&
    anchorNode.embedding.length > 0 &&
    anchorNode.embedding.length === targetNode.embedding.length;

  const totalSteps = proposal.steps.length;
  let prevId = anchorNode.id;

  for (let i = 0; i < totalSteps; i += 1) {
    const step = proposal.steps[i]!;
    const baseId = slugifyTopicId(step.id || step.label);
    const existingByLabel = nextNodes.find(
      (n) => n.label.trim().toLowerCase() === step.label.trim().toLowerCase(),
    );

    let stepId: string;
    if (existingByLabel) {
      stepId = existingByLabel.id;
    } else {
      stepId = baseId;
      let suffix = 2;
      while (existingIds.has(stepId)) {
        stepId = `${baseId}_${suffix}`;
        suffix += 1;
      }
      existingIds.add(stepId);

      // Blend real MiniLM vector (if available) or endpoint interpolation so intermediate
      // stepping stones sit cleanly along the semantic span between anchor and frontier.
      const providedVector = embeddingsById?.[step.id] ?? embeddingsById?.[stepId];
      let resolvedEmbedding: number[] | undefined =
        providedVector && providedVector.length > 0 ? providedVector : undefined;

      if (!resolvedEmbedding && canInterpolateEndpoints) {
        const t = (i + 1) / (totalSteps + 1);
        resolvedEmbedding = interpolateNormalizedVectors(
          anchorNode.embedding!,
          targetNode.embedding!,
          t,
        );
      }

      nextNodes.push({
        id: stepId,
        label: step.label.trim(),
        summary: step.summary.trim(),
        domain: step.domain?.trim() || targetNode.domain || anchorNode.domain || 'Bridge Concepts',
        ...(resolvedEmbedding ? { embedding: resolvedEmbedding } : {}),
        status: 'UNVISITED',
        proficiency: {
          score: 0,
          stabilityDays: 0,
          lastReviewed: null,
          evidenceCount: 0,
          hasCausalExplanation: false,
        },
        misconceptions: [],
      });
      addedNodeIds.push(stepId);
    }

    stepNodeIds.push(stepId);

    if (prevId !== stepId && !hasEdge(prevId, stepId)) {
      // First bridge step gets weight 0.80 (distance 0.20 < 0.35 => SCAFFOLD mode in fallback)
      const stepWeight = roundTo(Math.max(0.72, 0.82 - i * 0.03), 2);
      nextEdges.push({
        source: prevId,
        target: stepId,
        relation: step.relationToPrevious,
        weight: stepWeight,
      });
    }

    prevId = stepId;
  }

  // Connect the final stepping stone to the frontier target node
  if (prevId !== targetNode.id && !hasEdge(prevId, targetNode.id)) {
    nextEdges.push({
      source: prevId,
      target: targetNode.id,
      relation: 'prerequisite',
      weight: 0.76,
    });
  }

  return {
    graph: {
      ...graph,
      nodes: nextNodes,
      edges: sanitizePrerequisiteEdges(nextEdges).edges,
    },
    addedNodeIds,
    chainNodeIds: [anchorNode.id, ...stepNodeIds, targetNode.id],
  };
}

export type AddPrerequisiteChainResult = {
  graph: KnowledgeGraph;
  addedNodeIds: string[];
  chainNodeIds: string[];
};

/**
 * Pure deterministic helper that inserts an ordered staircase of inward prerequisite nodes
 * leading INTO `targetNodeId` (`P1 -> P2 -> ... -> Pk -> targetNodeId`).
 *
 * Works even on 100% naive graphs with zero visited anchors:
 * - Deduplicates against existing node IDs and labels.
 * - Initializes all newly inserted nodes strictly as `UNVISITED` with 0 proficiency.
 * - Wires directed `prerequisite` edges pointing forward from foundational -> target.
 */
export function addPrerequisiteChainToGraph(
  graph: KnowledgeGraph,
  targetNodeId: string,
  prerequisites: readonly CandidateNode[],
  embeddingsById?: Readonly<Record<string, number[]>>,
): AddPrerequisiteChainResult {
  const targetNode = graph.nodes.find((n) => n.id === targetNodeId);
  if (!targetNode) {
    throw new Error(`Target node "${targetNodeId}" not found in graph "${graph.id}".`);
  }
  if (prerequisites.length === 0) {
    return {
      graph,
      addedNodeIds: [],
      chainNodeIds: [targetNode.id],
    };
  }

  const existingIds = new Set(graph.nodes.map((n) => n.id));
  const nextNodes: KnowledgeNode[] = [...graph.nodes];
  const nextEdges: KnowledgeEdge[] = [...graph.edges];
  const addedNodeIds: string[] = [];
  const resolvedPrereqIds: string[] = [];

  const hasEdge = (a: string, b: string) =>
    nextEdges.some(
      (edge) =>
        (edge.source === a && edge.target === b) || (edge.source === b && edge.target === a),
    );

  for (const prereq of prerequisites) {
    const cleanLabel = prereq.label.trim();
    if (!cleanLabel) continue;

    const existingByLabel = nextNodes.find(
      (n) => n.label.trim().toLowerCase() === cleanLabel.toLowerCase(),
    );

    let prereqId: string;
    if (existingByLabel) {
      prereqId = existingByLabel.id;
    } else {
      const baseId = slugifyTopicId(prereq.id || cleanLabel);
      prereqId = baseId;
      let suffix = 2;
      while (existingIds.has(prereqId)) {
        prereqId = `${baseId}_${suffix}`;
        suffix += 1;
      }
      existingIds.add(prereqId);

      const providedVector = embeddingsById?.[prereq.id] ?? embeddingsById?.[prereqId];
      const resolvedEmbedding =
        providedVector && providedVector.length > 0 ? providedVector : undefined;

      nextNodes.push({
        id: prereqId,
        label: cleanLabel,
        summary: prereq.summary.trim(),
        domain: prereq.domain?.trim() || targetNode.domain || 'Foundations',
        ...(resolvedEmbedding ? { embedding: resolvedEmbedding } : {}),
        status: 'UNVISITED',
        proficiency: {
          score: 0,
          stabilityDays: 0,
          lastReviewed: null,
          evidenceCount: 0,
          hasCausalExplanation: false,
        },
        misconceptions: [],
      });
      addedNodeIds.push(prereqId);
    }

    if (prereqId !== targetNode.id && !resolvedPrereqIds.includes(prereqId)) {
      resolvedPrereqIds.push(prereqId);
    }
  }

  if (resolvedPrereqIds.length === 0) {
    return {
      graph,
      addedNodeIds: [],
      chainNodeIds: [targetNode.id],
    };
  }

  // Wire ordered staircase: P1 -> P2 -> ... -> Pk -> targetNode
  const chainNodeIds = [...resolvedPrereqIds, targetNode.id];
  for (let i = 0; i < chainNodeIds.length - 1; i += 1) {
    const src = chainNodeIds[i]!;
    const tgt = chainNodeIds[i + 1]!;
    if (src !== tgt && !hasEdge(src, tgt)) {
      nextEdges.push({
        source: src,
        target: tgt,
        relation: 'prerequisite',
        weight: 0.78,
      });
    }
  }

  return {
    graph: {
      ...graph,
      nodes: nextNodes,
      edges: sanitizePrerequisiteEdges(nextEdges).edges,
    },
    addedNodeIds,
    chainNodeIds,
  };
}

/**
 * Pure helper that merges computed 384-dim node embeddings into a KnowledgeGraph
 * without mutating any other node or edge fields.
 */
export function mergeNodeEmbeddingsIntoGraph(
  graph: KnowledgeGraph,
  embeddingsById: Readonly<Record<string, number[]>>,
): KnowledgeGraph {
  let changed = false;
  const nextNodes = graph.nodes.map((node) => {
    const vector = embeddingsById[node.id];
    if (!vector || vector.length === 0) {
      return node;
    }
    changed = true;
    return {
      ...node,
      embedding: vector,
    };
  });

  if (!changed) {
    return graph;
  }

  return {
    ...graph,
    nodes: nextNodes,
  };
}

function slugifyTopicId(rawLabel: string): string {
  const slug = rawLabel
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return slug || 'topic';
}

function tokenizeForLexicalFallback(text: string): Set<string> {
  const stopWords = new Set([
    'the',
    'and',
    'for',
    'with',
    'from',
    'into',
    'that',
    'this',
    'how',
    'why',
    'what',
    'about',
  ]);
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 3 && !stopWords.has(token));
  return new Set(tokens);
}

function computeLexicalOverlap(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const token of a) {
    if (b.has(token)) shared += 1;
  }
  if (shared === 0) return 0;
  return shared / Math.sqrt(a.size * b.size);
}

export type TopicGraphFitAssessment = {
  evaluated: boolean;
  isDistal: boolean;
  maxSimilarity: number | null;
  closestNodeId: string | null;
  closestNodeLabel: string | null;
  embeddedNodeCount: number;
};

/**
 * Pure deterministic semantic-fit check comparing a candidate topic embedding against
 * EVERY embedded node in the active graph (not only the visited center of mass).
 *
 * Returns `isDistal: true` when at least `MIN_EMBEDDED_NODES_FOR_FIT_CHECK` nodes have
 * matching-dimension embeddings and even the single closest node in the graph falls
 * below `threshold`, signaling that the topic likely belongs in its own Knowledge Space.
 */
export function assessTopicFitInGraph(
  graph: KnowledgeGraph,
  topicEmbedding?: readonly number[] | null,
  threshold = FOREIGN_DOMAIN_SIMILARITY_THRESHOLD,
): TopicGraphFitAssessment {
  if (!topicEmbedding || topicEmbedding.length === 0) {
    return {
      evaluated: false,
      isDistal: false,
      maxSimilarity: null,
      closestNodeId: null,
      closestNodeLabel: null,
      embeddedNodeCount: 0,
    };
  }

  const dim = topicEmbedding.length;
  const embeddedNodes = graph.nodes.filter(
    (node): node is KnowledgeNode & { embedding: number[] } =>
      Array.isArray(node.embedding) && node.embedding.length === dim,
  );

  if (embeddedNodes.length < MIN_EMBEDDED_NODES_FOR_FIT_CHECK) {
    return {
      evaluated: false,
      isDistal: false,
      maxSimilarity: null,
      closestNodeId: null,
      closestNodeLabel: null,
      embeddedNodeCount: embeddedNodes.length,
    };
  }

  let bestSim = -1;
  let bestNode: KnowledgeNode | null = null;
  for (const node of embeddedNodes) {
    const sim = cosineSimilarity(topicEmbedding, node.embedding);
    if (sim > bestSim) {
      bestSim = sim;
      bestNode = node;
    }
  }

  const roundedSim = roundTo(Math.max(0, bestSim), 4);
  return {
    evaluated: true,
    isDistal: roundedSim < threshold,
    maxSimilarity: roundedSim,
    closestNodeId: bestNode?.id ?? null,
    closestNodeLabel: bestNode?.label ?? null,
    embeddedNodeCount: embeddedNodes.length,
  };
}

export type AddFreeformTopicInput = {
  label: string;
  summary?: string;
  domain?: string;
  embedding?: number[];
};

export type AddFreeformTopicResult = {
  graph: KnowledgeGraph;
  nodeId: string;
  created: boolean;
  semanticDistance: number;
  recommendedMode: SessionMode;
};

/**
 * Pure deterministic placement for the Free-Form "Explore Topic" bar.
 * Places an arbitrary topic onto the graph, connects it to its closest semantic
 * neighbors (via 384-dim cosine similarity when embeddings are available, or
 * lexical/frontier fallback otherwise), and computes its semantic distance from
 * the visited center of mass to route automatically to SCAFFOLD or FRONTIER.
 */
export function addFreeformTopicToGraph(
  graph: KnowledgeGraph,
  input: AddFreeformTopicInput,
): AddFreeformTopicResult {
  const cleanLabel = input.label.trim();
  if (!cleanLabel) {
    throw new Error('Topic label must not be empty.');
  }

  // Deduplicate if the learner searches a topic that already exists on the map.
  const normalizedLabel = cleanLabel.toLowerCase();
  const baseSlug = slugifyTopicId(cleanLabel);
  const existing = graph.nodes.find(
    (node) => node.label.trim().toLowerCase() === normalizedLabel || node.id === baseSlug,
  );

  if (existing) {
    const updatedGraph =
      input.embedding && (!existing.embedding || existing.embedding.length === 0)
        ? mergeNodeEmbeddingsIntoGraph(graph, { [existing.id]: input.embedding })
        : graph;
    const resolvedNode = updatedGraph.nodes.find((n) => n.id === existing.id) ?? existing;
    const semanticDistance = computeNodeSemanticDistance(resolvedNode, updatedGraph);
    const recommendedMode = determineSessionMode(resolvedNode, updatedGraph, semanticDistance);
    return {
      graph: updatedGraph,
      nodeId: resolvedNode.id,
      created: false,
      semanticDistance,
      recommendedMode,
    };
  }

  // Generate unique node ID
  const existingIds = new Set(graph.nodes.map((node) => node.id));
  let nodeId = baseSlug;
  let suffix = 2;
  while (existingIds.has(nodeId)) {
    nodeId = `${baseSlug}_${suffix}`;
    suffix += 1;
  }

  const summary =
    input.summary?.trim() ||
    `Learner-explored topic: ${cleanLabel}. Ready for Socratic diagnostic exploration.`;

  const newNode: KnowledgeNode = {
    id: nodeId,
    label: cleanLabel,
    summary,
    domain: input.domain?.trim() || 'Explored Frontier',
    ...(input.embedding && input.embedding.length > 0 ? { embedding: input.embedding } : {}),
    status: 'UNVISITED',
    proficiency: {
      score: 0,
      stabilityDays: 0,
      lastReviewed: null,
      evidenceCount: 0,
      hasCausalExplanation: false,
    },
    misconceptions: [],
  };

  const newEdges: KnowledgeEdge[] = [];

  if (newNode.embedding && newNode.embedding.length > 0) {
    const dim = newNode.embedding.length;
    const scoredNeighbors = graph.nodes
      .filter((n): n is KnowledgeNode & { embedding: number[] } =>
        Array.isArray(n.embedding) && n.embedding.length === dim,
      )
      .map((candidate) => ({
        candidate,
        similarity: cosineSimilarity(newNode.embedding!, candidate.embedding),
      }))
      .sort((a, b) => b.similarity - a.similarity);

    const topMatches = scoredNeighbors.filter((entry) => entry.similarity > 0.25).slice(0, 2);
    const chosen = topMatches.length > 0 ? topMatches : scoredNeighbors.slice(0, 1);

    for (const match of chosen) {
      const relation: EdgeRelation =
        match.candidate.status === 'VISITED' && match.similarity >= 0.55
          ? 'analogous'
          : 'related';
      const weight = roundTo(Math.max(0.2, Math.min(0.92, Math.max(0, match.similarity))), 2);
      newEdges.push({
        source: match.candidate.id,
        target: newNode.id,
        relation,
        weight,
      });
    }
  } else if (graph.nodes.length > 0) {
    // Deterministic fallback before embeddings finish loading: lexical overlap, else weak frontier tether.
    const topicTokens = tokenizeForLexicalFallback(`${cleanLabel} ${summary}`);
    const lexicalRanked = graph.nodes
      .map((candidate) => ({
        candidate,
        overlap: computeLexicalOverlap(
          topicTokens,
          tokenizeForLexicalFallback(
            `${candidate.label} ${candidate.summary} ${candidate.domain ?? ''}`,
          ),
        ),
      }))
      .sort((a, b) => b.overlap - a.overlap);

    const bestMatch = lexicalRanked[0];
    if (bestMatch && bestMatch.overlap > 0.15) {
      // Scale lexical overlap conservatively so strong direct matches enter SCAFFOLD (<0.35 distance -> weight >0.65)
      // while partial matches remain in FRONTIER.
      const weight = roundTo(Math.min(0.82, 0.35 + bestMatch.overlap * 0.65), 2);
      newEdges.push({
        source: bestMatch.candidate.id,
        target: newNode.id,
        relation: bestMatch.candidate.status === 'VISITED' && weight >= 0.68 ? 'analogous' : 'related',
        weight,
      });
    } else {
      // Distant frontier topic: attach lightly to the strongest visited node so it stays visible
      // in the outer frontier ring (1 - 0.22 = 0.78 >= 0.35 => FRONTIER mode).
      const anchor = [...graph.nodes]
        .filter((n) => n.status === 'VISITED')
        .sort((a, b) => b.proficiency.score - a.proficiency.score)[0] ?? graph.nodes[0]!;
      newEdges.push({
        source: anchor.id,
        target: newNode.id,
        relation: 'related',
        weight: 0.22,
      });
    }
  }

  const nextGraph: KnowledgeGraph = {
    ...graph,
    nodes: [...graph.nodes, newNode],
    edges: [...graph.edges, ...newEdges],
  };

  const semanticDistance = computeNodeSemanticDistance(newNode, nextGraph);
  const recommendedMode = determineSessionMode(newNode, nextGraph, semanticDistance);

  return {
    graph: nextGraph,
    nodeId: newNode.id,
    created: true,
    semanticDistance,
    recommendedMode,
  };
}
