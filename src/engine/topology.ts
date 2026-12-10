import type {
  AnchorNodeContext,
  KnowledgeGraph,
  KnowledgeNode,
  SessionMode,
} from '../schema';
import { computeRetentionProbability, needsReview } from './mastery';

export const SCAFFOLD_DISTANCE_THRESHOLD = 0.35;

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

  const dim = visitedWithEmbeddings[0]!.embedding.length;
  const centroid = new Array<number>(dim).fill(0);

  let totalWeight = 0;
  for (const node of visitedWithEmbeddings) {
    if (node.embedding.length !== dim) {
      throw new Error(
        `Inconsistent embedding dimension on node "${node.id}": expected ${dim}, got ${node.embedding.length}`,
      );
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
