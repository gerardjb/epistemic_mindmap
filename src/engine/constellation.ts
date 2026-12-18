import type {
  AnchorNodeContext,
  AudienceLevel,
  KnowledgeGraph,
  KnowledgeNode,
  SpaceLink,
  SpaceLinkRelation,
} from '../schema';
import { isMastered, needsReview } from './mastery';
import { cosineSimilarity } from './topology';

export const CONSTELLATION_SEMANTIC_EDGE_THRESHOLD = 0.35;

export type ConstellationSpaceNode = {
  id: string;
  title: string;
  description: string;
  defaultAudienceLevel: AudienceLevel;
  totalNodes: number;
  visitedCount: number;
  masteredCount: number;
  reviewDueCount: number;
  masteryRatio: number;
  embeddedNodeCount: number;
  hasCentroid: boolean;
};

export type ConstellationSpaceEdge =
  | {
      id: string;
      source: string;
      target: string;
      kind: 'explicit';
      relation: SpaceLinkRelation;
      directed: boolean;
      targetNodeId?: string;
      targetNodeLabel?: string;
      weight: number;
    }
  | {
      id: string;
      source: string;
      target: string;
      kind: 'semantic';
      directed: false;
      similarity: number;
      weight: number;
    };

export type SpaceConstellationData = {
  nodes: ConstellationSpaceNode[];
  edges: ConstellationSpaceEdge[];
  explicitLinkCount: number;
  semanticLinkCount: number;
};

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Computes the L2-normalized semantic centroid of a KnowledgeGraph across its embedded nodes.
 * Uses the dominant embedding dimension so mixed-dimension legacy vectors never throw.
 * Returns `null` if the graph has no embedded nodes yet.
 */
export function computeGraphCentroid(graph: KnowledgeGraph): number[] | null {
  const embedded = graph.nodes.filter(
    (node): node is typeof node & { embedding: number[] } =>
      Array.isArray(node.embedding) && node.embedding.length > 0,
  );
  if (embedded.length === 0) return null;

  const dimCounts = new Map<number, number>();
  for (const node of embedded) {
    const dim = node.embedding.length;
    dimCounts.set(dim, (dimCounts.get(dim) ?? 0) + 1);
  }

  let dominantDim = embedded[0]!.embedding.length;
  let dominantCount = -1;
  for (const [dim, count] of dimCounts.entries()) {
    if (count > dominantCount) {
      dominantDim = dim;
      dominantCount = count;
    }
  }

  const compatible = embedded.filter((node) => node.embedding.length === dominantDim);
  const sum = new Array<number>(dominantDim).fill(0);
  for (const node of compatible) {
    for (let i = 0; i < dominantDim; i += 1) {
      sum[i] = (sum[i] ?? 0) + (node.embedding[i] ?? 0);
    }
  }

  let normSq = 0;
  for (let i = 0; i < dominantDim; i += 1) {
    const avg = (sum[i] ?? 0) / compatible.length;
    sum[i] = avg;
    normSq += avg * avg;
  }

  const norm = Math.sqrt(normSq);
  if (norm === 0) return null;
  return sum.map((val) => val / norm);
}

/**
 * Pure deterministic macro-atlas builder combining:
 * 1. Explicit profile-scoped SpaceLinks (`remediates`, `prerequisite`, `related`)
 * 2. Automatic semantic centroid edges between spaces whose MiniLM centroids exceed
 *    `semanticThreshold` (default `0.35`), keeping unrelated domains cleanly separated.
 */
export function buildSpaceConstellation(
  graphs: readonly KnowledgeGraph[],
  spaceLinks: readonly SpaceLink[],
  options?: {
    now?: Date;
    semanticThreshold?: number;
  },
): SpaceConstellationData {
  const now = options?.now ?? new Date();
  const semanticThreshold = options?.semanticThreshold ?? CONSTELLATION_SEMANTIC_EDGE_THRESHOLD;

  const centroidsById = new Map<string, number[]>();
  const graphIdSet = new Set<string>();
  const nodes: ConstellationSpaceNode[] = [];

  for (const graph of graphs) {
    graphIdSet.add(graph.id);
    const centroid = computeGraphCentroid(graph);
    if (centroid) {
      centroidsById.set(graph.id, centroid);
    }

    let visitedCount = 0;
    let masteredCount = 0;
    let reviewDueCount = 0;
    let embeddedNodeCount = 0;

    for (const node of graph.nodes) {
      if (Array.isArray(node.embedding) && node.embedding.length > 0) {
        embeddedNodeCount += 1;
      }
      if (node.status === 'VISITED') {
        visitedCount += 1;
        if (needsReview(node, now)) {
          reviewDueCount += 1;
        } else if (isMastered(node)) {
          masteredCount += 1;
        }
      }
    }

    const totalNodes = graph.nodes.length;
    nodes.push({
      id: graph.id,
      title: graph.title,
      description: graph.description,
      defaultAudienceLevel: graph.defaultAudienceLevel,
      totalNodes,
      visitedCount,
      masteredCount,
      reviewDueCount,
      masteryRatio: totalNodes > 0 ? roundTo(masteredCount / totalNodes, 4) : 0,
      embeddedNodeCount,
      hasCentroid: centroid !== null,
    });
  }

  const edges: ConstellationSpaceEdge[] = [];
  const explicitPairKeys = new Set<string>();
  const pairKey = (a: string, b: string) => (a < b ? `${a}::${b}` : `${b}::${a}`);

  let explicitLinkCount = 0;
  for (const link of spaceLinks) {
    if (
      link.sourceGraphId === link.targetGraphId ||
      !graphIdSet.has(link.sourceGraphId) ||
      !graphIdSet.has(link.targetGraphId)
    ) {
      continue;
    }

    explicitPairKeys.add(pairKey(link.sourceGraphId, link.targetGraphId));
    explicitLinkCount += 1;
    edges.push({
      id: link.id,
      source: link.sourceGraphId,
      target: link.targetGraphId,
      kind: 'explicit',
      relation: link.relation,
      directed: link.relation !== 'related',
      ...(link.targetNodeId ? { targetNodeId: link.targetNodeId } : {}),
      ...(link.targetNodeLabel ? { targetNodeLabel: link.targetNodeLabel } : {}),
      weight: link.relation === 'remediates' ? 0.9 : link.relation === 'prerequisite' ? 0.82 : 0.72,
    });
  }

  // Automatic semantic clustering across embedded space centroids for unlinked pairs
  let semanticLinkCount = 0;
  for (let i = 0; i < graphs.length; i += 1) {
    const a = graphs[i]!;
    const centroidA = centroidsById.get(a.id);
    if (!centroidA) continue;

    for (let j = i + 1; j < graphs.length; j += 1) {
      const b = graphs[j]!;
      if (explicitPairKeys.has(pairKey(a.id, b.id))) continue;

      const centroidB = centroidsById.get(b.id);
      if (!centroidB || centroidB.length !== centroidA.length) continue;

      const sim = roundTo(Math.max(0, cosineSimilarity(centroidA, centroidB)), 4);
      if (sim >= semanticThreshold) {
        semanticLinkCount += 1;
        edges.push({
          id: `sem::${a.id}::${b.id}`,
          source: a.id,
          target: b.id,
          kind: 'semantic',
          directed: false,
          similarity: sim,
          weight: sim,
        });
      }
    }
  }

  return {
    nodes,
    edges,
    explicitLinkCount,
    semanticLinkCount,
  };
}

/**
 * Pure deterministic selector that borrows top visited/mastered anchor concepts from
 * EXPLICITLY LINKED prerequisite/remediation spaces (`sourceGraph -> activeGraph`).
 *
 * Never pulls from unrelated spaces (preventing cross-domain analogy bleed), and prefers
 * links specifically anchored to `targetNode.id`, semantic similarity (when embeddings share
 * dimensions), and mastery score.
 */
export function selectCrossSpaceAnchors(
  targetNode: KnowledgeNode,
  activeGraph: KnowledgeGraph,
  graphs: readonly KnowledgeGraph[],
  spaceLinks: readonly SpaceLink[],
  maxCrossAnchors = 2,
): AnchorNodeContext[] {
  if (maxCrossAnchors <= 0) return [];

  const incomingLinks = spaceLinks.filter(
    (link) =>
      link.targetGraphId === activeGraph.id &&
      link.sourceGraphId !== activeGraph.id &&
      (link.relation === 'remediates' || link.relation === 'prerequisite'),
  );
  if (incomingLinks.length === 0) return [];

  const graphById = new Map<string, KnowledgeGraph>();
  for (const g of graphs) {
    graphById.set(g.id, g);
  }

  const targetEmbedding =
    Array.isArray(targetNode.embedding) && targetNode.embedding.length > 0
      ? targetNode.embedding
      : null;

  const candidates: Array<{
    anchor: AnchorNodeContext;
    rankScore: number;
  }> = [];
  const seenKeys = new Set<string>();

  for (const link of incomingLinks) {
    const sourceGraph = graphById.get(link.sourceGraphId);
    if (!sourceGraph) continue;

    const isDirectNodeLink = link.targetNodeId === targetNode.id;

    for (const node of sourceGraph.nodes) {
      if (node.status !== 'VISITED' || node.proficiency.score < 0.55) continue;
      const key = `${sourceGraph.id}::${node.id}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      let similarityBonus = 0;
      if (
        targetEmbedding &&
        Array.isArray(node.embedding) &&
        node.embedding.length === targetEmbedding.length
      ) {
        similarityBonus = Math.max(0, cosineSimilarity(targetEmbedding, node.embedding)) * 0.6;
      }

      const directNodeBonus = isDirectNodeLink ? 0.25 : 0;
      const masteryBonus = node.proficiency.score >= 0.8 ? 0.15 : 0;
      const rankScore =
        node.proficiency.score * 0.4 + similarityBonus + directNodeBonus + masteryBonus;

      candidates.push({
        anchor: {
          id: key,
          label: `${node.label} (${sourceGraph.title})`,
          summary: `[From linked space "${sourceGraph.title}"] ${node.summary}`,
          proficiency: roundTo(node.proficiency.score, 4),
        },
        rankScore,
      });
    }
  }

  return candidates
    .sort((a, b) => b.rankScore - a.rankScore)
    .slice(0, maxCrossAnchors)
    .map((entry) => entry.anchor);
}
