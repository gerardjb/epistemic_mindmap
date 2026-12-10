import { describe, expect, it } from 'vitest';
import rawStarterSeeds from '../data/starter-seeds.json';
import {
  CURRENT_SCHEMA_VERSION,
  CartographerDiffSchema,
  GraphSchema,
  SessionContextSchema,
  StarterCatalogSchema,
  UnsupportedCartridgeVersionError,
  deserializeCartridge,
  migrateGraphCartridge,
  serializeCartridge,
  type KnowledgeGraph,
} from './index';

describe('starter-seeds.json catalog', () => {
  it('validates against StarterCatalogSchema with adult ML/AI and kids Algebra/World History cartridges', () => {
    const catalog = StarterCatalogSchema.parse(rawStarterSeeds);
    expect(catalog.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(catalog.cartridges.length).toBe(2);

    const totalNodes = catalog.cartridges.reduce((sum, c) => sum + c.nodes.length, 0);
    expect(totalNodes).toBeGreaterThanOrEqual(20);

    const mlAtlas = catalog.cartridges.find((c) => c.id === 'ml_ai_atlas');
    const kidsAtlas = catalog.cartridges.find((c) => c.id === 'kids_algebra_world_history');
    expect(mlAtlas).toBeDefined();
    expect(kidsAtlas).toBeDefined();

    // Starter JSON should never ship raw 384-dim embedding arrays
    for (const cartridge of catalog.cartridges) {
      for (const node of cartridge.nodes) {
        expect(node.embedding).toBeUndefined();
      }
    }

    const kidsDomains = new Set(kidsAtlas?.nodes.map((n) => n.domain));
    expect(kidsDomains.has('Algebra')).toBe(true);
    expect(kidsDomains.has('World History')).toBe(true);
  });
});

describe('GraphSchema referential integrity', () => {
  const baseGraph: KnowledgeGraph = {
    schemaVersion: 1,
    id: 'test_graph',
    title: 'Test Graph',
    description: 'Unit test graph',
    defaultAudienceLevel: 'adult_general',
    nodes: [
      {
        id: 'n1',
        label: 'Node 1',
        summary: 'First node',
        status: 'VISITED',
        proficiency: {
          score: 0.85,
          stabilityDays: 14,
          lastReviewed: '2026-12-01T12:00:00Z',
          evidenceCount: 3,
          hasCausalExplanation: true,
        },
        misconceptions: [],
      },
      {
        id: 'n2',
        label: 'Node 2',
        summary: 'Second node',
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
    edges: [{ source: 'n1', target: 'n2', relation: 'prerequisite', weight: 0.8 }],
  };

  it('rejects duplicate node IDs', () => {
    const duplicate = {
      ...baseGraph,
      nodes: [...baseGraph.nodes, { ...baseGraph.nodes[0]! }],
    };
    const result = GraphSchema.safeParse(duplicate);
    expect(result.success).toBe(false);
  });

  it('rejects dangling edges pointing to missing nodes', () => {
    const dangling = {
      ...baseGraph,
      edges: [{ source: 'n1', target: 'missing_node', relation: 'related', weight: 0.5 }],
    };
    const result = GraphSchema.safeParse(dangling);
    expect(result.success).toBe(false);
  });
});

describe('cartridge serialization and embedding stripping', () => {
  const graphWithEmbeddings: KnowledgeGraph = {
    schemaVersion: 1,
    id: 'embed_test',
    title: 'Embedding Strip Test',
    description: 'Verifies 384-dim embeddings are omitted on export by default.',
    defaultAudienceLevel: 'adult_expert',
    nodes: [
      {
        id: 'attention',
        label: 'Self-Attention',
        summary: 'Dynamic query-key-value weighting across sequence positions.',
        domain: 'ML & AI',
        embedding: Array.from({ length: 384 }, (_, idx) => Number(((idx % 10) * 0.01).toFixed(4))),
        status: 'VISITED',
        proficiency: {
          score: 0.82,
          stabilityDays: 14.5,
          lastReviewed: '2026-12-08T10:00:00Z',
          evidenceCount: 4,
          hasCausalExplanation: true,
        },
        misconceptions: [],
      },
    ],
    edges: [],
  };

  it('strips node embeddings on export by default and round-trips cleanly', () => {
    const exportedJson = serializeCartridge(graphWithEmbeddings, {
      exportedAt: '2026-12-10T14:00:00Z',
    });
    expect(exportedJson).not.toContain('"embedding"');

    const imported = deserializeCartridge(exportedJson);
    expect(imported.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(imported.exportedAt).toBe('2026-12-10T14:00:00Z');
    expect(imported.nodes).toHaveLength(1);
    expect(imported.nodes[0]?.embedding).toBeUndefined();
    expect(imported.nodes[0]?.proficiency.score).toBe(0.82);
  });

  it('preserves embeddings when includeEmbeddings is explicitly true', () => {
    const exportedJson = serializeCartridge(graphWithEmbeddings, {
      includeEmbeddings: true,
      exportedAt: '2026-12-10T14:00:00Z',
    });
    const imported = deserializeCartridge(exportedJson);
    expect(imported.nodes[0]?.embedding).toHaveLength(384);
  });
});

describe('schema migrations', () => {
  it('migrates legacy unversioned v0 snake_case blueprint JSON to schemaVersion 1', () => {
    const legacyPayload = {
      id: 'legacy_ml',
      title: 'Legacy Blueprint Export',
      nodes: [
        {
          id: 'bayesian_inference',
          label: 'Bayesian Inference',
          summary: 'Updating probability distributions for hypotheses as new evidence arrives.',
          status: 'VISITED',
          proficiency: {
            score: 0.82,
            stability_days: 14.5,
            last_reviewed: '2026-11-18T14:00:00Z',
            evidence_count: 4,
          },
        },
      ],
    };

    const migrated = migrateGraphCartridge(legacyPayload);
    expect(migrated.schemaVersion).toBe(1);
    expect(migrated.edges).toEqual([]);
    expect(migrated.nodes[0]?.proficiency).toEqual({
      score: 0.82,
      stabilityDays: 14.5,
      lastReviewed: '2026-11-18T14:00:00Z',
      evidenceCount: 4,
      hasCausalExplanation: true,
    });
  });

  it('throws UnsupportedCartridgeVersionError for newer schemaVersion cartridges', () => {
    expect(() =>
      migrateGraphCartridge({
        schemaVersion: 99,
        id: 'future_cartridge',
        title: 'Future',
        nodes: [],
        edges: [],
      }),
    ).toThrow(UnsupportedCartridgeVersionError);
  });
});

describe('SessionContextSchema and CartographerDiffSchema', () => {
  it('validates a SCAFFOLD session context', () => {
    const parsed = SessionContextSchema.parse({
      targetNode: {
        id: 'self_attention_transformers',
        label: 'Self-Attention & Transformers',
        summary: 'Routing information across tokens via scaled dot-product attention.',
        currentProficiency: 0,
        semanticDistanceFromFrontier: 0.28,
      },
      anchorNodes: [
        {
          id: 'linear_algebra_vectors',
          label: 'Linear Algebra & Vector Spaces',
          summary: 'Vectors, matrices, and dot products.',
          proficiency: 0.9,
        },
      ],
      sessionMode: 'SCAFFOLD',
      pedagogicalConstraints: {
        audienceLevel: 'adult_expert',
        socraticStrict: true,
        maxTurnsBeforeDiagnostic: 4,
      },
    });
    expect(parsed.sessionMode).toBe('SCAFFOLD');
  });

  it('enforces discrete reasoningQuality 1..4 on CartographerDiffSchema', () => {
    const valid = CartographerDiffSchema.parse({
      targetNodeId: 'bayesian_inference',
      reasoningQuality: 3,
      demonstratedCausalReasoning: true,
      usedMultipleChoiceOnly: false,
      evidenceSummary: 'Explained why a strong prior dampens noisy likelihood updates.',
      misconceptionsDetected: [],
      resolvedMisconceptions: ['confused likelihood with posterior'],
      proposedAdjacentNodes: [
        {
          id: 'markov_chain_monte_carlo',
          label: 'Markov Chain Monte Carlo',
          summary: 'Sampling intractable posteriors via Markov chains.',
          relationToTarget: 'extends',
          rationale: 'Natural computational next step after exact conjugate Bayes.',
        },
      ],
    });
    expect(valid.reasoningQuality).toBe(3);

    expect(
      CartographerDiffSchema.safeParse({
        ...valid,
        reasoningQuality: 5,
      }).success,
    ).toBe(false);
  });
});
