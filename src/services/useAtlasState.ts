import { useMemo, useState } from 'react';
import rawStarterSeeds from '../data/starter-seeds.json';
import {
  computeGraphMetrics,
  computeLinkDistancePx,
  type ComputedNodeMetrics,
  type NodeVisualCategory,
} from '../engine';
import {
  SessionContextSchema,
  StarterCatalogSchema,
  type KnowledgeGraph,
  type KnowledgeNode,
  type SessionContext,
} from '../schema';

export type { ComputedNodeMetrics, NodeVisualCategory };
export { computeLinkDistancePx };

export type AtlasSummaryStats = {
  totalNodes: number;
  masteredCount: number;
  reviewDueCount: number;
  scaffoldCount: number;
  frontierCount: number;
};

const VALIDATED_CATALOG = StarterCatalogSchema.parse(rawStarterSeeds);

export function getStarterCartridges(): KnowledgeGraph[] {
  return VALIDATED_CATALOG.cartridges;
}

export function useAtlasState() {
  const cartridges = VALIDATED_CATALOG.cartridges;
  const [activeGraphId, setActiveGraphId] = useState<string>(cartridges[0]!.id);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [socraticStrict, setSocraticStrict] = useState<boolean>(true);

  const activeGraph = useMemo<KnowledgeGraph>(() => {
    return cartridges.find((c) => c.id === activeGraphId) ?? cartridges[0]!;
  }, [cartridges, activeGraphId]);

  const nodeMetrics = useMemo<Map<string, ComputedNodeMetrics>>(() => {
    return computeGraphMetrics(activeGraph);
  }, [activeGraph]);

  const summaryStats = useMemo<AtlasSummaryStats>(() => {
    let masteredCount = 0;
    let reviewDueCount = 0;
    let scaffoldCount = 0;
    let frontierCount = 0;

    for (const metrics of nodeMetrics.values()) {
      switch (metrics.visualCategory) {
        case 'VISITED_MASTERED':
          masteredCount += 1;
          break;
        case 'VISITED_REVIEW_DUE':
          reviewDueCount += 1;
          break;
        case 'UNVISITED_SCAFFOLD':
          scaffoldCount += 1;
          break;
        case 'UNVISITED_FRONTIER':
          frontierCount += 1;
          break;
        case 'VISITED_LEARNING':
          break;
      }
    }

    return {
      totalNodes: activeGraph.nodes.length,
      masteredCount,
      reviewDueCount,
      scaffoldCount,
      frontierCount,
    };
  }, [activeGraph.nodes.length, nodeMetrics]);

  const selectedNode = useMemo<KnowledgeNode | null>(() => {
    if (!selectedNodeId) return null;
    return activeGraph.nodes.find((n) => n.id === selectedNodeId) ?? null;
  }, [activeGraph.nodes, selectedNodeId]);

  const selectedMetrics = useMemo<ComputedNodeMetrics | null>(() => {
    if (!selectedNodeId) return null;
    return nodeMetrics.get(selectedNodeId) ?? null;
  }, [nodeMetrics, selectedNodeId]);

  const selectedSessionContext = useMemo<SessionContext | null>(() => {
    if (!selectedNode || !selectedMetrics) return null;
    return SessionContextSchema.parse({
      targetNode: {
        id: selectedNode.id,
        label: selectedNode.label,
        summary: selectedNode.summary,
        currentProficiency: selectedNode.proficiency.score,
        semanticDistanceFromFrontier: selectedMetrics.semanticDistance,
        retentionProbability: selectedMetrics.retentionProbability,
        existingMisconceptions: selectedNode.misconceptions,
      },
      anchorNodes: selectedMetrics.anchorNodes,
      sessionMode: selectedMetrics.recommendedMode,
      pedagogicalConstraints: {
        audienceLevel: activeGraph.defaultAudienceLevel,
        socraticStrict,
        maxTurnsBeforeDiagnostic: 4,
      },
    });
  }, [activeGraph.defaultAudienceLevel, selectedMetrics, selectedNode, socraticStrict]);

  const selectCartridge = (graphId: string) => {
    setActiveGraphId(graphId);
    setSelectedNodeId(null);
  };

  return {
    cartridges,
    activeGraph,
    nodeMetrics,
    summaryStats,
    selectedNodeId,
    selectedNode,
    selectedMetrics,
    selectedSessionContext,
    socraticStrict,
    setSocraticStrict,
    selectCartridge,
    selectNode: setSelectedNodeId,
  };
}
