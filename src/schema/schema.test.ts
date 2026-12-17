import { describe, expect, it } from 'vitest';
import rawStarterSeeds from '../data/starter-seeds.json';
import rawTunisiaCartridge from '../data/tunisia-alpha1.cartridge.json';
import {
  CURRENT_SCHEMA_VERSION,
  CartographerDiffSchema,
  GraphSchema,
  SessionContextSchema,
  StarterCatalogSchema,
  UnsupportedCartridgeVersionError,
  deserializeCartridge,
  migrateGraphCartridge,
  parseVisualBlockLenient,
  serializeCartridge,
  type KnowledgeGraph,
} from './index';

describe('starter-seeds.json catalog', () => {
  it('validates against StarterCatalogSchema with adult ML/AI, kids Algebra/World History, and naive Tunisia cartridges', () => {
    const catalog = StarterCatalogSchema.parse(rawStarterSeeds);
    expect(catalog.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(catalog.cartridges.length).toBe(3);

    const totalNodes = catalog.cartridges.reduce((sum, c) => sum + c.nodes.length, 0);
    expect(totalNodes).toBeGreaterThanOrEqual(36);

    const mlAtlas = catalog.cartridges.find((c) => c.id === 'ml_ai_atlas');
    const kidsAtlas = catalog.cartridges.find((c) => c.id === 'kids_algebra_world_history');
    const tunisiaAtlas = catalog.cartridges.find((c) => c.id === 'tunisia_history_culture');
    expect(mlAtlas).toBeDefined();
    expect(kidsAtlas).toBeDefined();
    expect(tunisiaAtlas).toBeDefined();

    // Starter JSON should never ship raw 384-dim embedding arrays
    for (const cartridge of catalog.cartridges) {
      for (const node of cartridge.nodes) {
        expect(node.embedding).toBeUndefined();
      }
    }

    const kidsDomains = new Set(kidsAtlas?.nodes.map((n) => n.domain));
    expect(kidsDomains.has('Algebra')).toBe(true);
    expect(kidsDomains.has('World History')).toBe(true);

    // Alpha 1 Tunisia cartridge must be strictly initialized as a naive (all-UNVISITED) learning space
    expect(tunisiaAtlas!.nodes.length).toBe(16);
    expect(tunisiaAtlas!.edges.length).toBeGreaterThanOrEqual(20);
    for (const node of tunisiaAtlas!.nodes) {
      expect(node.status).toBe('UNVISITED');
      expect(node.proficiency.score).toBe(0);
      expect(node.proficiency.stabilityDays).toBe(0);
      expect(node.proficiency.lastReviewed).toBeNull();
      expect(node.proficiency.evidenceCount).toBe(0);
      expect(node.proficiency.hasCausalExplanation).toBe(false);
    }

    const tunisiaDomains = new Set(tunisiaAtlas!.nodes.map((n) => n.domain));
    expect(tunisiaDomains.has('History')).toBe(true);
    expect(tunisiaDomains.has('Food & Cuisine')).toBe(true);
    expect(tunisiaDomains.has('Geography')).toBe(true);

    // Standalone portable Tunisia cartridge validates cleanly and matches the starter entry
    const standaloneTunisia = GraphSchema.parse(rawTunisiaCartridge);
    expect(standaloneTunisia.id).toBe('tunisia_history_culture');
    expect(standaloneTunisia.nodes.length).toBe(tunisiaAtlas!.nodes.length);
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

  it('rejects self-loop edges where source === target', () => {
    const selfLoop = {
      ...baseGraph,
      edges: [{ source: 'n1', target: 'n1', relation: 'related', weight: 0.5 }],
    };
    const result = GraphSchema.safeParse(selfLoop);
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

describe('parseVisualBlockLenient (real-world LLM visual JSON resilience)', () => {
  it('normalizes messy LLM map JSON (global region, blue color, lng alias, trailing comma)', () => {
    const raw = `{
      // Nemotron-style map output
      "type": "map",
      "title": "Transformer Research Centers",
      "region": "Global",
      "markers": [
        { "name": "Mountain View", "lng": -122.08, "lat": "37.39", "description": "Attention paper", "emphasis": "major" },
        { "label": "Toronto", "longitude": -79.38, "latitude": 43.65, "note": "Deep learning hub" },
      ],
      "routes": [
        { "label": "Collaboration", "coordinates": [[-122.08, 37.39], [-79.38, 43.65]], "color": "blue", "dashed": true },
      ],
    }`;

    const parsed = parseVisualBlockLenient(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.type).toBe('map');
    if (parsed?.type === 'map') {
      expect(parsed.region).toBe('world');
      expect(parsed.markers).toHaveLength(2);
      expect(parsed.markers[0]?.label).toBe('Mountain View');
      expect(parsed.markers[0]?.lon).toBe(-122.08);
      expect(parsed.markers[0]?.lat).toBe(37.39);
      expect(parsed.routes[0]?.color).toBe('sky');
    }
  });

  it('normalizes plot nullish domains, color synonyms, and diagram source/target aliases', () => {
    const plot = parseVisualBlockLenient(
      JSON.stringify({
        type: 'plot',
        title: 'Curve',
        caption: null,
        xDomain: [-4, 4],
        yDomain: null,
        sliders: [{ name: 'a', label: 'Gain', min: 1, max: 5, default: 2 }],
        series: [{ name: 'Sigmoid', fn: '1 / (1 + exp(-a * x))', color: 'green', style: 'curve' }],
      }),
    );
    expect(plot?.type).toBe('plot');
    if (plot?.type === 'plot') {
      expect(plot.series[0]?.color).toBe('emerald');
      expect(plot.sliders[0]?.defaultValue).toBe(2);
    }

    const diagram = parseVisualBlockLenient(
      JSON.stringify({
        type: 'diagram',
        title: 'Flow',
        layout: 'top-down',
        nodes: [
          { id: 'a', title: 'Input' },
          { id: 'b', title: 'Output' },
        ],
        edges: [{ source: 'a', target: 'b', label: 'maps to' }],
      }),
    );
    expect(diagram?.type).toBe('diagram');
    if (diagram?.type === 'diagram') {
      expect(diagram.layout).toBe('vertical');
      expect(diagram.edges[0]?.from).toBe('a');
      expect(diagram.edges[0]?.to).toBe('b');
    }
  });

  it('caps oversized plot point arrays and map route coordinates against rendering DoS', () => {
    const hugePlot = parseVisualBlockLenient(
      JSON.stringify({
        type: 'plot',
        title: 'Dense Scatter',
        xDomain: [0, 1000],
        series: [
          {
            label: 'Points',
            style: 'scatter',
            points: Array.from({ length: 1200 }, (_, i) => [i, i % 10]),
          },
        ],
      }),
    );
    expect(hugePlot?.type).toBe('plot');
    if (hugePlot?.type === 'plot') {
      expect(hugePlot.series[0]?.points).toHaveLength(500);
    }

    const hugeMap = parseVisualBlockLenient(
      JSON.stringify({
        type: 'map',
        title: 'Long Route',
        region: 'world',
        markers: [{ label: 'Origin', lon: 0, lat: 0 }],
        routes: [
          {
            label: 'Huge Path',
            coordinates: Array.from({ length: 450 }, (_, i) => [(i % 180) - 90, 10]),
          },
        ],
      }),
    );
    expect(hugeMap?.type).toBe('map');
    if (hugeMap?.type === 'map') {
      expect(hugeMap.routes[0]?.coordinates).toHaveLength(200);
    }
  });

  it('rejects cartridge JSON exceeding the 5 MB safety limit', () => {
    const oversized = `{"schemaVersion":1,"padding":"${'a'.repeat(5 * 1024 * 1024 + 64)}"}`;
    expect(() => deserializeCartridge(oversized)).toThrow(/safety limit/i);
  });
});
