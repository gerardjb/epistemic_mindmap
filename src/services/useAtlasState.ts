import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { generateBridgeNodes, generateKnowledgeCartridge } from '../agents';
import rawStarterSeeds from '../data/starter-seeds.json';
import {
  MASTERY_THRESHOLD,
  RADIAL_FRONTIER_OUTER_PX,
  RADIAL_SCAFFOLD_BOUNDARY_PX,
  RIGOR_TIER_META,
  addBridgePathToGraph,
  addCandidateNodesToGraph,
  addFreeformTopicToGraph,
  addPrerequisiteChainToGraph,
  applyCartographerDiffToGraph,
  assessTopicFitInGraph,
  buildNodeEmbeddingText,
  buildSpaceConstellation,
  computeEffectiveLinkDistancePx,
  computeGamificationSummary,
  computeGraphMetrics,
  computeLinkDistancePx,
  computePrerequisiteEntryRoots,
  computeRadialTargetRadiusPx,
  enforceTranscriptMasteryFloor,
  evaluateAdaptiveRigorShift,
  isAdaptiveRigorEnabled,
  isConfidenceCalibrated,
  isMastered,
  mergeNodeEmbeddingsIntoGraph,
  needsReview,
  removeNodeFromGraph,
  resolveEffectiveGamificationLevel,
  resolveSpaceRigor,
  selectCrossSpaceAnchors,
  type AddBridgePathResult,
  type AddFreeformTopicResult,
  type AddPrerequisiteChainResult,
  type ComputedNodeMetrics,
  type ConstellationSpaceEdge,
  type ConstellationSpaceNode,
  type NodeVisualCategory,
  type RigorShiftDecision,
  type RigorTierMeta,
  type SpaceConstellationData,
  type TopicGraphFitAssessment,
} from '../engine';
import {
  GraphSchema,
  ProfileMetadataSchema,
  SessionContextSchema,
  SessionRecordSchema,
  SpaceLinkSchema,
  StarterCatalogSchema,
  type AudienceLevel,
  type CandidateNode,
  type CartographerDiff,
  type ChallengeFormat,
  type ChatMessage,
  type GamificationLevel,
  type GamificationSummary,
  type KnowledgeGraph,
  type KnowledgeNode,
  type PracticeAttemptSummary,
  type ProfileMetadata,
  type ProviderId,
  type RigorLevel,
  type SelfConfidence,
  type SessionContext,
  type SessionMode,
  type SessionRecord,
  type SpaceLink,
  type SpaceLinkRelation,
} from '../schema';
import {
  downloadCartridgeFile,
  downloadProfileBackupFile,
  exportCartridgeJson,
  exportProfileBackupJson,
  getDefaultAtlasStore,
  importCartridgeJson,
  parseProfileBackupJson,
  resolveDefaultCartridgeId,
  setStoredActiveProfileId,
  type AtlasPersistenceStore,
} from '../storage';
import {
  getDefaultEmbedderClient,
  type EmbedderClient,
  type EmbedderStatus,
} from './embedderClient';

export type {
  ComputedNodeMetrics,
  ConstellationSpaceEdge,
  ConstellationSpaceNode,
  EmbedderStatus,
  NodeVisualCategory,
  RigorShiftDecision,
  RigorTierMeta,
  SpaceConstellationData,
  TopicGraphFitAssessment,
};
export {
  MASTERY_THRESHOLD,
  RADIAL_FRONTIER_OUTER_PX,
  RADIAL_SCAFFOLD_BOUNDARY_PX,
  RIGOR_TIER_META,
  computeEffectiveLinkDistancePx,
  computeLinkDistancePx,
  computePrerequisiteEntryRoots,
  computeRadialTargetRadiusPx,
  isConfidenceCalibrated,
};

export type ExploreFreeformTopicResult =
  | (AddFreeformTopicResult & { needsSpaceDecision?: false })
  | {
      needsSpaceDecision: true;
      topic: string;
      activeGraphId: string;
      activeGraphTitle: string;
      embedding?: number[];
      fit: TopicGraphFitAssessment;
      graph: KnowledgeGraph;
      nodeId: '';
      created: false;
      semanticDistance: number;
      recommendedMode: 'FRONTIER';
    };

export type AtlasSummaryStats = {
  totalNodes: number;
  masteredCount: number;
  reviewDueCount: number;
  scaffoldCount: number;
  frontierCount: number;
};

export type GraphSpaceSummary = {
  graphId: string;
  title: string;
  totalNodes: number;
  visitedCount: number;
  masteredCount: number;
  reviewDueCount: number;
};

export type AtlasStatusNotice = {
  type: 'success' | 'error';
  message: string;
};

export type SessionEvaluationOutcome = {
  beforeNode: KnowledgeNode;
  afterNode: KnowledgeNode;
  updatedGraph: KnowledgeGraph;
  rigorShift?: RigorShiftDecision;
};

export type UseAtlasStateOptions = {
  store?: AtlasPersistenceStore;
  embedder?: EmbedderClient;
  autoEmbedMissing?: boolean;
};

const VALIDATED_CATALOG = StarterCatalogSchema.parse(rawStarterSeeds);

export function getStarterCartridges(): KnowledgeGraph[] {
  return VALIDATED_CATALOG.cartridges;
}

function buildFallbackInitialProfiles(): ProfileMetadata[] {
  const nowIso = new Date().toISOString();
  return VALIDATED_CATALOG.cartridges.map((cartridge, idx) => {
    const isYouth =
      cartridge.defaultAudienceLevel === 'child_elementary' ||
      cartridge.defaultAudienceLevel === 'youth_middle_high';
    return ProfileMetadataSchema.parse({
      profileId: isYouth ? `profile_kids_${idx}` : `profile_adult_${idx}`,
      name: isYouth ? 'Kids' : idx === 0 ? 'Adult Technical' : `Learner ${idx + 1}`,
      audienceLevel: cartridge.defaultAudienceLevel,
      socraticStrict: true,
      activeGraphId: cartridge.id,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  });
}

function isAtlasStore(value: unknown): value is AtlasPersistenceStore {
  return (
    typeof value === 'object' &&
    value !== null &&
    'ensureSeededProfiles' in value &&
    typeof (value as AtlasPersistenceStore).ensureSeededProfiles === 'function'
  );
}

export function useAtlasState(storeOrOptions?: AtlasPersistenceStore | UseAtlasStateOptions) {
  const options: UseAtlasStateOptions = isAtlasStore(storeOrOptions)
    ? { store: storeOrOptions }
    : (storeOrOptions ?? {});

  const store = useMemo(() => options.store ?? getDefaultAtlasStore(), [options.store]);
  const embedder = useMemo(() => options.embedder ?? getDefaultEmbedderClient(), [options.embedder]);
  const autoEmbedMissing = options.autoEmbedMissing ?? true;

  const initialProfiles = useMemo(() => buildFallbackInitialProfiles(), []);
  const initialDefaultCartridge = useMemo(() => {
    const preferredId = resolveDefaultCartridgeId();
    return (
      (preferredId ? VALIDATED_CATALOG.cartridges.find((c) => c.id === preferredId) : undefined) ??
      VALIDATED_CATALOG.cartridges[0]!
    );
  }, []);
  const initialDefaultProfile = useMemo(
    () =>
      initialProfiles.find((p) => p.activeGraphId === initialDefaultCartridge.id) ??
      initialProfiles[0]!,
    [initialDefaultCartridge.id, initialProfiles],
  );

  const [profiles, setProfiles] = useState<ProfileMetadata[]>(() => initialProfiles);
  const [activeProfileId, setActiveProfileId] = useState<string>(
    () => initialDefaultProfile.profileId,
  );
  const [graphs, setGraphs] = useState<KnowledgeGraph[]>(() => [initialDefaultCartridge]);
  const [spaceLinks, setSpaceLinks] = useState<SpaceLink[]>([]);
  const [profileSessions, setProfileSessions] = useState<SessionRecord[]>([]);
  const [activeGraphId, setActiveGraphId] = useState<string>(initialDefaultCartridge.id);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [isChallengeOpen, setIsChallengeOpen] = useState<boolean>(false);
  const [isPrimerOpen, setIsPrimerOpen] = useState<boolean>(false);
  const [isHydrated, setIsHydrated] = useState<boolean>(false);
  const [isExploringTopic, setIsExploringTopic] = useState<boolean>(false);
  const [isSpawningBridge, setIsSpawningBridge] = useState<boolean>(false);
  const [isGeneratingCartridge, setIsGeneratingCartridge] = useState<boolean>(false);
  const [selectedNodeSessions, setSelectedNodeSessions] = useState<SessionRecord[]>([]);
  const [lastRigorShift, setLastRigorShift] = useState<RigorShiftDecision | null>(null);
  const [statusNotice, setStatusNotice] = useState<AtlasStatusNotice | null>(null);
  const [embedderStatus, setEmbedderStatus] = useState<EmbedderStatus>(() => ({
    state: embedder.isSupported ? 'idle' : 'unavailable',
    progress: 0,
    embeddedCount: 0,
    totalCount: initialDefaultCartridge.nodes.length,
  }));

  const activeGraphRef = useRef<KnowledgeGraph>(initialDefaultCartridge);
  const activeProfileRef = useRef<ProfileMetadata>(initialDefaultProfile);
  const activeProfileIdRef = useRef<string>(activeProfileId);
  const embeddingInFlightKeyRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    // Politely request persistent browser storage so mobile/Safari browsers are less likely
    // to evict IndexedDB knowledge graphs under disk pressure.
    try {
      if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
        void navigator.storage.persist().catch(() => {});
      }
    } catch {
      // Ignore environments without StorageManager
    }

    async function hydrate() {
      try {
        const seeded = await store.ensureSeededProfiles(VALIDATED_CATALOG.cartridges);
        if (cancelled) return;
        setProfiles(seeded.profiles);
        setActiveProfileId(seeded.activeProfile.profileId);
        activeProfileIdRef.current = seeded.activeProfile.profileId;
        setGraphs(seeded.graphs);
        const [loadedLinks, loadedSessions] = await Promise.all([
          store.listSpaceLinksForProfile(seeded.activeProfile.profileId),
          store.listSessionsForProfile(seeded.activeProfile.profileId),
        ]);
        if (cancelled) return;
        setSpaceLinks(loadedLinks);
        setProfileSessions(loadedSessions);
        const targetGraph =
          seeded.graphs.find((g) => g.id === seeded.activeProfile.activeGraphId) ??
          seeded.graphs[0]!;
        setActiveGraphId(targetGraph.id);
        setIsHydrated(true);
      } catch (error) {
        if (cancelled) return;
        setStatusNotice({
          type: 'error',
          message:
            error instanceof Error
              ? `Failed to hydrate local IndexedDB storage: ${error.message}`
              : 'Failed to hydrate local storage.',
        });
        setIsHydrated(true);
      }
    }

    void hydrate();
    return () => {
      cancelled = true;
      if (embeddingInFlightKeyRef.current === missingEmbeddingKey) {
        embeddingInFlightKeyRef.current = null;
      }
    };
  }, [store]);

  useEffect(() => {
    setIsPrimerOpen(false);
    setLastRigorShift(null);
  }, [activeGraphId, activeProfileId]);

  const activeProfile = useMemo<ProfileMetadata>(() => {
    const resolved = profiles.find((p) => p.profileId === activeProfileId) ?? profiles[0]!;
    activeProfileRef.current = resolved;
    activeProfileIdRef.current = resolved.profileId;
    return resolved;
  }, [profiles, activeProfileId]);

  const activeGraph = useMemo<KnowledgeGraph>(() => {
    const resolved = graphs.find((g) => g.id === activeGraphId) ?? graphs[0]!;
    activeGraphRef.current = resolved;
    return resolved;
  }, [graphs, activeGraphId]);

  const activeSpaceRigor = useMemo<RigorLevel>(() => resolveSpaceRigor(activeGraph), [activeGraph]);
  const activeSpaceAdaptiveRigor = useMemo<boolean>(
    () => isAdaptiveRigorEnabled(activeGraph),
    [activeGraph],
  );

  // Lazily recompute any missing 384-dim embeddings off-main-thread via the Web Worker
  // and cache them into IndexedDB (cartridge .json exports remain stripped by default).
  const missingEmbeddingNodeIds = useMemo(
    () =>
      activeGraph.nodes
        .filter((node) => !Array.isArray(node.embedding) || node.embedding.length === 0)
        .map((node) => node.id),
    [activeGraph.nodes],
  );

  const missingEmbeddingKey = `${activeProfile.profileId}::${activeGraph.id}::${missingEmbeddingNodeIds.join(',')}`;

  useEffect(() => {
    const totalCount = activeGraph.nodes.length;
    const embeddedCount = totalCount - missingEmbeddingNodeIds.length;

    if (!isHydrated) return;

    if (missingEmbeddingNodeIds.length === 0) {
      setEmbedderStatus({
        state: 'ready',
        progress: 100,
        embeddedCount: totalCount,
        totalCount,
      });
      return;
    }

    const isDataSaver =
      typeof navigator !== 'undefined' &&
      Boolean(
        (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData,
      );

    if (!autoEmbedMissing || !embedder.isSupported || isDataSaver) {
      setEmbedderStatus({
        state: 'unavailable',
        progress: totalCount > 0 ? Math.round((embeddedCount / totalCount) * 100) : 0,
        embeddedCount,
        totalCount,
        detail: isDataSaver
          ? 'Data-saver mode: using fast topological distance'
          : 'Using deterministic topological distance fallback',
      });
      return;
    }

    if (embeddingInFlightKeyRef.current === missingEmbeddingKey) {
      return;
    }
    embeddingInFlightKeyRef.current = missingEmbeddingKey;

    let cancelled = false;
    const targetProfileId = activeProfile.profileId;
    const targetGraphId = activeGraph.id;
    const itemsToEmbed = activeGraph.nodes
      .filter((node) => missingEmbeddingNodeIds.includes(node.id))
      .map((node) => ({
        id: node.id,
        text: buildNodeEmbeddingText(node),
      }));

    setEmbedderStatus({
      state: 'loading_model',
      progress: 0,
      embeddedCount,
      totalCount,
      detail: 'Loading local MiniLM-L6-v2 embedder...',
    });

    void (async () => {
      try {
        const computed = await embedder.embedBatch(itemsToEmbed, (progressEvent) => {
          if (cancelled) return;
          if (progressEvent.stage === 'loading_model') {
            setEmbedderStatus({
              state: 'loading_model',
              progress: progressEvent.progress,
              embeddedCount,
              totalCount,
              detail: progressEvent.file
                ? `Downloading ${progressEvent.file} (${progressEvent.progress}%)`
                : `Loading MiniLM-L6-v2 (${progressEvent.progress}%)`,
            });
          } else if (progressEvent.stage === 'embedding') {
            const doneNow = embeddedCount + (progressEvent.completed ?? 0);
            setEmbedderStatus({
              state: 'embedding',
              progress: Math.round((doneNow / Math.max(1, totalCount)) * 100),
              embeddedCount: doneNow,
              totalCount,
              detail: `Embedding concepts (${doneNow}/${totalCount})`,
            });
          }
        });

        if (cancelled) return;

        // Only apply to active state if we are still on the same profile & graph.
        if (
          activeProfileIdRef.current === targetProfileId &&
          activeGraphRef.current.id === targetGraphId
        ) {
          const merged = mergeNodeEmbeddingsIntoGraph(activeGraphRef.current, computed);
          activeGraphRef.current = merged;
          setGraphs((prev) => prev.map((g) => (g.id === merged.id ? merged : g)));
          await store.saveGraphForProfile(targetProfileId, merged);
          setEmbedderStatus({
            state: 'ready',
            progress: 100,
            embeddedCount: merged.nodes.length,
            totalCount: merged.nodes.length,
          });
        } else {
          const storedGraph = await store.getGraphForProfile(targetProfileId, targetGraphId);
          if (storedGraph) {
            const merged = mergeNodeEmbeddingsIntoGraph(storedGraph, computed);
            await store.saveGraphForProfile(targetProfileId, merged);
          }
        }
      } catch (error) {
        if (cancelled) return;
        setEmbedderStatus({
          state: 'unavailable',
          progress: totalCount > 0 ? Math.round((embeddedCount / totalCount) * 100) : 0,
          embeddedCount,
          totalCount,
          detail:
            error instanceof Error
              ? `Offline fallback (${error.message})`
              : 'Using topological fallback',
        });
      } finally {
        if (embeddingInFlightKeyRef.current === missingEmbeddingKey) {
          embeddingInFlightKeyRef.current = null;
        }
      }
    })();

    return () => {
      cancelled = true;
      if (embeddingInFlightKeyRef.current === missingEmbeddingKey) {
        embeddingInFlightKeyRef.current = null;
      }
    };
  }, [
    activeGraph.id,
    activeGraph.nodes,
    activeProfile.profileId,
    autoEmbedMissing,
    embedder,
    isHydrated,
    missingEmbeddingKey,
    missingEmbeddingNodeIds,
    store,
  ]);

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

  const graphSummaries = useMemo<Map<string, GraphSpaceSummary>>(() => {
    const now = new Date();
    const map = new Map<string, GraphSpaceSummary>();
    for (const graph of graphs) {
      let visitedCount = 0;
      let masteredCount = 0;
      let reviewDueCount = 0;
      for (const node of graph.nodes) {
        if (node.status === 'VISITED') {
          visitedCount += 1;
          if (needsReview(node, now)) {
            reviewDueCount += 1;
          } else if (isMastered(node)) {
            masteredCount += 1;
          }
        }
      }
      map.set(graph.id, {
        graphId: graph.id,
        title: graph.title,
        totalNodes: graph.nodes.length,
        visitedCount,
        masteredCount,
        reviewDueCount,
      });
    }
    return map;
  }, [graphs]);

  const activeSpaceLinks = useMemo<SpaceLink[]>(() => {
    const graphIdSet = new Set(graphs.map((g) => g.id));
    return spaceLinks.filter(
      (link) => graphIdSet.has(link.sourceGraphId) && graphIdSet.has(link.targetGraphId),
    );
  }, [graphs, spaceLinks]);

  const constellation = useMemo<SpaceConstellationData>(() => {
    return buildSpaceConstellation(graphs, activeSpaceLinks);
  }, [activeSpaceLinks, graphs]);

  const effectiveGamificationLevel = useMemo<GamificationLevel>(
    () => resolveEffectiveGamificationLevel(activeProfile),
    [activeProfile],
  );

  const gamificationSummary = useMemo<GamificationSummary>(
    () =>
      computeGamificationSummary({
        activeGraph,
        allGraphs: graphs,
        nodeMetrics,
        sessions: profileSessions,
        spaceLinks: activeSpaceLinks,
      }),
    [activeGraph, activeSpaceLinks, graphs, nodeMetrics, profileSessions],
  );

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
    const localAnchors = selectedMetrics.anchorNodes;
    const crossSpaceAnchors = activeProfile.crossSpaceAnchorsEnabled
      ? selectCrossSpaceAnchors(
          selectedNode,
          activeGraph,
          graphs,
          activeSpaceLinks,
          Math.max(0, Math.min(2, 4 - localAnchors.length)),
        )
      : [];
    const combinedAnchors = [...localAnchors, ...crossSpaceAnchors].slice(0, 4);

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
      anchorNodes: combinedAnchors,
      sessionMode: selectedMetrics.recommendedMode,
      pedagogicalConstraints: {
        audienceLevel: activeProfile.audienceLevel,
        rigorLevel: activeSpaceRigor,
        socraticStrict: activeProfile.socraticStrict,
        maxTurnsBeforeDiagnostic: 4,
      },
    });
  }, [
    activeGraph,
    activeProfile.audienceLevel,
    activeProfile.crossSpaceAnchorsEnabled,
    activeProfile.socraticStrict,
    activeSpaceLinks,
    activeSpaceRigor,
    graphs,
    selectedMetrics,
    selectedNode,
  ]);

  // Load recent persisted session evidence for the currently selected node.
  useEffect(() => {
    let cancelled = false;
    if (!isHydrated || !selectedNodeId) {
      setSelectedNodeSessions([]);
      return;
    }

    void (async () => {
      try {
        const records = await store.listSessionsForNode(
          activeProfile.profileId,
          activeGraph.id,
          selectedNodeId,
        );
        if (!cancelled) {
          setSelectedNodeSessions([...records].reverse());
        }
      } catch {
        if (!cancelled) {
          setSelectedNodeSessions([]);
        }
      }
    })();

    return () => {
      cancelled = true;
      if (embeddingInFlightKeyRef.current === missingEmbeddingKey) {
        embeddingInFlightKeyRef.current = null;
      }
    };
  }, [activeGraph.id, activeProfile.profileId, isHydrated, selectedNodeId, store]);

  const selectProfile = useCallback(
    async (profileId: string) => {
      const targetProfile = profiles.find((p) => p.profileId === profileId);
      if (!targetProfile) return;

      setSelectedNodeId(null);
      setIsChallengeOpen(false);
      setActiveProfileId(profileId);
      activeProfileIdRef.current = profileId;
      setStoredActiveProfileId(profileId);

      let profileGraphs = await store.listGraphsForProfile(profileId);
      if (activeProfileIdRef.current !== profileId) {
        return;
      }
      if (profileGraphs.length === 0) {
        const starter =
          VALIDATED_CATALOG.cartridges.find((c) => c.id === targetProfile.activeGraphId) ??
          VALIDATED_CATALOG.cartridges[0]!;
        const cloned = structuredClone(starter);
        await store.saveGraphForProfile(profileId, cloned);
        if (activeProfileIdRef.current !== profileId) {
          return;
        }
        profileGraphs = [cloned];
      }

      setGraphs(profileGraphs);
      const [profileLinks, loadedSessions] = await Promise.all([
        store.listSpaceLinksForProfile(profileId),
        store.listSessionsForProfile(profileId),
      ]);
      if (activeProfileIdRef.current !== profileId) {
        return;
      }
      setSpaceLinks(profileLinks);
      setProfileSessions(loadedSessions);
      const nextActiveGraph =
        profileGraphs.find((g) => g.id === targetProfile.activeGraphId) ?? profileGraphs[0]!;
      activeGraphRef.current = nextActiveGraph;
      setActiveGraphId(nextActiveGraph.id);
    },
    [profiles, store],
  );

  const selectCartridge = useCallback(
    async (graphId: string, options?: { selectNodeId?: string | null }) => {
      const existingInProfile = graphs.find((g) => g.id === graphId);
      if (existingInProfile) {
        activeGraphRef.current = existingInProfile;
        setActiveGraphId(existingInProfile.id);
        const requestedNodeId = options?.selectNodeId ?? null;
        const resolvedNodeId =
          requestedNodeId && existingInProfile.nodes.some((n) => n.id === requestedNodeId)
            ? requestedNodeId
            : null;
        setSelectedNodeId(resolvedNodeId);
        setIsChallengeOpen(false);
        setIsPrimerOpen(false);
        const updatedProfile = ProfileMetadataSchema.parse({
          ...activeProfile,
          activeGraphId: existingInProfile.id,
          updatedAt: new Date().toISOString(),
        });
        activeProfileRef.current = updatedProfile;
        setProfiles((prev) =>
          prev.map((p) => (p.profileId === updatedProfile.profileId ? updatedProfile : p)),
        );
        await store.saveProfile(updatedProfile);
        return;
      }

      const matchingProfile = profiles.find((p) => p.activeGraphId === graphId);
      if (matchingProfile) {
        await selectProfile(matchingProfile.profileId);
      }
    },
    [activeProfile, graphs, profiles, selectProfile, store],
  );

  const linkSpaces = useCallback(
    async (input: {
      sourceGraphId: string;
      targetGraphId: string;
      relation?: SpaceLinkRelation;
      targetNodeId?: string;
      targetNodeLabel?: string;
      note?: string;
    }): Promise<SpaceLink | null> => {
      if (!input.sourceGraphId || !input.targetGraphId || input.sourceGraphId === input.targetGraphId) {
        return null;
      }
      const targetProfileId = activeProfileRef.current.profileId;
      const existingLinks = await store.listSpaceLinksForProfile(targetProfileId);
      const duplicate = existingLinks.find(
        (link) =>
          link.sourceGraphId === input.sourceGraphId &&
          link.targetGraphId === input.targetGraphId &&
          (link.targetNodeId ?? '') === (input.targetNodeId ?? ''),
      );
      if (duplicate) {
        if (activeProfileIdRef.current === targetProfileId) {
          setSpaceLinks(existingLinks);
        }
        return duplicate;
      }

      const now = new Date();
      const created = SpaceLinkSchema.parse({
        id: `slink_${now.getTime().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        profileId: targetProfileId,
        sourceGraphId: input.sourceGraphId,
        targetGraphId: input.targetGraphId,
        ...(input.targetNodeId ? { targetNodeId: input.targetNodeId } : {}),
        ...(input.targetNodeLabel ? { targetNodeLabel: input.targetNodeLabel } : {}),
        relation: input.relation ?? 'related',
        ...(input.note?.trim() ? { note: input.note.trim().slice(0, 280) } : {}),
        createdAt: now.toISOString(),
      });

      await store.saveSpaceLink(created);
      if (activeProfileIdRef.current === targetProfileId) {
        setSpaceLinks((prev) => [...prev, created]);
      }
      return created;
    },
    [store],
  );

  const unlinkSpaces = useCallback(
    async (linkId: string): Promise<void> => {
      await store.deleteSpaceLink(linkId);
      setSpaceLinks((prev) => prev.filter((link) => link.id !== linkId));
    },
    [store],
  );

  const deleteCartridge = useCallback(
    async (graphId: string): Promise<boolean> => {
      if (graphs.length <= 1) {
        setStatusNotice({
          type: 'error',
          message: 'Cannot remove the only remaining Knowledge Space in this profile.',
        });
        return false;
      }

      const target = graphs.find((g) => g.id === graphId);
      if (!target) return false;

      const targetProfile = activeProfileRef.current;
      await store.deleteGraphForProfile(targetProfile.profileId, graphId);

      if (activeProfileIdRef.current !== targetProfile.profileId) {
        return true;
      }

      const remaining = graphs.filter((g) => g.id !== graphId);
      setGraphs(remaining);
      setSpaceLinks((prev) =>
        prev.filter((link) => link.sourceGraphId !== graphId && link.targetGraphId !== graphId),
      );
      setProfileSessions((prev) => prev.filter((session) => session.graphId !== graphId));

      if (activeGraphRef.current.id === graphId) {
        const nextActive = remaining[0]!;
        activeGraphRef.current = nextActive;
        setActiveGraphId(nextActive.id);
        setSelectedNodeId(null);
        setIsChallengeOpen(false);
        setIsPrimerOpen(false);

        const updatedProfile = ProfileMetadataSchema.parse({
          ...activeProfileRef.current,
          activeGraphId: nextActive.id,
          updatedAt: new Date().toISOString(),
        });
        activeProfileRef.current = updatedProfile;
        setProfiles((prev) =>
          prev.map((p) => (p.profileId === updatedProfile.profileId ? updatedProfile : p)),
        );
        await store.saveProfile(updatedProfile);
      }

      setStatusNotice({
        type: 'success',
        message: `Removed Knowledge Space "${target.title}" and its local session history.`,
      });
      return true;
    },
    [graphs, store],
  );

  const setSocraticStrict = useCallback(
    async (strict: boolean) => {
      const updatedProfile = ProfileMetadataSchema.parse({
        ...activeProfileRef.current,
        socraticStrict: strict,
        updatedAt: new Date().toISOString(),
      });
      activeProfileRef.current = updatedProfile;
      setProfiles((prev) =>
        prev.map((p) => (p.profileId === updatedProfile.profileId ? updatedProfile : p)),
      );
      await store.saveProfile(updatedProfile);
    },
    [store],
  );

  const setCrossSpaceAnchorsEnabled = useCallback(
    async (enabled: boolean) => {
      const updatedProfile = ProfileMetadataSchema.parse({
        ...activeProfileRef.current,
        crossSpaceAnchorsEnabled: enabled,
        updatedAt: new Date().toISOString(),
      });
      activeProfileRef.current = updatedProfile;
      setProfiles((prev) =>
        prev.map((p) => (p.profileId === updatedProfile.profileId ? updatedProfile : p)),
      );
      await store.saveProfile(updatedProfile);
    },
    [store],
  );

  const setGamificationLevel = useCallback(
    async (level: GamificationLevel) => {
      const updatedProfile = ProfileMetadataSchema.parse({
        ...activeProfileRef.current,
        gamificationLevel: level,
        updatedAt: new Date().toISOString(),
      });
      activeProfileRef.current = updatedProfile;
      setProfiles((prev) =>
        prev.map((p) => (p.profileId === updatedProfile.profileId ? updatedProfile : p)),
      );
      await store.saveProfile(updatedProfile);
    },
    [store],
  );

  const setFogOfWarEnabled = useCallback(
    async (enabled: boolean) => {
      const updatedProfile = ProfileMetadataSchema.parse({
        ...activeProfileRef.current,
        fogOfWarEnabled: enabled,
        updatedAt: new Date().toISOString(),
      });
      activeProfileRef.current = updatedProfile;
      setProfiles((prev) =>
        prev.map((p) => (p.profileId === updatedProfile.profileId ? updatedProfile : p)),
      );
      await store.saveProfile(updatedProfile);
    },
    [store],
  );

  const updateCartridgeMetadata = useCallback(
    async (
      graphId: string,
      updates: { title: string; description?: string },
    ): Promise<KnowledgeGraph | null> => {
      const cleanTitle = updates.title.trim();
      if (!cleanTitle) return null;

      const targetProfileId = activeProfileRef.current.profileId;
      const existing = graphs.find((g) => g.id === graphId);
      if (!existing) return null;

      const updatedGraph = GraphSchema.parse({
        ...existing,
        title: cleanTitle.slice(0, 120),
        description:
          updates.description !== undefined
            ? updates.description.trim().slice(0, 500)
            : existing.description,
      });

      await store.saveGraphForProfile(targetProfileId, updatedGraph);
      if (activeProfileIdRef.current !== targetProfileId) {
        return updatedGraph;
      }

      if (activeGraphRef.current.id === updatedGraph.id) {
        activeGraphRef.current = updatedGraph;
      }
      setGraphs((prev) => prev.map((g) => (g.id === updatedGraph.id ? updatedGraph : g)));
      setStatusNotice({
        type: 'success',
        message: `Updated Knowledge Space "${updatedGraph.title}".`,
      });
      return updatedGraph;
    },
    [graphs, store],
  );

  const createProfile = useCallback(
    async (input: { name: string; audienceLevel: AudienceLevel; starterCartridgeId?: string }) => {
      const cleanName = input.name.trim();
      if (!cleanName) return null;

      const starter =
        VALIDATED_CATALOG.cartridges.find((c) => c.id === input.starterCartridgeId) ??
        VALIDATED_CATALOG.cartridges.find((c) => c.defaultAudienceLevel === input.audienceLevel) ??
        VALIDATED_CATALOG.cartridges[0]!;

      const nowIso = new Date().toISOString();
      const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 20) || 'learner';
      const profileId = `profile_${slug}_${Date.now().toString(36)}`;
      const clonedStarter = structuredClone(starter);

      const newProfile = ProfileMetadataSchema.parse({
        profileId,
        name: cleanName,
        audienceLevel: input.audienceLevel,
        socraticStrict: true,
        activeGraphId: clonedStarter.id,
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      await store.saveProfile(newProfile);
      await store.saveGraphForProfile(profileId, clonedStarter);

      setProfiles((prev) => [...prev, newProfile]);
      setActiveProfileId(profileId);
      activeProfileIdRef.current = profileId;
      setStoredActiveProfileId(profileId);
      setGraphs([clonedStarter]);
      setSpaceLinks([]);
      setActiveGraphId(clonedStarter.id);
      setSelectedNodeId(null);
      setIsChallengeOpen(false);
      setStatusNotice({
        type: 'success',
        message: `Created profile "${cleanName}" with isolated local storage.`,
      });

      return newProfile;
    },
    [store],
  );

  const updateActiveProfileAudienceLevel = useCallback(
    async (audienceLevel: AudienceLevel) => {
      const updatedProfile = ProfileMetadataSchema.parse({
        ...activeProfileRef.current,
        audienceLevel,
        updatedAt: new Date().toISOString(),
      });
      activeProfileRef.current = updatedProfile;
      setProfiles((prev) =>
        prev.map((p) => (p.profileId === updatedProfile.profileId ? updatedProfile : p)),
      );
      await store.saveProfile(updatedProfile);
    },
    [store],
  );

  const deleteProfile = useCallback(
    async (profileId: string) => {
      if (profiles.length <= 1) {
        setStatusNotice({
          type: 'error',
          message: 'Cannot delete the only remaining local profile.',
        });
        return;
      }

      const target = profiles.find((p) => p.profileId === profileId);
      if (!target) return;

      await store.deleteProfile(profileId);
      const remaining = profiles.filter((p) => p.profileId !== profileId);
      setProfiles(remaining);

      if (activeProfile.profileId === profileId) {
        const nextProfile = remaining[0]!;
        setActiveProfileId(nextProfile.profileId);
        activeProfileIdRef.current = nextProfile.profileId;
        setStoredActiveProfileId(nextProfile.profileId);
        setSelectedNodeId(null);
        setIsChallengeOpen(false);
        const nextGraphs = await store.listGraphsForProfile(nextProfile.profileId);
        const nextLinks = await store.listSpaceLinksForProfile(nextProfile.profileId);
        setGraphs(nextGraphs);
        setSpaceLinks(nextLinks);
        const nextActive =
          nextGraphs.find((g) => g.id === nextProfile.activeGraphId) ?? nextGraphs[0]!;
        setActiveGraphId(nextActive.id);
      }

      setStatusNotice({
        type: 'success',
        message: `Deleted profile "${target.name}" and its local IndexedDB data.`,
      });
    },
    [activeProfile.profileId, profiles, store],
  );

  const loadStarterCartridgeIntoProfile = useCallback(
    async (starterId: string) => {
      const starter = VALIDATED_CATALOG.cartridges.find((c) => c.id === starterId);
      if (!starter) return;

      const currentProfile = activeProfileRef.current;
      const existing = graphs.find((g) => g.id === starter.id);
      const targetGraph = existing ?? structuredClone(starter);

      if (!existing) {
        await store.saveGraphForProfile(currentProfile.profileId, targetGraph);
        setGraphs((prev) => [...prev, targetGraph]);
      }

      setActiveGraphId(targetGraph.id);
      setSelectedNodeId(null);
      setIsChallengeOpen(false);

      const updatedProfile = ProfileMetadataSchema.parse({
        ...activeProfileRef.current,
        activeGraphId: targetGraph.id,
        updatedAt: new Date().toISOString(),
      });
      activeProfileRef.current = updatedProfile;
      setProfiles((prev) =>
        prev.map((p) => (p.profileId === updatedProfile.profileId ? updatedProfile : p)),
      );
      await store.saveProfile(updatedProfile);
    },
    [graphs, store],
  );

  const resetActiveGraphToStarter = useCallback(async () => {
    const starter = VALIDATED_CATALOG.cartridges.find((c) => c.id === activeGraphRef.current.id);
    if (!starter) {
      setStatusNotice({
        type: 'error',
        message: 'Only built-in starter cartridges can be reset to seed state.',
      });
      return;
    }

    const targetProfileId = activeProfileRef.current.profileId;
    const freshCopy = structuredClone(starter);
    activeGraphRef.current = freshCopy;
    setGraphs((prev) => prev.map((g) => (g.id === freshCopy.id ? freshCopy : g)));
    setSelectedNodeId(null);
    setIsChallengeOpen(false);
    setIsPrimerOpen(false);
    await store.saveGraphForProfile(targetProfileId, freshCopy);
    await store.deleteGraphArtifacts(targetProfileId, freshCopy.id);
    setProfileSessions((prev) => prev.filter((session) => session.graphId !== freshCopy.id));
    setStatusNotice({
      type: 'success',
      message: `Reset "${freshCopy.title}" back to its starter seed state.`,
    });
  }, [store]);

  const updateActiveGraphRigor = useCallback(
    async (updates: { rigorLevel?: RigorLevel; adaptiveRigor?: boolean }): Promise<KnowledgeGraph> => {
      const targetProfileId = activeProfileRef.current.profileId;
      const current = activeGraphRef.current;
      const rigorChanged =
        updates.rigorLevel !== undefined && updates.rigorLevel !== current.rigorLevel;
      const updatedGraph = GraphSchema.parse({
        ...current,
        ...(updates.rigorLevel !== undefined ? { rigorLevel: updates.rigorLevel } : {}),
        ...(updates.adaptiveRigor !== undefined ? { adaptiveRigor: updates.adaptiveRigor } : {}),
        ...(rigorChanged ? { rigorUpdatedAt: new Date().toISOString() } : {}),
      });
      await store.saveGraphForProfile(targetProfileId, updatedGraph);
      if (activeProfileIdRef.current === targetProfileId) {
        activeGraphRef.current = updatedGraph;
        setGraphs((prev) => prev.map((g) => (g.id === updatedGraph.id ? updatedGraph : g)));
        if (rigorChanged) {
          setLastRigorShift(null);
        }
      }
      return updatedGraph;
    },
    [store],
  );

  const dismissRigorShift = useCallback(() => {
    setLastRigorShift(null);
  }, []);

  const applySessionEvaluation = useCallback(
    async (params: {
      diff: CartographerDiff;
      messages: readonly ChatMessage[];
      mode: SessionMode;
      format?: ChallengeFormat;
      practiceSummary?: PracticeAttemptSummary;
      providerId: ProviderId;
      selfConfidence?: SelfConfidence;
      acceptedCandidateIds?: readonly string[];
      now?: Date;
    }): Promise<SessionEvaluationOutcome> => {
      const targetProfileId = activeProfileRef.current.profileId;
      const currentGraph = activeGraphRef.current;
      const beforeNode = currentGraph.nodes.find((n) => n.id === params.diff.targetNodeId);
      if (!beforeNode) {
        throw new Error(`Node "${params.diff.targetNodeId}" not found in active graph.`);
      }

      const now = params.now ?? new Date();
      const format: ChallengeFormat = params.format ?? 'socratic';
      const safeDiff = enforceTranscriptMasteryFloor(params.diff, params.messages, format);
      let updatedGraph = applyCartographerDiffToGraph(currentGraph, safeDiff, {
        now,
        acceptedCandidateIds: params.acceptedCandidateIds,
        format,
        practiceSummary: params.practiceSummary,
      });

      const sessionRecord = SessionRecordSchema.parse({
        id: `sess_${now.getTime().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
        profileId: targetProfileId,
        graphId: updatedGraph.id,
        targetNodeId: safeDiff.targetNodeId,
        mode: params.mode,
        ...(params.format ? { format: params.format } : {}),
        ...(params.practiceSummary ? { practiceSummary: params.practiceSummary } : {}),
        providerId: params.providerId,
        messages: [...params.messages],
        diff: safeDiff,
        ...(params.selfConfidence ? { selfConfidence: params.selfConfidence } : {}),
        completedAt: now.toISOString(),
      });
      await store.saveSessionRecord(sessionRecord);

      const allProfileSessions = await store.listSessionsForProfile(targetProfileId);
      const spaceSessions = allProfileSessions.filter((s) => s.graphId === updatedGraph.id);
      const rigorDecision = evaluateAdaptiveRigorShift({
        currentRigor: resolveSpaceRigor(updatedGraph),
        adaptiveRigor: isAdaptiveRigorEnabled(updatedGraph),
        rigorUpdatedAt: updatedGraph.rigorUpdatedAt,
        recentSpaceSessions: spaceSessions,
      });

      if (rigorDecision.direction !== 'unchanged') {
        updatedGraph = GraphSchema.parse({
          ...updatedGraph,
          rigorLevel: rigorDecision.nextRigor,
          rigorUpdatedAt: now.toISOString(),
        });
        if (activeProfileIdRef.current === targetProfileId) {
          setLastRigorShift(rigorDecision);
        }
      }

      const afterNode = updatedGraph.nodes.find((n) => n.id === safeDiff.targetNodeId)!;
      activeGraphRef.current = updatedGraph;
      setGraphs((prev) => prev.map((g) => (g.id === updatedGraph.id ? updatedGraph : g)));
      await store.saveGraphForProfile(targetProfileId, updatedGraph);
      setSelectedNodeSessions((prev) => [sessionRecord, ...prev]);
      if (activeProfileIdRef.current === targetProfileId) {
        setProfileSessions(allProfileSessions);
      }

      return {
        beforeNode,
        afterNode,
        updatedGraph,
        ...(rigorDecision.direction !== 'unchanged' ? { rigorShift: rigorDecision } : {}),
      };
    },
    [store],
  );

  const addProposedCandidatesToGraph = useCallback(
    async (targetNodeId: string, candidates: readonly CandidateNode[]): Promise<KnowledgeGraph> => {
      const currentGraph = activeGraphRef.current;
      const updatedGraph = addCandidateNodesToGraph(currentGraph, targetNodeId, candidates);
      activeGraphRef.current = updatedGraph;
      setGraphs((prev) => prev.map((g) => (g.id === updatedGraph.id ? updatedGraph : g)));
      await store.saveGraphForProfile(activeProfileRef.current.profileId, updatedGraph);
      return updatedGraph;
    },
    [store],
  );

  /**
   * Deterministically inserts an ordered staircase of inward prerequisite nodes
   * (`P1 -> P2 -> ... -> Pk -> targetNodeId`) onto the active graph, even on a 100% naive map
   * with zero visited anchors, and persists to IndexedDB.
   */
  const addPrerequisiteChainToActiveGraph = useCallback(
    async (
      targetNodeId: string,
      prerequisites: readonly CandidateNode[],
    ): Promise<AddPrerequisiteChainResult> => {
      const targetProfileId = activeProfileRef.current.profileId;
      const currentGraph = activeGraphRef.current;
      const targetNode = currentGraph.nodes.find((n) => n.id === targetNodeId);

      const result = addPrerequisiteChainToGraph(currentGraph, targetNodeId, prerequisites);
      activeGraphRef.current = result.graph;
      setGraphs((prev) => prev.map((g) => (g.id === result.graph.id ? result.graph : g)));
      await store.saveGraphForProfile(targetProfileId, result.graph);

      if (result.addedNodeIds.length > 0 && targetNode) {
        setStatusNotice({
          type: 'success',
          message: `Added ${result.addedNodeIds.length} prerequisite foundation node${
            result.addedNodeIds.length === 1 ? '' : 's'
          } leading into "${targetNode.label}".`,
        });
      }

      return result;
    },
    [store],
  );

  const removeNode = useCallback(
    async (nodeId: string): Promise<KnowledgeGraph> => {
      const currentGraph = activeGraphRef.current;
      const target = currentGraph.nodes.find((n) => n.id === nodeId);
      if (!target) return currentGraph;

      const targetProfileId = activeProfileRef.current.profileId;
      const updatedGraph = removeNodeFromGraph(currentGraph, nodeId);
      activeGraphRef.current = updatedGraph;
      setGraphs((prev) => prev.map((g) => (g.id === updatedGraph.id ? updatedGraph : g)));
      await store.saveGraphForProfile(targetProfileId, updatedGraph);
      await store.deleteNodeArtifacts(targetProfileId, updatedGraph.id, nodeId);

      setSelectedNodeId((prev) => (prev === nodeId ? null : prev));
      setIsChallengeOpen(false);
      setIsPrimerOpen(false);
      setStatusNotice({
        type: 'success',
        message: `Removed "${target.label}" from "${updatedGraph.title}".`,
      });
      return updatedGraph;
    },
    [store],
  );

  /**
   * Generates and places ordered stepping-stone bridge nodes spanning a known/visited
   * anchor node and an unvisited frontier node. Embeds the new bridge concepts off-main-thread
   * via the MiniLM Web Worker when available, falls back cleanly to normalized interpolation
   * or scaffold link weights otherwise, and persists to IndexedDB.
   */
  const spawnBridgeToNode = useCallback(
    async (params: {
      targetNodeId: string;
      anchorNodeId?: string;
      stepCount?: number;
      providerId: ProviderId;
      modelId?: string;
      fallbackModelIds?: readonly string[];
      routingMode?: 'auto' | 'manual';
      apiKey?: string | null;
    }): Promise<(AddBridgePathResult & { stepNodes: KnowledgeNode[] }) | null> => {
      const currentGraph = activeGraphRef.current;
      const targetNode = currentGraph.nodes.find((n) => n.id === params.targetNodeId);
      if (!targetNode) return null;

      const visitedNodes = currentGraph.nodes
        .filter((n) => n.status === 'VISITED' && n.id !== targetNode.id)
        .sort((a, b) => b.proficiency.score - a.proficiency.score);

      const anchorNode =
        (params.anchorNodeId
          ? visitedNodes.find((n) => n.id === params.anchorNodeId)
          : undefined) ?? visitedNodes[0];

      if (!anchorNode) {
        setStatusNotice({
          type: 'error',
          message: 'Visit at least one concept first before generating a stepping-stone bridge.',
        });
        return null;
      }

      const targetProfileId = activeProfileRef.current.profileId;
      const targetGraphId = currentGraph.id;
      const targetAudienceLevel = activeProfileRef.current.audienceLevel;

      setIsSpawningBridge(true);
      try {
        const proposal = await generateBridgeNodes({
          anchorNode,
          targetNode,
          audienceLevel: targetAudienceLevel,
          rigorLevel: resolveSpaceRigor(currentGraph),
          existingNodeIds: currentGraph.nodes.map((n) => n.id),
          stepCount: params.stepCount ?? 2,
          providerId: params.providerId,
          modelId: params.modelId,
          fallbackModelIds: params.fallbackModelIds,
          routingMode: params.routingMode,
          apiKey: params.apiKey,
        });

        let embeddingsById: Record<string, number[]> | undefined;
        if (embedder.isSupported) {
          try {
            embeddingsById = await embedder.embedBatch(
              proposal.steps.map((step) => ({
                id: step.id,
                text: buildNodeEmbeddingText(step),
              })),
            );
          } catch {
            // Gracefully fall back to normalized endpoint interpolation / scaffold weights
            embeddingsById = undefined;
          }
        }

        const isStillActive =
          activeProfileIdRef.current === targetProfileId &&
          activeGraphRef.current.id === targetGraphId;

        const baseGraph = isStillActive
          ? activeGraphRef.current
          : await store.getGraphForProfile(targetProfileId, targetGraphId);
        if (!baseGraph) return null;

        const result = addBridgePathToGraph(baseGraph, proposal, embeddingsById);
        await store.saveGraphForProfile(targetProfileId, result.graph);

        if (
          activeProfileIdRef.current === targetProfileId &&
          activeGraphRef.current.id === targetGraphId
        ) {
          activeGraphRef.current = result.graph;
          setGraphs((prev) => prev.map((g) => (g.id === result.graph.id ? result.graph : g)));
        }

        const stepNodeIds = result.chainNodeIds.slice(1, -1);
        const stepNodes = stepNodeIds
          .map((id) => result.graph.nodes.find((n) => n.id === id))
          .filter((n): n is KnowledgeNode => Boolean(n));

        if (activeProfileIdRef.current === targetProfileId) {
          setStatusNotice({
            type: 'success',
            message: `Spawned ${stepNodes.length} stepping-stone bridge node${
              stepNodes.length === 1 ? '' : 's'
            } spanning "${anchorNode.label}" → "${targetNode.label}".`,
          });
        }

        return {
          ...result,
          stepNodes,
        };
      } catch (error) {
        setStatusNotice({
          type: 'error',
          message:
            error instanceof Error
              ? `Bridge generation failed: ${error.message}`
              : 'Failed to generate stepping-stone bridge nodes.',
        });
        return null;
      } finally {
        setIsSpawningBridge(false);
      }
    },
    [embedder, store],
  );

  /**
   * Free-Form "Explore related topic" pathway:
   * Embeds the topic locally via the Web Worker (reusing a precomputed embedding if provided,
   * or falling back cleanly if offline). When embeddings are ready and `forcePlace` is not set,
   * checks semantic fit against every embedded node in the active graph: if even the single
   * closest node is below the domain-fit threshold, returns a non-mutating nudge decision so
   * the learner can spin up a dedicated Knowledge Space or force placement here anyway.
   */
  const exploreFreeformTopic = useCallback(
    async (
      rawTopic: string,
      options?: {
        openChallenge?: boolean;
        forcePlace?: boolean;
        precomputedEmbedding?: number[];
      },
    ): Promise<ExploreFreeformTopicResult | null> => {
      const cleanLabel = rawTopic.trim();
      if (!cleanLabel) return null;

      const targetProfileId = activeProfileRef.current.profileId;
      const targetGraphId = activeGraphRef.current.id;

      setIsExploringTopic(true);
      try {
        let embedding: number[] | undefined =
          options?.precomputedEmbedding && options.precomputedEmbedding.length > 0
            ? options.precomputedEmbedding
            : undefined;

        if (!embedding && embedder.isSupported) {
          try {
            const textToEmbed = buildNodeEmbeddingText({
              label: cleanLabel,
              summary: `Conceptual exploration of ${cleanLabel}`,
            });
            embedding = await embedder.embedSingle(textToEmbed);
          } catch {
            // Gracefully fall back to deterministic lexical/frontier projection when offline
            embedding = undefined;
          }
        }

        const isStillActive =
          activeProfileIdRef.current === targetProfileId &&
          activeGraphRef.current.id === targetGraphId;

        const baseGraph = isStillActive
          ? activeGraphRef.current
          : await store.getGraphForProfile(targetProfileId, targetGraphId);
        if (!baseGraph) return null;

        const normalizedLabel = cleanLabel.toLowerCase();
        const slugCandidate = normalizedLabel
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 48);
        const alreadyExists = baseGraph.nodes.some(
          (node) =>
            node.label.trim().toLowerCase() === normalizedLabel ||
            (slugCandidate.length > 0 && node.id === slugCandidate),
        );

        if (!alreadyExists && !options?.forcePlace && embedding && embedding.length > 0) {
          const fit = assessTopicFitInGraph(baseGraph, embedding);
          if (fit.isDistal) {
            return {
              needsSpaceDecision: true,
              topic: cleanLabel,
              activeGraphId: baseGraph.id,
              activeGraphTitle: baseGraph.title,
              embedding,
              fit,
              graph: baseGraph,
              nodeId: '',
              created: false,
              semanticDistance:
                fit.maxSimilarity !== null ? Number((1 - fit.maxSimilarity).toFixed(4)) : 1,
              recommendedMode: 'FRONTIER',
            };
          }
        }

        const result = addFreeformTopicToGraph(baseGraph, {
          label: cleanLabel,
          embedding,
        });

        await store.saveGraphForProfile(targetProfileId, result.graph);

        if (
          activeProfileIdRef.current === targetProfileId &&
          activeGraphRef.current.id === targetGraphId
        ) {
          activeGraphRef.current = result.graph;
          setGraphs((prev) => prev.map((g) => (g.id === result.graph.id ? result.graph : g)));
          setSelectedNodeId(result.nodeId);
          setIsPrimerOpen(false);
          setIsChallengeOpen(Boolean(options?.openChallenge));

          const distanceLabel = result.semanticDistance.toFixed(2);
          const verb = result.created ? 'Placed' : 'Focused existing node';
          setStatusNotice({
            type: 'success',
            message: `${verb} "${cleanLabel}" on the Atlas → routed to ${result.recommendedMode} mode (semantic distance ${distanceLabel}).`,
          });
        }

        return {
          ...result,
          needsSpaceDecision: false,
        };
      } finally {
        setIsExploringTopic(false);
      }
    },
    [embedder, store],
  );

  /**
   * Generates a brand-new 100% naive Knowledge Space cartridge via the Cartridge Curator
   * (works in offline Mock mode and across all BYOK providers), saves it into the active
   * profile's IndexedDB namespace with collision-safe IDs, and activates it on the canvas.
   */
  const createGeneratedCartridge = useCallback(
    async (params: {
      topic: string;
      focusContext?: string;
      audienceLevel: AudienceLevel;
      rigorLevel?: RigorLevel;
      nodeCount?: number;
      providerId: ProviderId;
      modelId?: string;
      fallbackModelIds?: readonly string[];
      routingMode?: 'auto' | 'manual';
      apiKey?: string | null;
      signal?: AbortSignal;
      linkToParent?: {
        targetGraphId: string;
        targetNodeId?: string;
        targetNodeLabel?: string;
        relation?: SpaceLinkRelation;
        note?: string;
      };
    }): Promise<KnowledgeGraph> => {
      const targetProfile = activeProfileRef.current;
      setIsGeneratingCartridge(true);
      try {
        const generated = await generateKnowledgeCartridge({
          topic: params.topic,
          focusContext: params.focusContext,
          audienceLevel: params.audienceLevel,
          ...(params.rigorLevel ? { rigorLevel: params.rigorLevel } : {}),
          nodeCount: params.nodeCount,
          providerId: params.providerId,
          modelId: params.modelId,
          fallbackModelIds: params.fallbackModelIds,
          routingMode: params.routingMode,
          apiKey: params.apiKey,
          signal: params.signal,
        });

        const existingGraphs = await store.listGraphsForProfile(targetProfile.profileId);
        const existingIds = new Set(existingGraphs.map((g) => g.id));
        let finalId = generated.id;
        if (existingIds.has(finalId)) {
          let suffix = 2;
          while (existingIds.has(`${generated.id}_${suffix}`)) {
            suffix += 1;
          }
          finalId = `${generated.id}_${suffix}`;
        }

        const finalGraph: KnowledgeGraph =
          finalId === generated.id ? generated : { ...generated, id: finalId };

        await store.saveGraphForProfile(targetProfile.profileId, finalGraph);

        let createdLink: SpaceLink | null = null;
        if (
          params.linkToParent &&
          params.linkToParent.targetGraphId &&
          params.linkToParent.targetGraphId !== finalGraph.id
        ) {
          const now = new Date();
          createdLink = SpaceLinkSchema.parse({
            id: `slink_${now.getTime().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
            profileId: targetProfile.profileId,
            sourceGraphId: finalGraph.id,
            targetGraphId: params.linkToParent.targetGraphId,
            ...(params.linkToParent.targetNodeId
              ? { targetNodeId: params.linkToParent.targetNodeId }
              : {}),
            ...(params.linkToParent.targetNodeLabel
              ? { targetNodeLabel: params.linkToParent.targetNodeLabel }
              : {}),
            relation: params.linkToParent.relation ?? 'remediates',
            ...(params.linkToParent.note?.trim()
              ? { note: params.linkToParent.note.trim().slice(0, 280) }
              : {}),
            createdAt: now.toISOString(),
          });
          await store.saveSpaceLink(createdLink);
        }

        if (activeProfileIdRef.current !== targetProfile.profileId) {
          return finalGraph;
        }

        setGraphs((prev) => [...prev, finalGraph]);
        if (createdLink) {
          setSpaceLinks((prev) => [...prev, createdLink!]);
        }
        activeGraphRef.current = finalGraph;
        setActiveGraphId(finalGraph.id);
        setSelectedNodeId(null);
        setIsChallengeOpen(false);
        setIsPrimerOpen(false);

        const updatedProfile = ProfileMetadataSchema.parse({
          ...activeProfileRef.current,
          activeGraphId: finalGraph.id,
          updatedAt: new Date().toISOString(),
        });
        activeProfileRef.current = updatedProfile;
        setProfiles((prev) =>
          prev.map((p) => (p.profileId === updatedProfile.profileId ? updatedProfile : p)),
        );
        await store.saveProfile(updatedProfile);

        setStatusNotice({
          type: 'success',
          message: createdLink
            ? `Created linked Knowledge Space "${finalGraph.title}" (${finalGraph.nodes.length} naive concepts).`
            : `Created new Knowledge Space "${finalGraph.title}" (${finalGraph.nodes.length} naive concepts).`,
        });

        return finalGraph;
      } finally {
        setIsGeneratingCartridge(false);
      }
    },
    [store],
  );

  const exportActiveCartridge = useCallback(() => {
    downloadCartridgeFile(activeGraphRef.current);
    setStatusNotice({
      type: 'success',
      message: `Exported "${activeGraphRef.current.title}" (.json cartridge, embeddings stripped, no API keys).`,
    });
  }, []);

  const exportActiveCartridgeJson = useCallback((): string => {
    return exportCartridgeJson(activeGraphRef.current);
  }, []);

  /**
   * Builds a portable full-profile `.profile.json` backup containing all spaces,
   * spaceLinks, session history, and cached primers (embeddings stripped, zero API keys).
   */
  const exportActiveProfileBackupJson = useCallback(async (): Promise<string> => {
    const profile = activeProfileRef.current;
    const [profileGraphs, profileLinks, profileSessions, profilePrimers] = await Promise.all([
      store.listGraphsForProfile(profile.profileId),
      store.listSpaceLinksForProfile(profile.profileId),
      store.listSessionsForProfile(profile.profileId),
      store.listPrimersForProfile(profile.profileId),
    ]);

    return exportProfileBackupJson({
      profile,
      graphs: profileGraphs.length > 0 ? profileGraphs : graphs,
      spaceLinks: profileLinks,
      sessions: profileSessions,
      primers: profilePrimers,
    });
  }, [graphs, store]);

  const downloadActiveProfileBackup = useCallback(async (): Promise<void> => {
    const profile = activeProfileRef.current;
    const json = await exportActiveProfileBackupJson();
    downloadProfileBackupFile(profile.name, json);
    setStatusNotice({
      type: 'success',
      message: `Exported full backup for profile "${profile.name}" (all spaces, links & history; embeddings stripped, no API keys).`,
    });
  }, [exportActiveProfileBackupJson]);

  /**
   * Restores a `.profile.json` backup into a brand-new isolated local profile so
   * existing local profiles are never overwritten.
   */
  const importProfileBackupFromJson = useCallback(
    async (rawJson: string): Promise<ProfileMetadata> => {
      const bundle = parseProfileBackupJson(rawJson);
      const nowIso = new Date().toISOString();

      const existingProfiles = await store.listProfiles();
      const existingNames = new Set(existingProfiles.map((p) => p.name.trim().toLowerCase()));
      let finalName = bundle.profile.name.trim();
      if (existingNames.has(finalName.toLowerCase())) {
        let candidate = `${finalName} (Restored)`;
        let suffix = 2;
        while (existingNames.has(candidate.toLowerCase())) {
          candidate = `${finalName} (Restored ${suffix})`;
          suffix += 1;
        }
        finalName = candidate;
      }

      const slug = finalName.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 20) || 'restored';
      const newProfileId = `profile_${slug}_${Date.now().toString(36)}_${Math.random()
        .toString(36)
        .slice(2, 6)}`;

      const targetActiveGraphId = bundle.graphs.some((g) => g.id === bundle.profile.activeGraphId)
        ? bundle.profile.activeGraphId
        : bundle.graphs[0]!.id;

      const newProfile = ProfileMetadataSchema.parse({
        profileId: newProfileId,
        name: finalName,
        audienceLevel: bundle.profile.audienceLevel,
        socraticStrict: bundle.profile.socraticStrict,
        crossSpaceAnchorsEnabled: bundle.profile.crossSpaceAnchorsEnabled,
        ...(bundle.profile.gamificationLevel
          ? { gamificationLevel: bundle.profile.gamificationLevel }
          : {}),
        fogOfWarEnabled: bundle.profile.fogOfWarEnabled,
        activeGraphId: targetActiveGraphId,
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      await store.saveProfile(newProfile);

      for (const graph of bundle.graphs) {
        await store.saveGraphForProfile(newProfileId, graph);
      }

      const restoredLinks: SpaceLink[] = [];
      for (let i = 0; i < bundle.spaceLinks.length; i += 1) {
        const link = bundle.spaceLinks[i]!;
        const remappedLink = SpaceLinkSchema.parse({
          ...link,
          id: `slink_${Date.now().toString(36)}_${i}_${Math.random().toString(36).slice(2, 6)}`,
          profileId: newProfileId,
        });
        await store.saveSpaceLink(remappedLink);
        restoredLinks.push(remappedLink);
      }

      const restoredSessions: SessionRecord[] = [];
      for (let i = 0; i < bundle.sessions.length; i += 1) {
        const session = bundle.sessions[i]!;
        const remappedSession = SessionRecordSchema.parse({
          ...session,
          id: `sess_${Date.now().toString(36)}_${i}_${Math.random().toString(36).slice(2, 6)}`,
          profileId: newProfileId,
        });
        await store.saveSessionRecord(remappedSession);
        restoredSessions.push(remappedSession);
      }

      for (const entry of bundle.primers) {
        await store.savePrimerForNode(newProfileId, entry.graphId, entry.primer);
      }

      setProfiles((prev) => [...prev, newProfile]);
      setActiveProfileId(newProfileId);
      activeProfileIdRef.current = newProfileId;
      activeProfileRef.current = newProfile;
      setStoredActiveProfileId(newProfileId);
      setGraphs(bundle.graphs);
      setSpaceLinks(restoredLinks);
      setProfileSessions(restoredSessions);
      const nextActiveGraph =
        bundle.graphs.find((g) => g.id === targetActiveGraphId) ?? bundle.graphs[0]!;
      activeGraphRef.current = nextActiveGraph;
      setActiveGraphId(nextActiveGraph.id);
      setSelectedNodeId(null);
      setIsChallengeOpen(false);
      setIsPrimerOpen(false);

      setStatusNotice({
        type: 'success',
        message: `Restored profile "${finalName}" (${bundle.graphs.length} space${
          bundle.graphs.length === 1 ? '' : 's'
        }, ${restoredLinks.length} link${restoredLinks.length === 1 ? '' : 's'}, ${
          bundle.sessions.length
        } session${bundle.sessions.length === 1 ? '' : 's'}).`,
      });

      return newProfile;
    },
    [store],
  );

  const importCartridgeFromJson = useCallback(
    async (rawJson: string): Promise<KnowledgeGraph> => {
      const targetProfile = activeProfileRef.current;
      const parsed = importCartridgeJson(rawJson);

      // Prevent silently overwriting an existing graph in this profile on ID collision.
      const existingGraphs = await store.listGraphsForProfile(targetProfile.profileId);
      const existingIds = new Set(existingGraphs.map((g) => g.id));
      let finalId = parsed.id;
      let disambiguated = false;
      if (existingIds.has(finalId)) {
        disambiguated = true;
        let suffix = 2;
        while (existingIds.has(`${parsed.id}_import_${suffix}`)) {
          suffix += 1;
        }
        finalId = `${parsed.id}_import_${suffix}`;
      }

      const imported: KnowledgeGraph = disambiguated ? { ...parsed, id: finalId } : parsed;

      await store.saveGraphForProfile(targetProfile.profileId, imported);

      if (activeProfileIdRef.current !== targetProfile.profileId) {
        return imported;
      }

      setGraphs((prev) => [...prev, imported]);
      activeGraphRef.current = imported;
      setActiveGraphId(imported.id);
      setSelectedNodeId(null);
      setIsChallengeOpen(false);
      setIsPrimerOpen(false);

      const updatedProfile = ProfileMetadataSchema.parse({
        ...activeProfileRef.current,
        activeGraphId: imported.id,
        updatedAt: new Date().toISOString(),
      });
      activeProfileRef.current = updatedProfile;
      setProfiles((prev) =>
        prev.map((p) => (p.profileId === updatedProfile.profileId ? updatedProfile : p)),
      );
      await store.saveProfile(updatedProfile);

      setStatusNotice({
        type: 'success',
        message: disambiguated
          ? `Imported "${imported.title}" (${imported.nodes.length} nodes) as a separate copy ("${imported.id}") so existing progress was preserved.`
          : `Imported "${imported.title}" (${imported.nodes.length} nodes) into profile "${targetProfile.name}".`,
      });
      return imported;
    },
    [store],
  );

  const openChallengeForNode = useCallback((nodeId: string) => {
    setSelectedNodeId(nodeId);
    setIsPrimerOpen(false);
    setIsChallengeOpen(true);
  }, []);

  const closeChallenge = useCallback(() => {
    setIsChallengeOpen(false);
  }, []);

  const openPrimerForNode = useCallback((nodeId: string) => {
    setSelectedNodeId(nodeId);
    setIsChallengeOpen(false);
    setIsPrimerOpen(true);
  }, []);

  const closePrimer = useCallback(() => {
    setIsPrimerOpen(false);
  }, []);

  const clearStatusNotice = useCallback(() => {
    setStatusNotice(null);
  }, []);

  return {
    starterCartridges: VALIDATED_CATALOG.cartridges,
    profiles,
    activeProfile,
    graphs,
    cartridges: graphs,
    graphSummaries,
    spaceLinks: activeSpaceLinks,
    constellation,
    gamificationSummary,
    effectiveGamificationLevel,
    fogOfWarEnabled: activeProfile.fogOfWarEnabled,
    activeGraph,
    activeSpaceRigor,
    activeSpaceAdaptiveRigor,
    lastRigorShift,
    dismissRigorShift,
    updateActiveGraphRigor,
    nodeMetrics,
    summaryStats,
    selectedNodeId,
    selectedNode,
    selectedMetrics,
    selectedSessionContext,
    selectedNodeSessions,
    socraticStrict: activeProfile.socraticStrict,
    crossSpaceAnchorsEnabled: activeProfile.crossSpaceAnchorsEnabled,
    isChallengeOpen,
    isPrimerOpen,
    isHydrated,
    isExploringTopic,
    isSpawningBridge,
    isGeneratingCartridge,
    embedderStatus,
    storageBackend: store.backend,
    statusNotice,
    clearStatusNotice,
    setSocraticStrict,
    setCrossSpaceAnchorsEnabled,
    setGamificationLevel,
    setFogOfWarEnabled,
    selectProfile,
    createProfile,
    deleteProfile,
    updateActiveProfileAudienceLevel,
    loadStarterCartridgeIntoProfile,
    resetActiveGraphToStarter,
    selectCartridge,
    updateCartridgeMetadata,
    deleteCartridge,
    linkSpaces,
    unlinkSpaces,
    selectNode: (id: string | null) => {
      setSelectedNodeId(id);
      if (id === null) {
        setIsChallengeOpen(false);
        setIsPrimerOpen(false);
      }
    },
    openChallengeForNode,
    closeChallenge,
    openPrimerForNode,
    closePrimer,
    applySessionEvaluation,
    addProposedCandidatesToGraph,
    addPrerequisiteChainToActiveGraph,
    removeNode,
    spawnBridgeToNode,
    exploreFreeformTopic,
    createGeneratedCartridge,
    exportActiveCartridge,
    exportActiveCartridgeJson,
    exportActiveProfileBackupJson,
    downloadActiveProfileBackup,
    importCartridgeFromJson,
    importProfileBackupFromJson,
  };
}
