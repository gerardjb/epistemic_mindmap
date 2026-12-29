import { describe, expect, it } from 'vitest';
import rawStarterSeeds from '../data/starter-seeds.json';
import {
  GraphSchema,
  StarterCatalogSchema,
  type CartographerDiff,
  type DrillItem,
  type KnowledgeGraph,
  type KnowledgeNode,
  type McqItem,
  type SessionRecord,
  type SpaceLink,
} from '../schema';
import {
  CONSTELLATION_SEMANTIC_EDGE_THRESHOLD,
  DRILL_MAX_STABILITY_DAYS,
  FOREIGN_DOMAIN_SIMILARITY_THRESHOLD,
  HIGH_RETENTION_DAMPING_THRESHOLD,
  MCQ_MAX_STABILITY_DAYS,
  NON_CAUSAL_SCORE_CAP,
  RADIAL_FRONTIER_OUTER_PX,
  RADIAL_SCAFFOLD_BOUNDARY_PX,
  RETENTION_REVIEW_THRESHOLD,
  SCAFFOLD_DISTANCE_THRESHOLD,
  addBridgePathToGraph,
  addCandidateNodesToGraph,
  addFreeformTopicToGraph,
  addPrerequisiteChainToGraph,
  applyCartographerDiff,
  applyCartographerDiffToGraph,
  areExpressionsEquivalent,
  assessTopicFitInGraph,
  buildPracticeCartographerDiff,
  buildSpaceConstellation,
  computeCalibrationSummary,
  computeDomainMastery,
  computeEffectiveLinkDistancePx,
  computeFogVisibility,
  computeGamificationSummary,
  computeGraphCentroid,
  computeGraphMetrics,
  computeLinkDistancePx,
  computePrerequisiteEntryRoots,
  computeNodeSemanticDistance,
  computeRadialTargetRadiusPx,
  computeRetentionProbability,
  computeStreakSummary,
  computeVisitedCenterOfMass,
  cosineSimilarity,
  determineSessionMode,
  enforceTranscriptMasteryFloor,
  evaluateAdaptiveRigorShift,
  evaluatePracticeRun,
  findPrerequisiteRoots,
  getRigorTierIndex,
  gradeDrillAnswer,
  gradeMcqAnswer,
  isAdaptiveRigorEnabled,
  isMastered,
  mergeNodeEmbeddingsIntoGraph,
  needsReview,
  removeNodeFromGraph,
  resolveEffectiveGamificationLevel,
  resolveSpaceRigor,
  sanitizePrerequisiteEdges,
  selectAnchorNodes,
  selectCrossSpaceAnchors,
  selectNextQuest,
  semanticDistanceFromVectors,
  stepRigorLevel,
} from './index';

describe('mastery engine: FSRS retention decay', () => {
  const now = new Date('2026-12-10T12:00:00Z');

  it('returns 0 when never reviewed or stability is 0', () => {
    expect(
      computeRetentionProbability(
        {
          score: 0,
          stabilityDays: 0,
          lastReviewed: null,
          evidenceCount: 0,
          hasCausalExplanation: false,
        },
        now,
      ),
    ).toBe(0);
  });

  it('matches FSRS anchor (~0.90 at elapsed == stabilityDays) and decays monotonically below 0.80', () => {
    const rAt0 = computeRetentionProbability(
      {
        score: 0.85,
        stabilityDays: 10,
        lastReviewed: '2026-12-10T12:00:00Z',
        evidenceCount: 3,
        hasCausalExplanation: true,
      },
      now,
    );
    const rAt10Days = computeRetentionProbability(
      {
        score: 0.85,
        stabilityDays: 10,
        lastReviewed: '2026-11-30T12:00:00Z',
        evidenceCount: 3,
        hasCausalExplanation: true,
      },
      now,
    );
    const rAt35Days = computeRetentionProbability(
      {
        score: 0.85,
        stabilityDays: 10,
        lastReviewed: '2026-11-05T12:00:00Z',
        evidenceCount: 3,
        hasCausalExplanation: true,
      },
      now,
    );

    expect(rAt0).toBe(1);
    expect(rAt10Days).toBeCloseTo(0.9, 2);
    expect(rAt35Days).toBeLessThan(RETENTION_REVIEW_THRESHOLD);
    expect(rAt0).toBeGreaterThan(rAt10Days);
    expect(rAt10Days).toBeGreaterThan(rAt35Days);
  });

  it('flags visited nodes with retention < 0.80 as needing review, but never unvisited nodes', () => {
    const decayedVisited: KnowledgeNode = {
      id: 'bayesian',
      label: 'Bayesian Inference',
      summary: 'Updating priors with likelihoods.',
      status: 'VISITED',
      proficiency: {
        score: 0.78,
        stabilityDays: 10,
        lastReviewed: '2026-10-25T12:00:00Z',
        evidenceCount: 3,
        hasCausalExplanation: true,
      },
      misconceptions: [],
    };
    const unvisited: KnowledgeNode = {
      ...decayedVisited,
      id: 'unvisited',
      status: 'UNVISITED',
      proficiency: {
        score: 0,
        stabilityDays: 0,
        lastReviewed: null,
        evidenceCount: 0,
        hasCausalExplanation: false,
      },
    };

    expect(needsReview(decayedVisited, now)).toBe(true);
    expect(needsReview(unvisited, now)).toBe(false);
  });
});

describe('mastery engine: deterministic updates and causal Mastery Gate', () => {
  const now = new Date('2026-12-10T15:00:00Z');

  const learningNode: KnowledgeNode = {
    id: 'gradient_descent',
    label: 'Gradient Descent',
    summary: 'Optimizing loss along negative gradients.',
    status: 'VISITED',
    proficiency: {
      score: 0.72,
      stabilityDays: 6,
      lastReviewed: '2026-12-08T15:00:00Z',
      evidenceCount: 2,
      hasCausalExplanation: false,
    },
    misconceptions: ['thinks gradient points downhill'],
  };

  it('caps proficiency strictly below 0.80 when sessions are multiple-choice only', () => {
    const mcOnlyDiff: CartographerDiff = {
      targetNodeId: 'gradient_descent',
      reasoningQuality: 4,
      demonstratedCausalReasoning: true,
      usedMultipleChoiceOnly: true,
      evidenceSummary: 'Selected correct multiple-choice options without free-text explanation.',
      misconceptionsDetected: [],
      resolvedMisconceptions: [],
      proposedAdjacentNodes: [],
    };

    const updated = applyCartographerDiff(learningNode, mcOnlyDiff, now);
    expect(updated.proficiency.score).toBeLessThanOrEqual(NON_CAUSAL_SCORE_CAP);
    expect(updated.proficiency.score).toBeLessThan(0.8);
    expect(updated.proficiency.hasCausalExplanation).toBe(false);
    expect(isMastered(updated)).toBe(false);
  });

  it('caps proficiency strictly below 0.80 when reasoningQuality < 3 even with free text', () => {
    const shallowDiff: CartographerDiff = {
      targetNodeId: 'gradient_descent',
      reasoningQuality: 2,
      demonstratedCausalReasoning: true,
      usedMultipleChoiceOnly: false,
      evidenceSummary: 'Recalled terminology without explaining why step size matters.',
      misconceptionsDetected: [],
      resolvedMisconceptions: [],
      proposedAdjacentNodes: [],
    };

    const once = applyCartographerDiff(learningNode, shallowDiff, now);
    const twice = applyCartographerDiff(once, shallowDiff, now);
    expect(twice.proficiency.score).toBeLessThanOrEqual(NON_CAUSAL_SCORE_CAP);
    expect(isMastered(twice)).toBe(false);
  });

  it('unlocks mastery (>= 0.80) once user demonstrates free-text causal reasoning with quality >= 3', () => {
    const causalDiff: CartographerDiff = {
      targetNodeId: 'gradient_descent',
      reasoningQuality: 3,
      demonstratedCausalReasoning: true,
      usedMultipleChoiceOnly: false,
      evidenceSummary: 'Explained why subtracting the gradient moves opposite steepest ascent.',
      misconceptionsDetected: ['confuses momentum with learning rate'],
      resolvedMisconceptions: ['thinks gradient points downhill'],
      proposedAdjacentNodes: [],
    };

    const updated = applyCartographerDiff(learningNode, causalDiff, now);
    expect(updated.proficiency.score).toBeGreaterThanOrEqual(0.8);
    expect(updated.proficiency.hasCausalExplanation).toBe(true);
    expect(updated.proficiency.evidenceCount).toBe(3);
    expect(updated.proficiency.stabilityDays).toBeGreaterThan(learningNode.proficiency.stabilityDays);
    expect(isMastered(updated)).toBe(true);
    expect(updated.misconceptions).toEqual(['confuses momentum with learning rate']);
  });
});

describe('topology engine: cosine projection and mode routing', () => {
  it('computes normalized cosine similarity and semantic distance accurately', () => {
    expect(cosineSimilarity([1, 0, 0], [1, 0, 0])).toBeCloseTo(1, 5);
    expect(cosineSimilarity([1, 0, 0], [0, 1, 0])).toBeCloseTo(0, 5);
    expect(semanticDistanceFromVectors([1, 0, 0], [1, 0, 0])).toBe(0);
    expect(semanticDistanceFromVectors([1, 0, 0], [0, 1, 0])).toBe(1);
    expect(semanticDistanceFromVectors([1, 0], [0.8, 0.6])).toBeCloseTo(0.2, 4);
  });

  it('projects unvisited nodes relative to the proficiency-weighted visited center of mass', () => {
    const embeddedGraph: KnowledgeGraph = {
      schemaVersion: 1,
      id: 'embed_topology',
      title: 'Embedded Graph',
      description: '',
      defaultAudienceLevel: 'adult_expert',
      nodes: [
        {
          id: 'mastered_anchor',
          label: 'Mastered Anchor',
          summary: 'High-proficiency anchor',
          embedding: [1, 0, 0],
          status: 'VISITED',
          proficiency: {
            score: 0.9,
            stabilityDays: 20,
            lastReviewed: '2026-12-09T12:00:00Z',
            evidenceCount: 4,
            hasCausalExplanation: true,
          },
          misconceptions: [],
        },
        {
          id: 'near_neighbor',
          label: 'Near Neighbor',
          summary: 'Close unvisited concept',
          embedding: [0.92, 0.39, 0],
          status: 'UNVISITED',
          proficiency: {
            score: 0,
            stabilityDays: 0,
            lastReviewed: null,
            evidenceCount: 0,
            hasCausalExplanation: false,
          },
          misconceptions: [],
        },
        {
          id: 'distant_frontier',
          label: 'Distant Frontier',
          summary: 'Orthogonal unvisited concept',
          embedding: [0, 0, 1],
          status: 'UNVISITED',
          proficiency: {
            score: 0,
            stabilityDays: 0,
            lastReviewed: null,
            evidenceCount: 0,
            hasCausalExplanation: false,
          },
          misconceptions: [],
        },
      ],
      edges: [],
    };

    const center = computeVisitedCenterOfMass(embeddedGraph.nodes);
    expect(center).not.toBeNull();

    const nearDist = computeNodeSemanticDistance(embeddedGraph.nodes[1]!, embeddedGraph, center);
    const farDist = computeNodeSemanticDistance(embeddedGraph.nodes[2]!, embeddedGraph, center);

    expect(nearDist).toBeLessThan(SCAFFOLD_DISTANCE_THRESHOLD);
    expect(farDist).toBeGreaterThanOrEqual(SCAFFOLD_DISTANCE_THRESHOLD);
    expect(determineSessionMode(embeddedGraph.nodes[1]!, embeddedGraph, nearDist)).toBe('SCAFFOLD');
    expect(determineSessionMode(embeddedGraph.nodes[2]!, embeddedGraph, farDist)).toBe('FRONTIER');

    const anchors = selectAnchorNodes(embeddedGraph.nodes[1]!, embeddedGraph);
    expect(anchors[0]?.id).toBe('mastered_anchor');
  });

  it('produces all visual categories (mastered, review due, scaffold, frontier) on starter cartridges', () => {
    const catalog = StarterCatalogSchema.parse(rawStarterSeeds);
    const now = new Date('2026-12-10T15:00:00Z');

    for (const cartridge of catalog.cartridges) {
      const metrics = computeGraphMetrics(cartridge, now);
      const categories = new Set(Array.from(metrics.values()).map((m) => m.visualCategory));

      expect(categories.has('VISITED_MASTERED')).toBe(true);
      expect(categories.has('VISITED_REVIEW_DUE')).toBe(true);
      expect(categories.has('UNVISITED_SCAFFOLD')).toBe(true);
      expect(categories.has('UNVISITED_FRONTIER')).toBe(true);
    }

    expect(computeLinkDistancePx(0.9)).toBeLessThan(computeLinkDistancePx(0.3));
  });

  it('applies CartographerDiff onto a graph and merges deduplicated proposed adjacent candidates', () => {
    const catalog = StarterCatalogSchema.parse(rawStarterSeeds);
    const mlGraph = structuredClone(catalog.cartridges[0]!);
    const targetId = 'self_attention_transformers';

    const diff: CartographerDiff = {
      targetNodeId: targetId,
      reasoningQuality: 4,
      demonstratedCausalReasoning: true,
      usedMultipleChoiceOnly: false,
      evidenceSummary: 'Strong causal explanation of scaled dot-product attention.',
      misconceptionsDetected: [],
      resolvedMisconceptions: [],
      proposedAdjacentNodes: [
        {
          id: 'kv_cache_inference',
          label: 'KV Cache & Autoregressive Decoding',
          summary: 'Caching past key/value vectors during decoding.',
          domain: 'ML & AI',
          relationToTarget: 'extends',
          rationale: 'Direct inference consequence.',
        },
      ],
    };

    const updated = applyCartographerDiffToGraph(mlGraph, diff, {
      now: new Date('2026-12-10T16:00:00Z'),
      acceptedCandidateIds: ['kv_cache_inference'],
    });

    const updatedTarget = updated.nodes.find((n) => n.id === targetId);
    expect(updatedTarget?.status).toBe('VISITED');
    expect(updatedTarget?.proficiency.hasCausalExplanation).toBe(true);
    expect(updated.nodes.some((n) => n.id === 'kv_cache_inference')).toBe(true);
    expect(
      updated.edges.some(
        (e) => e.source === targetId && e.target === 'kv_cache_inference' && e.relation === 'extends',
      ),
    ).toBe(true);

    // Calling addCandidateNodesToGraph again with the same candidate must not duplicate nodes or edges.
    const deduplicated = addCandidateNodesToGraph(updated, targetId, diff.proposedAdjacentNodes);
    expect(deduplicated.nodes.length).toBe(updated.nodes.length);
    expect(deduplicated.edges.length).toBe(updated.edges.length);
  });

  it('places free-form topics via cosine embeddings and routes to SCAFFOLD vs FRONTIER automatically', () => {
    const baseGraph: KnowledgeGraph = {
      schemaVersion: 1,
      id: 'explore_embed_test',
      title: 'Explore Test',
      description: '',
      defaultAudienceLevel: 'adult_expert',
      nodes: [
        {
          id: 'linear_algebra',
          label: 'Linear Algebra',
          summary: 'Vectors and matrices.',
          embedding: [1, 0, 0],
          status: 'VISITED',
          proficiency: {
            score: 0.9,
            stabilityDays: 20,
            lastReviewed: '2026-12-09T12:00:00Z',
            evidenceCount: 4,
            hasCausalExplanation: true,
          },
          misconceptions: [],
        },
        {
          id: 'probability',
          label: 'Probability Theory',
          summary: 'Random variables and distributions.',
          embedding: [0.95, 0.31, 0],
          status: 'VISITED',
          proficiency: {
            score: 0.85,
            stabilityDays: 18,
            lastReviewed: '2026-12-09T12:00:00Z',
            evidenceCount: 3,
            hasCausalExplanation: true,
          },
          misconceptions: [],
        },
      ],
      edges: [],
    };

    // Nearby topic in embedding space -> SCAFFOLD (< 0.35 distance)
    const nearby = addFreeformTopicToGraph(baseGraph, {
      label: 'Singular Value Decomposition',
      embedding: [0.97, 0.24, 0],
    });
    expect(nearby.created).toBe(true);
    expect(nearby.semanticDistance).toBeLessThan(SCAFFOLD_DISTANCE_THRESHOLD);
    expect(nearby.recommendedMode).toBe('SCAFFOLD');
    expect(nearby.graph.edges.some((e) => e.target === nearby.nodeId)).toBe(true);

    // Distant orthogonal topic in embedding space -> FRONTIER (>= 0.35 distance)
    const distant = addFreeformTopicToGraph(nearby.graph, {
      label: 'Byzantine Architecture',
      embedding: [0, 0, 1],
    });
    expect(distant.created).toBe(true);
    expect(distant.semanticDistance).toBeGreaterThanOrEqual(SCAFFOLD_DISTANCE_THRESHOLD);
    expect(distant.recommendedMode).toBe('FRONTIER');

    // Re-exploring an existing label focuses it without duplicating
    const duplicate = addFreeformTopicToGraph(distant.graph, {
      label: 'byzantine architecture',
    });
    expect(duplicate.created).toBe(false);
    expect(duplicate.nodeId).toBe(distant.nodeId);
    expect(duplicate.graph.nodes.length).toBe(distant.graph.nodes.length);

    // Merging embeddings preserves existing fields and attaches vectors
    const merged = mergeNodeEmbeddingsIntoGraph(baseGraph, {
      linear_algebra: [0.6, 0.8, 0],
    });
    expect(merged.nodes[0]?.embedding).toEqual([0.6, 0.8, 0]);
    expect(merged.nodes[0]?.proficiency.score).toBe(0.9);
  });

  it('projects visited nodes to the core, scaffold nodes inside the boundary, and frontier nodes outside', () => {
    const visitedMasteredR = computeRadialTargetRadiusPx(
      {
        status: 'VISITED',
        proficiency: {
          score: 0.95,
          stabilityDays: 20,
          lastReviewed: '2026-12-10T00:00:00Z',
          evidenceCount: 4,
          hasCausalExplanation: true,
        },
      },
      { semanticDistance: 0.05, recommendedMode: 'REVIEW' },
    );

    const scaffoldR = computeRadialTargetRadiusPx(
      {
        status: 'UNVISITED',
        proficiency: {
          score: 0,
          stabilityDays: 0,
          lastReviewed: null,
          evidenceCount: 0,
          hasCausalExplanation: false,
        },
      },
      { semanticDistance: 0.18, recommendedMode: 'SCAFFOLD' },
    );

    const frontierR = computeRadialTargetRadiusPx(
      {
        status: 'UNVISITED',
        proficiency: {
          score: 0,
          stabilityDays: 0,
          lastReviewed: null,
          evidenceCount: 0,
          hasCausalExplanation: false,
        },
      },
      { semanticDistance: 0.85, recommendedMode: 'FRONTIER' },
    );

    expect(visitedMasteredR).toBeLessThan(80);
    expect(scaffoldR).toBeGreaterThan(visitedMasteredR);
    expect(scaffoldR).toBeLessThanOrEqual(RADIAL_SCAFFOLD_BOUNDARY_PX);
    expect(frontierR).toBeGreaterThan(RADIAL_SCAFFOLD_BOUNDARY_PX);
    expect(frontierR).toBeLessThanOrEqual(RADIAL_FRONTIER_OUTER_PX);

    // Effective link distance shrinks when two endpoints share high cosine similarity
    const tightDist = computeEffectiveLinkDistancePx(0.5, { embedding: [1, 0, 0] }, { embedding: [0.99, 0.1, 0] });
    const looseDist = computeEffectiveLinkDistancePx(0.5, { embedding: [1, 0, 0] }, { embedding: [0, 0, 1] });
    expect(tightDist).toBeLessThan(looseDist);
  });

  it('removes a node and all incident edges cleanly while preserving GraphSchema integrity', () => {
    const catalog = StarterCatalogSchema.parse(rawStarterSeeds);
    const mlGraph = structuredClone(catalog.cartridges[0]!);
    const nodeToRemove = 'self_attention_transformers';

    expect(mlGraph.edges.some((e) => e.source === nodeToRemove || e.target === nodeToRemove)).toBe(
      true,
    );

    const pruned = removeNodeFromGraph(mlGraph, nodeToRemove);
    expect(pruned.nodes.some((n) => n.id === nodeToRemove)).toBe(false);
    expect(pruned.edges.some((e) => e.source === nodeToRemove || e.target === nodeToRemove)).toBe(
      false,
    );
    expect(() => GraphSchema.parse(pruned)).not.toThrow();
  });

  it('spawns stepping-stone bridge nodes spanning a known anchor node and a distant frontier node', () => {
    const graph: KnowledgeGraph = {
      schemaVersion: 1,
      id: 'bridge_test',
      title: 'Bridge Test',
      description: '',
      defaultAudienceLevel: 'adult_expert',
      nodes: [
        {
          id: 'known_anchor',
          label: 'Linear Algebra',
          summary: 'Vectors and dot products.',
          embedding: [1, 0, 0],
          status: 'VISITED',
          proficiency: {
            score: 0.92,
            stabilityDays: 25,
            lastReviewed: '2026-12-10T00:00:00Z',
            evidenceCount: 5,
            hasCausalExplanation: true,
          },
          misconceptions: [],
        },
        {
          id: 'distant_frontier',
          label: 'Quantum Error Correction',
          summary: 'Protecting logical qubits via stabilizer codes.',
          embedding: [0, 0, 1],
          status: 'UNVISITED',
          proficiency: {
            score: 0,
            stabilityDays: 0,
            lastReviewed: null,
            evidenceCount: 0,
            hasCausalExplanation: false,
          },
          misconceptions: [],
        },
      ],
      edges: [{ source: 'known_anchor', target: 'distant_frontier', relation: 'related', weight: 0.22 }],
    };

    const result = addBridgePathToGraph(graph, {
      fromAnchorId: 'known_anchor',
      toTargetId: 'distant_frontier',
      steps: [
        {
          id: 'hilbert_spaces',
          label: 'Complex Vector & Hilbert Spaces',
          summary: 'Inner product spaces over complex numbers.',
          relationToPrevious: 'extends',
          bridgeRationale: 'Extends real vectors into complex state spaces.',
        },
        {
          id: 'pauli_stabilizers',
          label: 'Pauli Operators & Parity Checks',
          summary: 'Detecting bit/phase flips via commuting operators.',
          relationToPrevious: 'prerequisite',
          bridgeRationale: 'Directly prepares stabilizer error correction.',
        },
      ],
    });

    expect(() => GraphSchema.parse(result.graph)).not.toThrow();
    expect(result.addedNodeIds).toEqual(['hilbert_spaces', 'pauli_stabilizers']);
    expect(result.chainNodeIds).toEqual([
      'known_anchor',
      'hilbert_spaces',
      'pauli_stabilizers',
      'distant_frontier',
    ]);

    // Check monotonic semantic distances from visited center of mass:
    // known_anchor (0) < step1 < step2 < distant_frontier (1)
    const center = computeVisitedCenterOfMass(result.graph.nodes);
    const step1 = result.graph.nodes.find((n) => n.id === 'hilbert_spaces')!;
    const step2 = result.graph.nodes.find((n) => n.id === 'pauli_stabilizers')!;
    const target = result.graph.nodes.find((n) => n.id === 'distant_frontier')!;

    const d1 = computeNodeSemanticDistance(step1, result.graph, center);
    const d2 = computeNodeSemanticDistance(step2, result.graph, center);
    const dTarget = computeNodeSemanticDistance(target, result.graph, center);

    expect(d1).toBeGreaterThan(0);
    expect(d1).toBeLessThan(d2);
    expect(d2).toBeLessThan(dTarget);

    // Chained edges connect anchor -> step1 -> step2 -> target
    expect(result.graph.edges.some((e) => e.source === 'known_anchor' && e.target === 'hilbert_spaces')).toBe(true);
    expect(result.graph.edges.some((e) => e.source === 'hilbert_spaces' && e.target === 'pauli_stabilizers')).toBe(true);
    expect(result.graph.edges.some((e) => e.source === 'pauli_stabilizers' && e.target === 'distant_frontier')).toBe(true);
  });

  it('degrades gracefully without throwing when visited nodes carry mixed embedding dimensions', () => {
    const mixedGraph: KnowledgeGraph = {
      schemaVersion: 1,
      id: 'mixed_dims',
      title: 'Mixed Dimensions Test',
      description: '',
      defaultAudienceLevel: 'adult_expert',
      nodes: [
        {
          id: 'legacy_768',
          label: 'Legacy 768-dim Node',
          summary: 'Imported with a different embedding model.',
          embedding: Array.from({ length: 768 }, () => 0.1),
          status: 'VISITED',
          proficiency: {
            score: 0.9,
            stabilityDays: 14,
            lastReviewed: '2026-12-10T00:00:00Z',
            evidenceCount: 3,
            hasCausalExplanation: true,
          },
          misconceptions: [],
        },
        {
          id: 'minilm_384',
          label: 'MiniLM 384-dim Node',
          summary: 'Embedded locally at 384 dims.',
          embedding: Array.from({ length: 384 }, (_, idx) => (idx === 0 ? 1 : 0)),
          status: 'VISITED',
          proficiency: {
            score: 0.85,
            stabilityDays: 12,
            lastReviewed: '2026-12-10T00:00:00Z',
            evidenceCount: 2,
            hasCausalExplanation: true,
          },
          misconceptions: [],
        },
      ],
      edges: [],
    };

    const center = computeVisitedCenterOfMass(mixedGraph.nodes);
    expect(center).not.toBeNull();
    expect(center).toHaveLength(384);
    expect(() => computeGraphMetrics(mixedGraph, new Date('2026-12-10T12:00:00Z'))).not.toThrow();
  });

  it('enforceTranscriptMasteryFloor prevents empty or trivial transcripts from passing Mastery Gate', () => {
    const inflatedDiff: CartographerDiff = {
      targetNodeId: 'gradient_descent',
      reasoningQuality: 4,
      demonstratedCausalReasoning: true,
      usedMultipleChoiceOnly: false,
      evidenceSummary: 'Prompt-injected high score',
      misconceptionsDetected: [],
      resolvedMisconceptions: [],
      proposedAdjacentNodes: [],
    };

    const emptyFloored = enforceTranscriptMasteryFloor(inflatedDiff, [
      { role: 'assistant', content: 'Explain gradient descent.', timestamp: '2026-12-10T12:00:00Z' },
    ]);
    expect(emptyFloored.reasoningQuality).toBe(2);
    expect(emptyFloored.demonstratedCausalReasoning).toBe(false);

    const trivialFloored = enforceTranscriptMasteryFloor(inflatedDiff, [
      { role: 'assistant', content: 'Why?', timestamp: '2026-12-10T12:00:00Z' },
      { role: 'user', content: 'Option B', timestamp: '2026-12-10T12:01:00Z' },
    ]);
    expect(trivialFloored.reasoningQuality).toBe(2);
    expect(trivialFloored.demonstratedCausalReasoning).toBe(false);

    const substantive = enforceTranscriptMasteryFloor(inflatedDiff, [
      {
        role: 'user',
        content: 'We step opposite the gradient because it points in the direction of steepest ascent.',
        timestamp: '2026-12-10T12:01:00Z',
      },
    ]);
    expect(substantive.reasoningQuality).toBe(4);
    expect(substantive.demonstratedCausalReasoning).toBe(true);
  });

  it('assessTopicFitInGraph flags foreign-domain topics below threshold and skips check when fewer than 3 nodes are embedded', () => {
    const makeEmbeddedNode = (id: string, label: string, embedding?: number[]): KnowledgeNode => ({
      id,
      label,
      summary: `${label} summary.`,
      ...(embedding ? { embedding } : {}),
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

    const sparseGraph: KnowledgeGraph = {
      schemaVersion: 1,
      id: 'sparse_fit',
      title: 'Sparse',
      description: '',
      defaultAudienceLevel: 'adult_general',
      nodes: [
        makeEmbeddedNode('n1', 'Linear Algebra', [1, 0, 0]),
        makeEmbeddedNode('n2', 'Calculus', [0.9, 0.43, 0]),
        makeEmbeddedNode('n3', 'Unembedded Node'),
      ],
      edges: [],
    };

    // Only 2 embedded nodes -> must skip nudge so unembedded/offline maps never false-trigger
    const sparseFit = assessTopicFitInGraph(sparseGraph, [0, 0, 1]);
    expect(sparseFit.evaluated).toBe(false);
    expect(sparseFit.isDistal).toBe(false);
    expect(sparseFit.embeddedNodeCount).toBe(2);

    const embeddedGraph: KnowledgeGraph = {
      ...sparseGraph,
      nodes: [
        makeEmbeddedNode('n1', 'Linear Algebra', [1, 0, 0]),
        makeEmbeddedNode('n2', 'Calculus', [0.9, 0.43, 0]),
        makeEmbeddedNode('n3', 'Transformers', [0.85, 0.52, 0]),
      ],
    };

    // Related frontier topic in the same vector neighborhood -> not distal
    const relatedFit = assessTopicFitInGraph(embeddedGraph, [0.8, 0.6, 0]);
    expect(relatedFit.evaluated).toBe(true);
    expect(relatedFit.isDistal).toBe(false);
    expect(relatedFit.maxSimilarity).toBeGreaterThanOrEqual(FOREIGN_DOMAIN_SIMILARITY_THRESHOLD);
    expect(relatedFit.closestNodeLabel).toBe('Transformers');

    // Orthogonal unrelated domain -> distal (< 0.22)
    const distalFit = assessTopicFitInGraph(embeddedGraph, [0.05, 0.05, 0.997]);
    expect(distalFit.evaluated).toBe(true);
    expect(distalFit.isDistal).toBe(true);
    expect(distalFit.maxSimilarity).toBeLessThan(FOREIGN_DOMAIN_SIMILARITY_THRESHOLD);
    expect(distalFit.closestNodeId).toBe('n3');

    // Missing topic embedding -> skip cleanly
    expect(assessTopicFitInGraph(embeddedGraph, undefined).evaluated).toBe(false);
  });

  it('wires prerequisite candidates into target and builds ordered inward staircases on 100% naive graphs', () => {
    const naiveGraph: KnowledgeGraph = {
      schemaVersion: 1,
      id: 'naive_algebra',
      title: 'Abstract Algebra',
      description: '',
      defaultAudienceLevel: 'adult_expert',
      nodes: [
        {
          id: 'polynomial_rings',
          label: 'Polynomial Rings & Primitives',
          summary: 'Algebraic rings of polynomials and primitive elements.',
          domain: 'Algebra',
          status: 'UNVISITED',
          proficiency: {
            score: 0,
            stabilityDays: 0,
            lastReviewed: null,
            evidenceCount: 0,
            hasCausalExplanation: false,
          },
          misconceptions: [],
        },
      ],
      edges: [],
    };

    // Single prerequisite candidate via addCandidateNodesToGraph points candidate -> target
    const singlePrereqGraph = addCandidateNodesToGraph(naiveGraph, 'polynomial_rings', [
      {
        id: 'modular_arithmetic',
        label: 'Modular Arithmetic',
        summary: 'Arithmetic over remainders modulo n.',
        relationToTarget: 'prerequisite',
        rationale: 'Underpins quotient rings and fields.',
      },
    ]);
    expect(
      singlePrereqGraph.edges.some(
        (e) =>
          e.source === 'modular_arithmetic' &&
          e.target === 'polynomial_rings' &&
          e.relation === 'prerequisite',
      ),
    ).toBe(true);

    // Ordered inward prerequisite staircase on a 0%-visited graph: P1 -> P2 -> Target
    const chainResult = addPrerequisiteChainToGraph(naiveGraph, 'polynomial_rings', [
      {
        id: 'poly_arithmetic',
        label: 'Polynomial Arithmetic',
        summary: 'Adding, multiplying, and dividing polynomials.',
        relationToTarget: 'prerequisite',
        rationale: 'Basic manipulation of polynomials.',
      },
      {
        id: 'poly_factoring',
        label: 'Polynomial Factoring & Irreducibility',
        summary: 'Factoring polynomials into irreducible components.',
        relationToTarget: 'prerequisite',
        rationale: 'Immediate bridge to primitive polynomials.',
      },
    ]);

    expect(chainResult.addedNodeIds).toEqual(['poly_arithmetic', 'poly_factoring']);
    expect(chainResult.chainNodeIds).toEqual([
      'poly_arithmetic',
      'poly_factoring',
      'polynomial_rings',
    ]);
    expect(
      chainResult.graph.edges.some(
        (e) =>
          e.source === 'poly_arithmetic' &&
          e.target === 'poly_factoring' &&
          e.relation === 'prerequisite',
      ),
    ).toBe(true);
    expect(
      chainResult.graph.edges.some(
        (e) =>
          e.source === 'poly_factoring' &&
          e.target === 'polynomial_rings' &&
          e.relation === 'prerequisite',
      ),
    ).toBe(true);
    for (const id of chainResult.addedNodeIds) {
      const node = chainResult.graph.nodes.find((n) => n.id === id)!;
      expect(node.status).toBe('UNVISITED');
      expect(node.proficiency.score).toBe(0);
    }

    // Re-adding same chain deduplicates cleanly without creating duplicate nodes or edges
    const repeatResult = addPrerequisiteChainToGraph(chainResult.graph, 'polynomial_rings', [
      {
        id: 'poly_arithmetic',
        label: 'Polynomial Arithmetic',
        summary: 'Adding, multiplying, and dividing polynomials.',
        relationToTarget: 'prerequisite',
        rationale: 'Basic manipulation of polynomials.',
      },
    ]);
    expect(repeatResult.addedNodeIds).toEqual([]);
    expect(repeatResult.graph.nodes.length).toBe(chainResult.graph.nodes.length);
  });

  it('builds a SpaceConstellation combining explicit SpaceLinks and MiniLM centroid clusters while separating unrelated domains', () => {
    const now = new Date('2026-12-18T12:00:00Z');
    const makeSpace = (
      id: string,
      title: string,
      nodes: KnowledgeNode[],
    ): KnowledgeGraph => ({
      schemaVersion: 1,
      id,
      title,
      description: `${title} description`,
      defaultAudienceLevel: 'adult_general',
      nodes,
      edges: [],
    });

    const mlSpace = makeSpace('ml_space', 'Machine Learning', [
      {
        id: 'm1',
        label: 'Gradient Descent',
        summary: 'Optimization',
        embedding: [0.95, 0.31, 0],
        status: 'VISITED',
        proficiency: {
          score: 0.9,
          stabilityDays: 20,
          lastReviewed: '2026-12-17T12:00:00Z',
          evidenceCount: 3,
          hasCausalExplanation: true,
        },
        misconceptions: [],
      },
      {
        id: 'm2',
        label: 'Decayed Node',
        summary: 'Needs review',
        embedding: [0.92, 0.39, 0],
        status: 'VISITED',
        proficiency: {
          score: 0.82,
          stabilityDays: 2,
          lastReviewed: '2026-10-01T12:00:00Z',
          evidenceCount: 2,
          hasCausalExplanation: true,
        },
        misconceptions: [],
      },
    ]);

    const linearAlgSpace = makeSpace('la_space', 'Linear Algebra Foundations', [
      {
        id: 'l1',
        label: 'Vectors',
        summary: 'Vector spaces',
        embedding: [0.98, 0.2, 0],
        status: 'UNVISITED',
        proficiency: {
          score: 0,
          stabilityDays: 0,
          lastReviewed: null,
          evidenceCount: 0,
          hasCausalExplanation: false,
        },
        misconceptions: [],
      },
    ]);

    const deepLearningSpace = makeSpace('dl_space', 'Deep Learning', [
      {
        id: 'd1',
        label: 'Transformers',
        summary: 'Attention',
        embedding: [0.9, 0.43, 0],
        status: 'UNVISITED',
        proficiency: {
          score: 0,
          stabilityDays: 0,
          lastReviewed: null,
          evidenceCount: 0,
          hasCausalExplanation: false,
        },
        misconceptions: [],
      },
    ]);

    const tunisiaSpace = makeSpace('tunisia_space', 'Tunisia History & Culture', [
      {
        id: 't1',
        label: 'Carthage',
        summary: 'Ancient Mediterranean civilization',
        embedding: [0, 0, 1],
        status: 'UNVISITED',
        proficiency: {
          score: 0,
          stabilityDays: 0,
          lastReviewed: null,
          evidenceCount: 0,
          hasCausalExplanation: false,
        },
        misconceptions: [],
      },
    ]);

    const explicitLinks: SpaceLink[] = [
      {
        id: 'slink_la_ml',
        profileId: 'profile_1',
        sourceGraphId: 'la_space',
        targetGraphId: 'ml_space',
        relation: 'remediates',
        targetNodeId: 'm1',
        targetNodeLabel: 'Gradient Descent',
        createdAt: '2026-12-18T10:00:00Z',
      },
    ];

    expect(computeGraphCentroid(mlSpace)).toHaveLength(3);

    const constellation = buildSpaceConstellation(
      [mlSpace, linearAlgSpace, deepLearningSpace, tunisiaSpace],
      explicitLinks,
      { now },
    );

    expect(constellation.nodes).toHaveLength(4);
    const mlNode = constellation.nodes.find((n) => n.id === 'ml_space')!;
    expect(mlNode.masteredCount).toBe(1);
    expect(mlNode.reviewDueCount).toBe(1);
    expect(mlNode.hasCentroid).toBe(true);

    // Explicit link present and NOT duplicated by a semantic edge for the same pair (la_space <-> ml_space)
    expect(constellation.explicitLinkCount).toBe(1);
    const laMlEdges = constellation.edges.filter(
      (e) =>
        (e.source === 'la_space' && e.target === 'ml_space') ||
        (e.source === 'ml_space' && e.target === 'la_space'),
    );
    expect(laMlEdges).toHaveLength(1);
    expect(laMlEdges[0]?.kind).toBe('explicit');

    // Similar unlinked spaces (ml_space <-> dl_space, la_space <-> dl_space) get automatic semantic edges >= threshold
    const mlDlEdge = constellation.edges.find(
      (e) =>
        e.kind === 'semantic' &&
        ((e.source === 'ml_space' && e.target === 'dl_space') ||
          (e.source === 'dl_space' && e.target === 'ml_space')),
    );
    expect(mlDlEdge).toBeDefined();
    if (mlDlEdge?.kind === 'semantic') {
      expect(mlDlEdge.similarity).toBeGreaterThanOrEqual(CONSTELLATION_SEMANTIC_EDGE_THRESHOLD);
    }

    // Orthogonal Tunisia space floats cleanly with zero semantic edges to the math/ML cluster
    expect(
      constellation.edges.some(
        (e) => e.source === 'tunisia_space' || e.target === 'tunisia_space',
      ),
    ).toBe(false);
  });

  it('selectCrossSpaceAnchors borrows mastered concepts ONLY from explicitly linked prerequisite/remediation spaces', () => {
    const makeVisitedNode = (id: string, label: string, score: number, embedding: number[]): KnowledgeNode => ({
      id,
      label,
      summary: `${label} summary`,
      embedding,
      status: 'VISITED',
      proficiency: {
        score,
        stabilityDays: 14,
        lastReviewed: '2026-12-18T00:00:00Z',
        evidenceCount: 3,
        hasCausalExplanation: score >= 0.8,
      },
      misconceptions: [],
    });

    const targetNode: KnowledgeNode = {
      id: 'poly_rings',
      label: 'Polynomial Rings',
      summary: 'Rings of polynomials over fields.',
      embedding: [0.9, 0.43, 0],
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

    const algebraSpace: KnowledgeGraph = {
      schemaVersion: 1,
      id: 'abstract_algebra',
      title: 'Abstract Algebra',
      description: '',
      defaultAudienceLevel: 'adult_expert',
      nodes: [targetNode],
      edges: [],
    };

    const foundationsSpace: KnowledgeGraph = {
      schemaVersion: 1,
      id: 'poly_foundations',
      title: 'Polynomial Foundations',
      description: '',
      defaultAudienceLevel: 'adult_general',
      nodes: [makeVisitedNode('poly_factoring', 'Polynomial Factoring', 0.92, [0.95, 0.31, 0])],
      edges: [],
    };

    const unrelatedHistorySpace: KnowledgeGraph = {
      schemaVersion: 1,
      id: 'tunisia_history',
      title: 'Tunisia History',
      description: '',
      defaultAudienceLevel: 'adult_general',
      nodes: [makeVisitedNode('carthage', 'Carthage', 0.99, [0, 0, 1])],
      edges: [],
    };

    const links: SpaceLink[] = [
      {
        id: 'link_remed',
        profileId: 'p1',
        sourceGraphId: 'poly_foundations',
        targetGraphId: 'abstract_algebra',
        targetNodeId: 'poly_rings',
        relation: 'remediates',
        createdAt: '2026-12-18T10:00:00Z',
      },
      {
        id: 'link_unrelated_related_only',
        profileId: 'p1',
        sourceGraphId: 'tunisia_history',
        targetGraphId: 'abstract_algebra',
        relation: 'related',
        createdAt: '2026-12-18T10:00:00Z',
      },
    ];

    const borrowed = selectCrossSpaceAnchors(
      targetNode,
      algebraSpace,
      [algebraSpace, foundationsSpace, unrelatedHistorySpace],
      links,
    );

    expect(borrowed).toHaveLength(1);
    expect(borrowed[0]?.label).toBe('Polynomial Factoring (Polynomial Foundations)');
    expect(borrowed.some((a) => a.label.includes('Carthage'))).toBe(false);
  });
});

describe('Deterministic epistemic gamification engine', () => {
  function makeSession(overrides: Partial<SessionRecord> & { id: string; completedAt: string }): SessionRecord {
    return {
      profileId: 'p1',
      graphId: 'g1',
      targetNodeId: 'n1',
      mode: 'SCAFFOLD',
      providerId: 'mock',
      messages: [],
      diff: {
        targetNodeId: overrides.targetNodeId ?? 'n1',
        reasoningQuality: 3,
        demonstratedCausalReasoning: true,
        usedMultipleChoiceOnly: false,
        evidenceSummary: 'Clear causal explanation.',
        misconceptionsDetected: [],
        resolvedMisconceptions: [],
        proposedAdjacentNodes: [],
      },
      ...overrides,
    };
  }

  it('defaults gamificationLevel to full for youth profiles and subtle for adults while honoring explicit overrides', () => {
    expect(resolveEffectiveGamificationLevel({ audienceLevel: 'child_elementary' })).toBe('full');
    expect(resolveEffectiveGamificationLevel({ audienceLevel: 'youth_middle_high' })).toBe('full');
    expect(resolveEffectiveGamificationLevel({ audienceLevel: 'adult_general' })).toBe('subtle');
    expect(resolveEffectiveGamificationLevel({ audienceLevel: 'adult_expert' })).toBe('subtle');
    expect(
      resolveEffectiveGamificationLevel({
        audienceLevel: 'adult_expert',
        gamificationLevel: 'full',
      }),
    ).toBe('full');
    expect(
      resolveEffectiveGamificationLevel({
        audienceLevel: 'child_elementary',
        gamificationLevel: 'off',
      }),
    ).toBe('off');
  });

  it('computes forgiving thinking streaks with 1 automatic Grace Day per 5 active study days', () => {
    const now = new Date('2026-12-22T12:00:00Z');
    // 5 active days with a 1-day skipped gap on Dec 20 (still survives via 1 earned Grace Day!)
    const sessions: SessionRecord[] = [
      makeSession({ id: 's1', completedAt: '2026-12-16T10:00:00Z' }),
      makeSession({ id: 's2', completedAt: '2026-12-17T10:00:00Z' }),
      makeSession({ id: 's3', completedAt: '2026-12-18T10:00:00Z' }),
      makeSession({ id: 's4', completedAt: '2026-12-19T10:00:00Z' }),
      makeSession({ id: 's5', completedAt: '2026-12-21T10:00:00Z' }),
      makeSession({ id: 's6', completedAt: '2026-12-22T09:00:00Z' }),
    ];

    const summary = computeStreakSummary(sessions, now);
    expect(summary.activeDaysTotal).toBe(6);
    expect(summary.completedToday).toBe(true);
    expect(summary.currentStreakDays).toBe(6);
    expect(summary.bestStreakDays).toBe(6);
    expect(summary.graceDaysAvailable).toBe(0);
  });

  it('computes epistemic medals, confidence calibration, domain mastery, Next Quest priority, and Fog-of-War visibility', () => {
    const now = new Date('2026-12-22T12:00:00Z');
    const graph: KnowledgeGraph = {
      schemaVersion: 1,
      id: 'g1',
      title: 'ML Foundations',
      description: '',
      defaultAudienceLevel: 'adult_expert',
      nodes: [
        {
          id: 'n_mastered',
          label: 'Vectors',
          summary: 'Linear spaces.',
          domain: 'Foundations',
          embedding: [1, 0, 0],
          status: 'VISITED',
          proficiency: {
            score: 0.9,
            stabilityDays: 30,
            lastReviewed: '2026-12-21T12:00:00Z',
            evidenceCount: 3,
            hasCausalExplanation: true,
          },
          misconceptions: [],
        },
        {
          id: 'n_decayed',
          label: 'Chain Rule',
          summary: 'Derivative composition.',
          domain: 'Calculus',
          embedding: [0.9, 0.4, 0],
          status: 'VISITED',
          proficiency: {
            score: 0.84,
            stabilityDays: 3,
            lastReviewed: '2026-11-01T12:00:00Z',
            evidenceCount: 2,
            hasCausalExplanation: true,
          },
          misconceptions: [],
        },
        {
          id: 'n_scaffold',
          label: 'Dot Product Attention',
          summary: 'Query-key dot products.',
          domain: 'Transformers',
          embedding: [0.95, 0.25, 0],
          status: 'UNVISITED',
          proficiency: {
            score: 0,
            stabilityDays: 0,
            lastReviewed: null,
            evidenceCount: 0,
            hasCausalExplanation: false,
          },
          misconceptions: [],
        },
        {
          id: 'n_far',
          label: 'Diffusion Score Matching',
          summary: 'Score-based generative SDEs.',
          domain: 'Generative',
          embedding: [0, 0, 1],
          status: 'UNVISITED',
          proficiency: {
            score: 0,
            stabilityDays: 0,
            lastReviewed: null,
            evidenceCount: 0,
            hasCausalExplanation: false,
          },
          misconceptions: [],
        },
      ],
      edges: [
        { source: 'n_mastered', target: 'n_scaffold', relation: 'prerequisite', weight: 0.8 },
        { source: 'n_scaffold', target: 'n_far', relation: 'extends', weight: 0.6 },
      ],
    };

    const secondGraph: KnowledgeGraph = {
      schemaVersion: 1,
      id: 'g2',
      title: 'Algebra Foundations',
      description: '',
      defaultAudienceLevel: 'adult_general',
      nodes: [
        {
          id: 'alg_basics',
          label: 'Linear Equations',
          summary: 'Solving ax+b=c.',
          domain: 'Basics',
          status: 'VISITED',
          proficiency: {
            score: 0.88,
            stabilityDays: 14,
            lastReviewed: '2026-12-21T12:00:00Z',
            evidenceCount: 2,
            hasCausalExplanation: true,
          },
          misconceptions: [],
        },
      ],
      edges: [],
    };

    const metrics = computeGraphMetrics(graph, now);
    const sessions: SessionRecord[] = [
      makeSession({
        id: 's_myth',
        completedAt: '2026-12-22T10:00:00Z',
        mode: 'REVIEW',
        selfConfidence: 'solid',
        diff: {
          targetNodeId: 'n_mastered',
          reasoningQuality: 4,
          demonstratedCausalReasoning: true,
          usedMultipleChoiceOnly: false,
          evidenceSummary: 'Synthesized edge cases.',
          misconceptionsDetected: [],
          resolvedMisconceptions: ['confused norm with dot product'],
          proposedAdjacentNodes: [],
        },
      }),
      makeSession({
        id: 's_cal_guess',
        completedAt: '2026-12-22T11:00:00Z',
        selfConfidence: 'guessing',
        diff: {
          targetNodeId: 'n_decayed',
          reasoningQuality: 2,
          demonstratedCausalReasoning: false,
          usedMultipleChoiceOnly: false,
          evidenceSummary: 'Honest partial intuition.',
          misconceptionsDetected: [],
          resolvedMisconceptions: [],
          proposedAdjacentNodes: [],
        },
      }),
      makeSession({
        id: 's_cal_intuition',
        completedAt: '2026-12-22T11:30:00Z',
        selfConfidence: 'intuition',
        diff: {
          targetNodeId: 'n_mastered',
          reasoningQuality: 3,
          demonstratedCausalReasoning: true,
          usedMultipleChoiceOnly: false,
          evidenceSummary: 'Accurate causal explanation.',
          misconceptionsDetected: [],
          resolvedMisconceptions: [],
          proposedAdjacentNodes: [],
        },
      }),
    ];

    const links: SpaceLink[] = [
      {
        id: 'sl_1',
        profileId: 'p1',
        sourceGraphId: 'g2',
        targetGraphId: 'g1',
        targetNodeId: 'n_mastered',
        relation: 'remediates',
        createdAt: '2026-12-20T10:00:00Z',
      },
    ];

    // Calibration: all 3 rated sessions honestly matched rubric quality
    const calibration = computeCalibrationSummary(sessions);
    expect(calibration).toEqual({
      ratedSessions: 3,
      calibratedSessions: 3,
      calibrationRate: 1,
    });

    // Domain mastery: Foundations (1/1 mastered) is charted
    const domains = computeDomainMastery(graph, metrics);
    expect(domains.find((d) => d.domain === 'Foundations')?.isCharted).toBe(true);

    // Next Quest prioritizes urgent Memory Rescue on decayed node first
    const quest = selectNextQuest(graph, metrics);
    expect(quest?.kind).toBe('memory_rescue');
    expect(quest?.nodeId).toBe('n_decayed');

    // When no visited nodes have decayed retention (needsReview === false), Next Quest advances to closest_scaffold (never flagging a 100% retention node as Memory Rescue!)
    const freshGraph: KnowledgeGraph = {
      ...graph,
      nodes: graph.nodes.map((n) =>
        n.id === 'n_decayed'
          ? {
              ...n,
              proficiency: {
                ...n.proficiency,
                lastReviewed: now.toISOString(),
                stabilityDays: 14,
              },
            }
          : n,
      ),
    };
    const freshMetrics = computeGraphMetrics(freshGraph, now);
    const freshQuest = selectNextQuest(freshGraph, freshMetrics);
    expect(freshQuest?.kind).toBe('closest_scaffold');
    expect(freshQuest?.nodeId).toBe('n_scaffold');

    // Fog of War illuminates visited nodes, reveals 1-hop scaffold neighbor, and fogs distant 2-hop frontier
    const fog = computeFogVisibility(graph, metrics);
    expect(fog.n_mastered).toBe('illuminated');
    expect(fog.n_scaffold).toBe('visible');
    expect(fog.n_far).toBe('fogged');

    // Full summary unlocks Causal Key, Mythbuster, Memory Guardian, Deep Transfer,
    // Foundations Climber, Constellation Navigator, and Calibrated Thinker
    const summary = computeGamificationSummary({
      activeGraph: graph,
      allGraphs: [graph, secondGraph],
      nodeMetrics: metrics,
      sessions,
      spaceLinks: links,
      now,
    });
    const unlockedIds = new Set(summary.medals.filter((m) => m.unlocked).map((m) => m.id));
    expect(unlockedIds.has('causal_key')).toBe(true);
    expect(unlockedIds.has('mythbuster')).toBe(true);
    expect(unlockedIds.has('memory_guardian')).toBe(true);
    expect(unlockedIds.has('deep_transfer')).toBe(true);
    expect(unlockedIds.has('foundations_climber')).toBe(true);
    expect(unlockedIds.has('constellation_navigator')).toBe(true);
    expect(unlockedIds.has('calibrated_thinker')).toBe(true);
  });

  it('identifies true prerequisite entry roots (ignoring related edges), prioritizes them on naive spaces, and reveals them first in Fog of War', () => {
    const naiveNode = (id: string, label: string): KnowledgeNode => ({
      id,
      label,
      summary: `${label} summary.`,
      domain: 'Core',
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

    // Hierarchical naive graph: root_a -> mid_b -> adv_c -> deep_d -> cap_e, plus a non-prereq sibling
    const hierarchicalGraph: KnowledgeGraph = {
      schemaVersion: 1,
      id: 'naive_math',
      title: 'Algebra Ladder',
      description: '',
      defaultAudienceLevel: 'youth_middle_high',
      nodes: [
        naiveNode('adv_c', 'Quadratic Formula'),
        naiveNode('mid_b', 'Linear Equations'),
        naiveNode('root_a', 'Variables & Expressions'),
        naiveNode('deep_d', 'Polynomial Roots'),
        naiveNode('cap_e', 'Complex Factorization'),
        naiveNode('sibling_x', 'Graphing Symmetry'),
      ],
      edges: [
        { source: 'root_a', target: 'mid_b', relation: 'prerequisite', weight: 0.85 },
        { source: 'mid_b', target: 'adv_c', relation: 'prerequisite', weight: 0.82 },
        { source: 'adv_c', target: 'deep_d', relation: 'prerequisite', weight: 0.8 },
        { source: 'deep_d', target: 'cap_e', relation: 'prerequisite', weight: 0.78 },
        { source: 'adv_c', target: 'sibling_x', relation: 'related', weight: 0.7 },
      ],
    };

    const roots = computePrerequisiteEntryRoots(hierarchicalGraph);
    expect(Array.from(roots)).toEqual(['root_a']);

    const metrics = computeGraphMetrics(hierarchicalGraph);
    const quest = selectNextQuest(hierarchicalGraph, metrics);
    expect(quest?.kind).toBe('frontier_expedition');
    expect(quest?.nodeId).toBe('root_a');
    expect(quest?.reason).toContain('Foundational starting point');

    const fog = computeFogVisibility(hierarchicalGraph, metrics);
    expect(fog.root_a).toBe('visible');
    expect(fog.cap_e).toBe('fogged');

    // Non-hierarchical survey graph with ZERO prerequisite edges -> no fake entry roots
    const surveyGraph: KnowledgeGraph = {
      schemaVersion: 1,
      id: 'naive_survey',
      title: 'Mediterranean Culture',
      description: '',
      defaultAudienceLevel: 'adult_general',
      nodes: [naiveNode('food', 'Cuisine'), naiveNode('arch', 'Architecture')],
      edges: [{ source: 'food', target: 'arch', relation: 'related', weight: 0.75 }],
    };
    expect(computePrerequisiteEntryRoots(surveyGraph).size).toBe(0);
  });
});

describe('practice engine: local deterministic MCQ & Drill grading', () => {
  const sampleMcq: McqItem = {
    id: 'mcq_1',
    prompt: 'Why do we scale dot products by 1/sqrt(d_k) in self-attention?',
    options: [
      { text: 'To prevent softmax logits from saturating at large d_k' },
      {
        text: 'To force attention weights to be uniform',
        impliedMisconception: 'believes scaling flattens all attention weights equally',
      },
      {
        text: 'To make the output matrix orthogonal',
        impliedMisconception: 'confuses scaling with orthogonalization',
      },
    ],
    correctIndex: 0,
    hint: 'Think about how dot-product variance grows with dimension.',
    explanation: 'Dot-product variance grows linearly with d_k, saturating softmax gradients.',
    difficulty: 2,
  };

  it('grades MCQ selections deterministically and extracts distractor impliedMisconception', () => {
    const right = gradeMcqAnswer(sampleMcq, 0);
    expect(right.correct).toBe(true);
    expect(right.impliedMisconception).toBeUndefined();

    const wrong = gradeMcqAnswer(sampleMcq, 1);
    expect(wrong.correct).toBe(false);
    expect(wrong.impliedMisconception).toBe('believes scaling flattens all attention weights equally');
  });

  it('checks numeric and single-variable algebraic equivalence without eval', () => {
    expect(areExpressionsEquivalent('0.5', '1/2')).toBe(true);
    expect(areExpressionsEquivalent('4.0', '4')).toBe(true);
    expect(areExpressionsEquivalent('−3', '-3')).toBe(true);
    expect(areExpressionsEquivalent('x = 4', '4')).toBe(true);
    expect(areExpressionsEquivalent('2*(x+1)', '2x + 2')).toBe(true);
    expect(areExpressionsEquivalent('(x-1)(x+1)', 'x^2 - 1')).toBe(true);
    expect(areExpressionsEquivalent('2y + 2', '2x + 2')).toBe(false);
    expect(areExpressionsEquivalent('2x + 1', '2x + 2')).toBe(false);
  });

  it('grades Drill items across math_expression, numeric, exact_text, and extracts commonErrors', () => {
    const fracDrill: DrillItem = {
      id: 'd_frac',
      prompt: 'Evaluate 1/4 + 1/4',
      expectedAnswer: '0.5',
      acceptedVariants: ['1/2'],
      gradingMode: 'math_expression',
      hint: 'Combine equal denominators.',
      explanation: '1/4 + 1/4 = 2/4 = 1/2 = 0.5.',
      commonErrors: [
        {
          pattern: '2/8',
          matchType: 'numeric',
          impliedMisconception: 'adds denominators directly when adding fractions',
        },
        {
          pattern: 'two eighths',
          matchType: 'substring',
          impliedMisconception: 'adds denominators directly when adding fractions',
        },
      ],
      difficulty: 1,
    };

    expect(gradeDrillAnswer(fracDrill, '1/2').correct).toBe(true);
    expect(gradeDrillAnswer(fracDrill, '$0.50$').correct).toBe(true);
    expect(gradeDrillAnswer(fracDrill, '0.25').impliedMisconception).toBe(
      'adds denominators directly when adding fractions',
    );
    expect(gradeDrillAnswer(fracDrill, 'I got two eighths!').impliedMisconception).toBe(
      'adds denominators directly when adding fractions',
    );

    const textDrill: DrillItem = {
      id: 'd_text',
      prompt: 'Which matrix carries the content blended by attention weights?',
      expectedAnswer: 'Value',
      acceptedVariants: ['V', 'values'],
      gradingMode: 'exact_text',
      hint: 'Q matches K, then weights sum __.',
      explanation: 'Attention computes a weighted sum of Value vectors.',
      commonErrors: [
        {
          pattern: 'key',
          matchType: 'exact',
          impliedMisconception: 'confuses Keys with Values in attention output',
        },
      ],
      difficulty: 2,
    };

    expect(gradeDrillAnswer(textDrill, '  value. ').correct).toBe(true);
    expect(gradeDrillAnswer(textDrill, 'v').correct).toBe(true);
    expect(gradeDrillAnswer(textDrill, 'Key').impliedMisconception).toBe(
      'confuses Keys with Values in attention output',
    );
  });

  it('evaluates fluency pass rules, deduplicates misconceptions, and keeps causal reasoning false', () => {
    const streakPass = evaluatePracticeRun('mcq', 5, [
      { itemId: '1', correct: true, learnerAnswer: '0' },
      { itemId: '2', correct: true, learnerAnswer: '1' },
      { itemId: '3', correct: true, learnerAnswer: '2' },
      { itemId: '4', correct: false, learnerAnswer: '0', impliedMisconception: 'trap A' },
      { itemId: '5', correct: false, learnerAnswer: '0', impliedMisconception: 'TRAP A' },
    ]);
    expect(streakPass.bestStreak).toBe(3);
    expect(streakPass.fluencyPassed).toBe(true);
    expect(streakPass.detectedMisconceptions).toEqual(['trap A']);

    const accuracyPass = evaluatePracticeRun('drill', 5, [
      { itemId: '1', correct: true, learnerAnswer: '4' },
      { itemId: '2', correct: true, learnerAnswer: '4' },
      { itemId: '3', correct: false, learnerAnswer: '2' },
      { itemId: '4', correct: true, learnerAnswer: '4' },
      { itemId: '5', correct: true, learnerAnswer: '4' },
    ]);
    expect(accuracyPass.bestStreak).toBe(2);
    expect(accuracyPass.accuracy).toBe(0.8);
    expect(accuracyPass.fluencyPassed).toBe(true);

    const failRun = evaluatePracticeRun('drill', 5, [
      { itemId: '1', correct: true, learnerAnswer: '4' },
      { itemId: '2', correct: false, learnerAnswer: '1' },
      { itemId: '3', correct: true, learnerAnswer: '4' },
      { itemId: '4', correct: false, learnerAnswer: '1' },
      { itemId: '5', correct: false, learnerAnswer: '1' },
    ]);
    expect(failRun.fluencyPassed).toBe(false);

    const mcqDiff = buildPracticeCartographerDiff('node_a', streakPass);
    expect(mcqDiff.demonstratedCausalReasoning).toBe(false);
    expect(mcqDiff.usedMultipleChoiceOnly).toBe(true);
    expect(mcqDiff.reasoningQuality).toBe(2);

    const drillPassDiff = buildPracticeCartographerDiff('node_a', accuracyPass);
    expect(drillPassDiff.demonstratedCausalReasoning).toBe(false);
    expect(drillPassDiff.usedMultipleChoiceOnly).toBe(false);
    expect(drillPassDiff.reasoningQuality).toBe(3);
  });
});

describe('mastery engine: format-weighted FSRS, same-day damping, and transcript floor scoping', () => {
  const baseUnvisited: KnowledgeNode = {
    id: 'quadratics',
    label: 'Quadratic Equations',
    summary: 'Solving ax^2 + bx + c = 0.',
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

  it('caps MCQ score below 0.80, caps stability at 7d, and records practiceFluency.mcqPassed', () => {
    const start = new Date('2026-12-01T12:00:00Z');
    const summary = evaluatePracticeRun('mcq', 4, [
      { itemId: '1', correct: true, learnerAnswer: '0' },
      { itemId: '2', correct: true, learnerAnswer: '0' },
      { itemId: '3', correct: true, learnerAnswer: '0' },
      { itemId: '4', correct: true, learnerAnswer: '0' },
    ]);
    const diff = buildPracticeCartographerDiff('quadratics', summary);

    let node: KnowledgeNode = {
      ...baseUnvisited,
      status: 'VISITED',
      proficiency: {
        score: 0.74,
        stabilityDays: 6.5,
        lastReviewed: '2026-11-28T12:00:00Z',
        evidenceCount: 2,
        hasCausalExplanation: false,
      },
    };

    // Retention is below 0.95 after 3 days on 6.5d stability (~0.952 -> use 4 days)
    const after4Days = new Date('2026-12-02T12:00:00Z');
    node = applyCartographerDiff(node, diff, after4Days, {
      format: 'mcq',
      practiceSummary: summary,
    });

    expect(node.proficiency.score).toBeLessThanOrEqual(NON_CAUSAL_SCORE_CAP);
    expect(node.proficiency.hasCausalExplanation).toBe(false);
    expect(node.proficiency.stabilityDays).toBeLessThanOrEqual(MCQ_MAX_STABILITY_DAYS);
    expect(node.proficiency.practiceFluency?.mcqPassed).toBe(true);
    expect(node.proficiency.practiceFluency?.bestStreak).toBe(4);
    expect(start).toBeDefined();
  });

  it('caps Drill stability at 21d for non-causal nodes and rescues decayed mastered nodes', () => {
    const summary = evaluatePracticeRun('drill', 4, [
      { itemId: '1', correct: true, learnerAnswer: '4' },
      { itemId: '2', correct: true, learnerAnswer: '4' },
      { itemId: '3', correct: true, learnerAnswer: '4' },
      { itemId: '4', correct: true, learnerAnswer: '4' },
    ]);
    const diff = buildPracticeCartographerDiff('quadratics', summary);

    const nonCausalNode: KnowledgeNode = {
      ...baseUnvisited,
      status: 'VISITED',
      proficiency: {
        score: 0.72,
        stabilityDays: 19,
        lastReviewed: '2026-11-10T12:00:00Z',
        evidenceCount: 3,
        hasCausalExplanation: false,
      },
    };
    const updatedNonCausal = applyCartographerDiff(
      nonCausalNode,
      diff,
      new Date('2026-12-01T12:00:00Z'),
      { format: 'drill', practiceSummary: summary },
    );
    expect(updatedNonCausal.proficiency.score).toBeLessThanOrEqual(NON_CAUSAL_SCORE_CAP);
    expect(updatedNonCausal.proficiency.hasCausalExplanation).toBe(false);
    expect(updatedNonCausal.proficiency.stabilityDays).toBe(DRILL_MAX_STABILITY_DAYS);
    expect(updatedNonCausal.proficiency.practiceFluency?.drillPassed).toBe(true);

    // Mastered node that decayed below RETENTION_REVIEW_THRESHOLD (0.80)
    const decayedMastered: KnowledgeNode = {
      ...baseUnvisited,
      status: 'VISITED',
      proficiency: {
        score: 0.88,
        stabilityDays: 30,
        lastReviewed: '2026-06-01T12:00:00Z',
        evidenceCount: 6,
        hasCausalExplanation: true,
      },
    };
    const reviewNow = new Date('2026-12-01T12:00:00Z');
    expect(computeRetentionProbability(decayedMastered.proficiency, reviewNow)).toBeLessThan(
      RETENTION_REVIEW_THRESHOLD,
    );
    const rescued = applyCartographerDiff(decayedMastered, diff, reviewNow, {
      format: 'drill',
      practiceSummary: summary,
    });
    expect(rescued.proficiency.hasCausalExplanation).toBe(true);
    expect(rescued.proficiency.score).toBe(0.88);
    expect(rescued.proficiency.stabilityDays).toBeCloseTo(37.5, 2);
  });

  it('prevents same-day rapid-fire repeats (R > 0.95) from compounding stability', () => {
    const t0 = new Date('2026-12-10T12:00:00Z');
    const summary = evaluatePracticeRun('drill', 4, [
      { itemId: '1', correct: true, learnerAnswer: '56' },
      { itemId: '2', correct: true, learnerAnswer: '4' },
      { itemId: '3', correct: true, learnerAnswer: '-3' },
      { itemId: '4', correct: true, learnerAnswer: '0.5' },
    ]);
    const drillDiff = buildPracticeCartographerDiff('quadratics', summary);

    let drillNode: KnowledgeNode = {
      ...baseUnvisited,
      status: 'VISITED',
      proficiency: {
        score: 0.5,
        stabilityDays: 5,
        lastReviewed: t0.toISOString(),
        evidenceCount: 1,
        hasCausalExplanation: false,
      },
    };

    for (let i = 1; i <= 4; i += 1) {
      const nextTime = new Date(t0.getTime() + i * 2 * 60_000);
      expect(computeRetentionProbability(drillNode.proficiency, nextTime)).toBeGreaterThan(
        HIGH_RETENTION_DAMPING_THRESHOLD,
      );
      drillNode = applyCartographerDiff(drillNode, drillDiff, nextTime, {
        format: 'drill',
        practiceSummary: summary,
      });
    }
    expect(drillNode.proficiency.stabilityDays).toBe(5);

    // Quality 1 lapse still reduces stability even at high retention
    const lapseDiff: CartographerDiff = {
      ...drillDiff,
      reasoningQuality: 1,
    };
    const lapsed = applyCartographerDiff(
      drillNode,
      lapseDiff,
      new Date(t0.getTime() + 10 * 60_000),
      { format: 'drill', practiceSummary: { ...summary, accuracy: 0.25, fluencyPassed: false } },
    );
    expect(lapsed.proficiency.stabilityDays).toBeLessThan(5);
  });

  it('applies MIN_CAUSAL_LEARNER_CHARS transcript floor only to socratic sessions', () => {
    const shortMessages = [
      { role: 'user' as const, content: '56', timestamp: '2026-12-10T12:00:00Z' },
    ];
    const diff: CartographerDiff = {
      targetNodeId: 'quadratics',
      reasoningQuality: 3,
      demonstratedCausalReasoning: false,
      usedMultipleChoiceOnly: false,
      evidenceSummary: 'Drill passed.',
      misconceptionsDetected: [],
      resolvedMisconceptions: [],
      proposedAdjacentNodes: [],
    };

    expect(enforceTranscriptMasteryFloor(diff, shortMessages, 'socratic').reasoningQuality).toBe(2);
    expect(enforceTranscriptMasteryFloor(diff, shortMessages, 'drill').reasoningQuality).toBe(3);
    expect(enforceTranscriptMasteryFloor(diff, shortMessages, 'mcq').reasoningQuality).toBe(3);
  });

  it('damps same-day rapid-fire socratic repeats and forwards format/practiceSummary in applyCartographerDiffToGraph', () => {
    const t0 = new Date('2026-12-10T12:00:00Z');
    const socraticDiff: CartographerDiff = {
      targetNodeId: 'quadratics',
      reasoningQuality: 4,
      demonstratedCausalReasoning: true,
      usedMultipleChoiceOnly: false,
      evidenceSummary: 'Deep causal synthesis.',
      misconceptionsDetected: [],
      resolvedMisconceptions: [],
      proposedAdjacentNodes: [],
    };

    let socraticNode: KnowledgeNode = {
      ...baseUnvisited,
      status: 'VISITED',
      proficiency: {
        score: 0.75,
        stabilityDays: 10,
        lastReviewed: t0.toISOString(),
        evidenceCount: 2,
        hasCausalExplanation: true,
      },
    };

    for (let i = 1; i <= 4; i += 1) {
      const nextTime = new Date(t0.getTime() + i * 2 * 60_000);
      expect(computeRetentionProbability(socraticNode.proficiency, nextTime)).toBeGreaterThan(
        HIGH_RETENTION_DAMPING_THRESHOLD,
      );
      socraticNode = applyCartographerDiff(socraticNode, socraticDiff, nextTime, {
        format: 'socratic',
      });
    }
    expect(socraticNode.proficiency.stabilityDays - 10).toBeLessThanOrEqual(0.05);

    const mcqSummary = evaluatePracticeRun('mcq', 4, [
      { itemId: '1', correct: true, learnerAnswer: '0' },
      { itemId: '2', correct: true, learnerAnswer: '0' },
      { itemId: '3', correct: true, learnerAnswer: '0' },
      { itemId: '4', correct: true, learnerAnswer: '0' },
    ]);
    const mcqDiff = buildPracticeCartographerDiff('quadratics', mcqSummary);
    const graph: KnowledgeGraph = {
      schemaVersion: 1,
      id: 'graph_forward',
      title: 'Graph Forward',
      description: '',
      defaultAudienceLevel: 'adult_general',
      nodes: [
        {
          ...baseUnvisited,
          status: 'VISITED',
          proficiency: {
            score: 0.75,
            stabilityDays: 6.8,
            lastReviewed: '2026-12-01T12:00:00Z',
            evidenceCount: 2,
            hasCausalExplanation: false,
          },
        },
      ],
      edges: [],
    };
    const updatedGraph = applyCartographerDiffToGraph(graph, mcqDiff, {
      now: new Date('2026-12-10T12:00:00Z'),
      format: 'mcq',
      practiceSummary: mcqSummary,
    });
    const updatedNode = updatedGraph.nodes[0]!;
    expect(updatedNode.proficiency.score).toBeLessThanOrEqual(NON_CAUSAL_SCORE_CAP);
    expect(updatedNode.proficiency.hasCausalExplanation).toBe(false);
    expect(updatedNode.proficiency.stabilityDays).toBeLessThanOrEqual(MCQ_MAX_STABILITY_DAYS);
    expect(updatedNode.proficiency.practiceFluency?.mcqPassed).toBe(true);
  });
});

describe('rigor engine: adaptive tier hysteresis and locking', () => {
  const makeSession = (
    idx: number,
    overrides: Partial<SessionRecord> & {
      reasoningQuality?: 1 | 2 | 3 | 4;
      causal?: boolean;
      misconceptions?: string[];
      accuracy?: number;
    } = {},
  ): SessionRecord => {
    const format = overrides.format ?? 'socratic';
    const quality = overrides.reasoningQuality ?? 3;
    const causal = overrides.causal ?? format === 'socratic';
    const misconceptions = overrides.misconceptions ?? [];
    const ts = new Date(Date.parse('2026-12-10T12:00:00Z') + idx * 3_600_000).toISOString();

    return {
      id: `sess_${idx}`,
      profileId: 'p1',
      graphId: 'g1',
      targetNodeId: 'n1',
      mode: 'SCAFFOLD',
      format,
      providerId: 'mock',
      messages: [],
      diff: {
        targetNodeId: 'n1',
        reasoningQuality: quality,
        demonstratedCausalReasoning: causal && quality >= 3,
        usedMultipleChoiceOnly: format === 'mcq',
        evidenceSummary: 'Summary',
        misconceptionsDetected: misconceptions,
        resolvedMisconceptions: [],
        proposedAdjacentNodes: [],
      },
      ...(overrides.accuracy !== undefined
        ? {
            practiceSummary: {
              format: format === 'mcq' ? 'mcq' : 'drill',
              totalItems: 5,
              correctCount: Math.round(overrides.accuracy * 5),
              bestStreak: overrides.accuracy >= 0.8 ? 4 : 1,
              fluencyPassed: overrides.accuracy >= 0.8,
              accuracy: overrides.accuracy,
              detectedMisconceptions: misconceptions,
              itemResults: [],
            },
          }
        : {}),
      completedAt: ts,
    };
  };

  it('resolves defaults from audience level and respects explicit rigor and adaptive lock', () => {
    expect(
      resolveSpaceRigor({ defaultAudienceLevel: 'child_elementary' }),
    ).toBe('foundations');
    expect(
      resolveSpaceRigor({ defaultAudienceLevel: 'adult_expert', rigorLevel: 'developing' }),
    ).toBe('developing');
    expect(isAdaptiveRigorEnabled({})).toBe(true);
    expect(isAdaptiveRigorEnabled({ adaptiveRigor: false })).toBe(false);
    expect(getRigorTierIndex('specialist')).toBe(5);
    expect(stepRigorLevel('foundations', -1)).toBe('foundations');
    expect(stepRigorLevel('specialist', 1)).toBe('specialist');

    const locked = evaluateAdaptiveRigorShift({
      currentRigor: 'proficient',
      adaptiveRigor: false,
      recentSpaceSessions: [
        makeSession(1, { reasoningQuality: 4 }),
        makeSession(2, { reasoningQuality: 4 }),
      ],
    });
    expect(locked.direction).toBe('unchanged');
  });

  it('graduates after 3 strong mixed sessions or 2 quality-4 Socratic sessions, and gates specialist', () => {
    const mixedThree = evaluateAdaptiveRigorShift({
      currentRigor: 'developing',
      adaptiveRigor: true,
      recentSpaceSessions: [
        makeSession(1, { format: 'mcq', accuracy: 0.9 }),
        makeSession(2, { format: 'drill', accuracy: 0.85 }),
        makeSession(3, { format: 'socratic', reasoningQuality: 3 }),
      ],
    });
    expect(mixedThree.direction).toBe('graduated');
    expect(mixedThree.nextRigor).toBe('proficient');

    const twoDeep = evaluateAdaptiveRigorShift({
      currentRigor: 'proficient',
      adaptiveRigor: true,
      recentSpaceSessions: [
        makeSession(1, { format: 'socratic', reasoningQuality: 4 }),
        makeSession(2, { format: 'socratic', reasoningQuality: 4 }),
      ],
    });
    expect(twoDeep.direction).toBe('graduated');
    expect(twoDeep.nextRigor).toBe('advanced');

    // Entering specialist requires 2 consecutive quality-4 Socratic sessions (MCQ/Drill cannot unlock it)
    const drillOnlySpecialist = evaluateAdaptiveRigorShift({
      currentRigor: 'advanced',
      adaptiveRigor: true,
      recentSpaceSessions: [
        makeSession(1, { format: 'drill', accuracy: 1 }),
        makeSession(2, { format: 'drill', accuracy: 1 }),
        makeSession(3, { format: 'mcq', accuracy: 1 }),
      ],
    });
    expect(drillOnlySpecialist.direction).toBe('unchanged');

    const socraticSpecialist = evaluateAdaptiveRigorShift({
      currentRigor: 'advanced',
      adaptiveRigor: true,
      recentSpaceSessions: [
        makeSession(1, { format: 'socratic', reasoningQuality: 4 }),
        makeSession(2, { format: 'socratic', reasoningQuality: 4 }),
      ],
    });
    expect(socraticSpecialist.direction).toBe('graduated');
    expect(socraticSpecialist.nextRigor).toBe('specialist');
  });

  it('regresses after 2 consecutive low sessions, stops at foundations, and respects rigorUpdatedAt', () => {
    const regressed = evaluateAdaptiveRigorShift({
      currentRigor: 'proficient',
      adaptiveRigor: true,
      recentSpaceSessions: [
        makeSession(1, { format: 'socratic', reasoningQuality: 1 }),
        makeSession(2, { format: 'drill', accuracy: 0.4 }),
      ],
    });
    expect(regressed.direction).toBe('regressed');
    expect(regressed.nextRigor).toBe('developing');

    const floor = evaluateAdaptiveRigorShift({
      currentRigor: 'foundations',
      adaptiveRigor: true,
      recentSpaceSessions: [
        makeSession(1, { format: 'socratic', reasoningQuality: 1 }),
        makeSession(2, { format: 'socratic', reasoningQuality: 1 }),
      ],
    });
    expect(floor.direction).toBe('unchanged');

    const cooldown = evaluateAdaptiveRigorShift({
      currentRigor: 'proficient',
      adaptiveRigor: true,
      rigorUpdatedAt: '2026-12-10T14:30:00Z',
      recentSpaceSessions: [
        makeSession(1, { reasoningQuality: 4 }),
        makeSession(2, { reasoningQuality: 4 }),
      ],
    });
    expect(cooldown.direction).toBe('unchanged');
  });
});

describe('prerequisite DAG cycle-breaking across graph insertion helpers', () => {
  const makeNode = (id: string, status: 'VISITED' | 'UNVISITED' = 'UNVISITED'): KnowledgeNode => ({
    id,
    label: id.toUpperCase(),
    summary: `Summary for ${id}`,
    status,
    proficiency: {
      score: status === 'VISITED' ? 0.85 : 0,
      stabilityDays: status === 'VISITED' ? 14 : 0,
      lastReviewed: status === 'VISITED' ? '2026-12-01T12:00:00Z' : null,
      evidenceCount: status === 'VISITED' ? 3 : 0,
      hasCausalExplanation: status === 'VISITED',
    },
    misconceptions: [],
  });

  it('downgrades cycle-closing prerequisite edges in addCandidateNodesToGraph, addBridgePathToGraph, and addPrerequisiteChainToGraph', () => {
    const graph: KnowledgeGraph = {
      schemaVersion: 1,
      id: 'dag_guard',
      title: 'DAG Guard',
      description: '',
      defaultAudienceLevel: 'adult_general',
      nodes: [makeNode('a', 'VISITED'), makeNode('b'), makeNode('c')],
      edges: [
        { source: 'a', target: 'b', relation: 'prerequisite', weight: 0.8 },
        { source: 'b', target: 'c', relation: 'prerequisite', weight: 0.8 },
      ],
    };

    // Adding `c -> a` as prerequisite closes cycle a -> b -> c -> a
    const withCandidate = addCandidateNodesToGraph(graph, 'a', [
      {
        id: 'c',
        label: 'C',
        summary: 'Existing node C',
        relationToTarget: 'prerequisite',
        rationale: 'Tests cycle sanitization.',
      },
    ]);
    expect(sanitizePrerequisiteEdges(withCandidate.edges).downgradedCount).toBe(0);
    expect(findPrerequisiteRoots(withCandidate).map((n) => n.id)).toEqual(['a']);

    // Bridge linking `c -> b -> a` in reverse order should remain acyclic
    const withBridge = addBridgePathToGraph(graph, {
      fromAnchorId: 'c',
      toTargetId: 'a',
      steps: [
        {
          id: 'step_mid',
          label: 'Middle Step',
          summary: 'Bridge node',
          relationToPrevious: 'prerequisite',
          bridgeRationale: 'Connects c toward a',
        },
      ],
    });
    expect(sanitizePrerequisiteEdges(withBridge.graph.edges).downgradedCount).toBe(0);
    expect(findPrerequisiteRoots(withBridge.graph).length).toBeGreaterThanOrEqual(1);

    // Prerequisite chain `c -> a` should also be sanitized to keep a DAG
    const withChain = addPrerequisiteChainToGraph(graph, 'a', [
      {
        id: 'c',
        label: 'C',
        summary: 'Existing node C',
        relationToTarget: 'prerequisite',
        rationale: 'Reverse chain',
      },
    ]);
    expect(sanitizePrerequisiteEdges(withChain.graph.edges).downgradedCount).toBe(0);
    expect(findPrerequisiteRoots(withChain.graph).map((n) => n.id)).toEqual(['a']);
  });
});
