import { describe, expect, it } from 'vitest';
import rawStarterSeeds from '../data/starter-seeds.json';
import {
  CURRENT_SCHEMA_VERSION,
  CartographerDiffSchema,
  ChallengeFormatSchema,
  DrillBatchSchema,
  GraphSchema,
  McqBatchSchema,
  SessionContextSchema,
  SessionRecordSchema,
  StarterCatalogSchema,
  UnsupportedCartridgeVersionError,
  defaultRigorForAudience,
  deserializeCartridge,
  deserializeProfileBackup,
  findPrerequisiteRoots,
  migrateGraphCartridge,
  parseVisualBlockLenient,
  sanitizePrerequisiteEdges,
  serializeCartridge,
  serializeProfileBackup,
  type KnowledgeEdge,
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

describe('optional practiceFluency and per-space rigor metadata', () => {
  it('maps all AudienceLevel values to default RigorLevel tiers deterministically', () => {
    expect(defaultRigorForAudience('child_elementary')).toBe('foundations');
    expect(defaultRigorForAudience('youth_middle_high')).toBe('developing');
    expect(defaultRigorForAudience('adult_general')).toBe('proficient');
    expect(defaultRigorForAudience('adult_expert')).toBe('advanced');
  });

  it('keeps legacy graphs valid and round-trips practiceFluency and rigor metadata cleanly', () => {
    const legacyGraph = GraphSchema.parse({
      schemaVersion: 1,
      id: 'legacy_ok',
      title: 'Legacy Graph',
      nodes: [
        {
          id: 'n1',
          label: 'Concept 1',
          summary: 'Summary',
          status: 'VISITED',
          proficiency: {
            score: 0.5,
            stabilityDays: 4,
            lastReviewed: '2026-12-01T12:00:00Z',
            evidenceCount: 1,
            hasCausalExplanation: false,
          },
          misconceptions: [],
        },
      ],
      edges: [],
    });
    expect(legacyGraph.rigorLevel).toBeUndefined();
    expect(legacyGraph.adaptiveRigor).toBeUndefined();
    expect(legacyGraph.rigorUpdatedAt).toBeUndefined();
    expect(legacyGraph.nodes[0]?.proficiency.practiceFluency).toBeUndefined();

    const enrichedGraph: KnowledgeGraph = {
      ...legacyGraph,
      rigorLevel: 'advanced',
      adaptiveRigor: true,
      rigorUpdatedAt: '2026-12-10T10:00:00Z',
      nodes: [
        {
          ...legacyGraph.nodes[0]!,
          embedding: [0.1, 0.2, 0.3],
          proficiency: {
            ...legacyGraph.nodes[0]!.proficiency,
            practiceFluency: {
              mcqPassed: true,
              drillPassed: false,
              bestStreak: 3,
              lastPracticedAt: '2026-12-10T09:30:00Z',
            },
          },
        },
      ],
    };

    const exported = serializeCartridge(enrichedGraph, { exportedAt: '2026-12-10T12:00:00Z' });
    expect(exported).not.toContain('"embedding"');

    const roundTripped = deserializeCartridge(exported);
    expect(roundTripped.rigorLevel).toBe('advanced');
    expect(roundTripped.adaptiveRigor).toBe(true);
    expect(roundTripped.rigorUpdatedAt).toBe('2026-12-10T10:00:00Z');
    expect(roundTripped.nodes[0]?.embedding).toBeUndefined();
    expect(roundTripped.nodes[0]?.proficiency.practiceFluency).toEqual({
      mcqPassed: true,
      drillPassed: false,
      bestStreak: 3,
      lastPracticedAt: '2026-12-10T09:30:00Z',
    });
  });

  it('round-trips rigor metadata, practiceFluency, and practice SessionRecords through profile backup while stripping embeddings', () => {
    const graph: KnowledgeGraph = {
      schemaVersion: 1,
      id: 'backup_rigor_space',
      title: 'Backup Rigor Space',
      description: 'Round-trip test',
      defaultAudienceLevel: 'adult_general',
      rigorLevel: 'advanced',
      adaptiveRigor: false,
      rigorUpdatedAt: '2026-12-10T11:00:00Z',
      nodes: [
        {
          id: 'n1',
          label: 'Concept 1',
          summary: 'Summary',
          embedding: [0.5, 0.5, 0.7071],
          status: 'VISITED',
          proficiency: {
            score: 0.78,
            stabilityDays: 7,
            lastReviewed: '2026-12-10T10:30:00Z',
            evidenceCount: 2,
            hasCausalExplanation: false,
            practiceFluency: {
              mcqPassed: true,
              drillPassed: true,
              bestStreak: 5,
              lastPracticedAt: '2026-12-10T10:30:00Z',
            },
          },
          misconceptions: ['confused X with Y'],
        },
      ],
      edges: [],
    };

    const json = serializeProfileBackup({
      profile: {
        profileId: 'prof_test',
        name: 'Learner',
        audienceLevel: 'adult_general',
        socraticStrict: true,
        crossSpaceAnchorsEnabled: true,
        fogOfWarEnabled: false,
        activeGraphId: 'backup_rigor_space',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-10T11:00:00Z',
      },
      graphs: [graph],
      spaceLinks: [],
      sessions: [
        {
          id: 'sess_mcq',
          profileId: 'prof_test',
          graphId: 'backup_rigor_space',
          targetNodeId: 'n1',
          mode: 'SCAFFOLD',
          format: 'mcq',
          providerId: 'mock',
          messages: [],
          diff: {
            targetNodeId: 'n1',
            reasoningQuality: 2,
            demonstratedCausalReasoning: false,
            usedMultipleChoiceOnly: true,
            evidenceSummary: 'MCQ fluency passed',
            misconceptionsDetected: ['confused X with Y'],
            resolvedMisconceptions: [],
            proposedAdjacentNodes: [],
          },
          practiceSummary: {
            format: 'mcq',
            totalItems: 5,
            correctCount: 4,
            bestStreak: 4,
            fluencyPassed: true,
            accuracy: 0.8,
            detectedMisconceptions: ['confused X with Y'],
            itemResults: [],
          },
          completedAt: '2026-12-10T10:00:00Z',
        },
        {
          id: 'sess_drill',
          profileId: 'prof_test',
          graphId: 'backup_rigor_space',
          targetNodeId: 'n1',
          mode: 'SCAFFOLD',
          format: 'drill',
          providerId: 'mock',
          messages: [],
          diff: {
            targetNodeId: 'n1',
            reasoningQuality: 3,
            demonstratedCausalReasoning: false,
            usedMultipleChoiceOnly: false,
            evidenceSummary: 'Drill fluency passed',
            misconceptionsDetected: [],
            resolvedMisconceptions: [],
            proposedAdjacentNodes: [],
          },
          practiceSummary: {
            format: 'drill',
            totalItems: 5,
            correctCount: 5,
            bestStreak: 5,
            fluencyPassed: true,
            accuracy: 1,
            detectedMisconceptions: [],
            itemResults: [],
          },
          completedAt: '2026-12-10T10:30:00Z',
        },
      ],
      primers: [],
      exportedAt: '2026-12-10T12:00:00Z',
    });

    expect(json).not.toContain('"embedding"');
    const restored = deserializeProfileBackup(json);
    const restoredGraph = restored.graphs[0]!;
    expect(restoredGraph.rigorLevel).toBe('advanced');
    expect(restoredGraph.adaptiveRigor).toBe(false);
    expect(restoredGraph.rigorUpdatedAt).toBe('2026-12-10T11:00:00Z');
    expect(restoredGraph.nodes[0]?.embedding).toBeUndefined();
    expect(restoredGraph.nodes[0]?.proficiency.practiceFluency).toEqual({
      mcqPassed: true,
      drillPassed: true,
      bestStreak: 5,
      lastPracticedAt: '2026-12-10T10:30:00Z',
    });
    expect(restored.sessions).toHaveLength(2);
    expect(restored.sessions[0]?.format).toBe('mcq');
    expect(restored.sessions[0]?.practiceSummary?.accuracy).toBe(0.8);
    expect(restored.sessions[1]?.format).toBe('drill');
    expect(restored.sessions[1]?.practiceSummary?.bestStreak).toBe(5);
  });
});

describe('ChallengeFormatSchema and SessionRecordSchema backward compatibility', () => {
  const baseRecord = {
    id: 'sess_1',
    profileId: 'prof_1',
    graphId: 'graph_1',
    targetNodeId: 'n1',
    mode: 'SCAFFOLD' as const,
    providerId: 'mock' as const,
    messages: [],
    diff: {
      targetNodeId: 'n1',
      reasoningQuality: 2 as const,
      demonstratedCausalReasoning: false,
      usedMultipleChoiceOnly: false,
      evidenceSummary: 'Summary',
      misconceptionsDetected: [],
      resolvedMisconceptions: [],
      proposedAdjacentNodes: [],
    },
    completedAt: '2026-12-10T12:00:00Z',
  };

  it('validates legacy SessionRecord without format or practiceSummary', () => {
    const parsed = SessionRecordSchema.parse(baseRecord);
    expect(parsed.format).toBeUndefined();
    expect(parsed.practiceSummary).toBeUndefined();
  });

  it('validates SessionRecord with mcq and drill formats and practiceSummary', () => {
    expect(ChallengeFormatSchema.parse('socratic')).toBe('socratic');
    expect(ChallengeFormatSchema.parse('mcq')).toBe('mcq');
    expect(ChallengeFormatSchema.parse('drill')).toBe('drill');

    const mcqRecord = SessionRecordSchema.parse({
      ...baseRecord,
      format: 'mcq',
      practiceSummary: {
        format: 'mcq',
        totalItems: 4,
        correctCount: 3,
        bestStreak: 3,
        fluencyPassed: true,
        accuracy: 0.75,
        detectedMisconceptions: ['confused variance with bias'],
        itemResults: [
          {
            itemId: 'q1',
            correct: false,
            learnerAnswer: '0',
            impliedMisconception: 'confused variance with bias',
          },
        ],
      },
    });
    expect(mcqRecord.format).toBe('mcq');
    expect(mcqRecord.practiceSummary?.fluencyPassed).toBe(true);

    const drillRecord = SessionRecordSchema.parse({
      ...baseRecord,
      format: 'drill',
      practiceSummary: {
        format: 'drill',
        totalItems: 4,
        correctCount: 4,
        bestStreak: 4,
        fluencyPassed: true,
        accuracy: 1,
        detectedMisconceptions: [],
        itemResults: [],
      },
    });
    expect(drillRecord.format).toBe('drill');
    expect(drillRecord.practiceSummary?.accuracy).toBe(1);
  });
});

describe('McqBatchSchema and DrillBatchSchema', () => {
  const makeMcqItem = (idx: number, correctIndex = 0) => ({
    id: `mcq_${idx}`,
    prompt: `Question ${idx}?`,
    options: [
      { text: 'Correct choice' },
      { text: 'Distractor A', impliedMisconception: 'misconception A' },
      { text: 'Distractor B', impliedMisconception: 'misconception B' },
    ],
    correctIndex,
    hint: 'Think about the cause.',
    explanation: 'Because the mechanism requires it.',
    difficulty: (idx % 3 === 0 ? 3 : idx % 2 === 0 ? 2 : 1) as 1 | 2 | 3,
  });

  const makeDrillItem = (idx: number) => ({
    id: `drill_${idx}`,
    prompt: `Compute 1/${idx + 1} as decimal`,
    expectedAnswer: String(1 / (idx + 1)),
    acceptedVariants: [`1/${idx + 1}`],
    gradingMode: 'math_expression' as const,
    tolerance: 0.001,
    hint: 'Divide numerator by denominator.',
    explanation: 'Fraction equals numerator divided by denominator.',
    commonErrors: [
      {
        pattern: String(idx + 1),
        matchType: 'numeric' as const,
        impliedMisconception: 'inverted fraction',
      },
    ],
    difficulty: 2 as const,
  });

  it('validates a 4-item MCQ batch and rejects out-of-range correctIndex or undersized batches', () => {
    const valid = McqBatchSchema.parse({
      targetNodeId: 'n1',
      items: [1, 2, 3, 4].map((i) => makeMcqItem(i)),
    });
    expect(valid.items).toHaveLength(4);
    expect(valid.items[0]?.options[1]?.impliedMisconception).toBe('misconception A');

    expect(
      McqBatchSchema.safeParse({
        targetNodeId: 'n1',
        items: [1, 2, 3].map((i) => makeMcqItem(i)),
      }).success,
    ).toBe(false);

    expect(
      McqBatchSchema.safeParse({
        targetNodeId: 'n1',
        items: [makeMcqItem(1, 3), makeMcqItem(2), makeMcqItem(3), makeMcqItem(4)],
      }).success,
    ).toBe(false);
  });

  it('validates a 4-item Drill batch with math_expression mode, variants, and commonErrors', () => {
    const valid = DrillBatchSchema.parse({
      targetNodeId: 'fractions',
      items: [1, 2, 3, 4].map((i) => makeDrillItem(i)),
    });
    expect(valid.items).toHaveLength(4);
    expect(valid.items[0]?.gradingMode).toBe('math_expression');
    expect(valid.items[0]?.commonErrors[0]?.impliedMisconception).toBe('inverted fraction');
  });
});

describe('sanitizePrerequisiteEdges and findPrerequisiteRoots', () => {
  const makeNode = (id: string) => ({
    id,
    label: id.toUpperCase(),
    summary: `Summary for ${id}`,
    status: 'UNVISITED' as const,
    proficiency: {
      score: 0,
      stabilityDays: 0,
      lastReviewed: null,
      evidenceCount: 0,
      hasCausalExplanation: false,
    },
    misconceptions: [],
  });

  it('keeps acyclic prerequisite DAGs untouched and finds zero-in-degree entry roots', () => {
    const edges: KnowledgeEdge[] = [
      { source: 'a', target: 'c', relation: 'prerequisite', weight: 0.8 },
      { source: 'b', target: 'c', relation: 'prerequisite', weight: 0.8 },
      { source: 'c', target: 'd', relation: 'prerequisite', weight: 0.8 },
    ];
    const result = sanitizePrerequisiteEdges(edges);
    expect(result.downgradedCount).toBe(0);
    expect(result.edges).toEqual(edges);

    const graph: KnowledgeGraph = {
      schemaVersion: 1,
      id: 'dag',
      title: 'DAG',
      description: '',
      defaultAudienceLevel: 'adult_general',
      nodes: ['a', 'b', 'c', 'd'].map(makeNode),
      edges: result.edges,
    };
    expect(findPrerequisiteRoots(graph).map((n) => n.id)).toEqual(['a', 'b']);
  });

  it('downgrades the closing edge of a 2-cycle to related without deleting it', () => {
    const edges: KnowledgeEdge[] = [
      { source: 'a', target: 'b', relation: 'prerequisite', weight: 0.8 },
      { source: 'b', target: 'a', relation: 'prerequisite', weight: 0.7 },
    ];
    const result = sanitizePrerequisiteEdges(edges);
    expect(result.downgradedCount).toBe(1);
    expect(result.edges).toHaveLength(2);
    expect(result.edges[0]?.relation).toBe('prerequisite');
    expect(result.edges[1]?.relation).toBe('related');
  });

  it('downgrades the closing edge of a 3-cycle and guarantees non-empty entry roots', () => {
    const edges: KnowledgeEdge[] = [
      { source: 'a', target: 'b', relation: 'prerequisite', weight: 0.8 },
      { source: 'b', target: 'c', relation: 'prerequisite', weight: 0.8 },
      { source: 'c', target: 'a', relation: 'prerequisite', weight: 0.8 },
    ];
    const result = sanitizePrerequisiteEdges(edges);
    expect(result.downgradedCount).toBe(1);
    expect(result.edges).toHaveLength(3);
    expect(result.edges[2]?.relation).toBe('related');

    const graph: KnowledgeGraph = {
      schemaVersion: 1,
      id: 'cycle3',
      title: 'Cycle 3',
      description: '',
      defaultAudienceLevel: 'adult_general',
      nodes: ['a', 'b', 'c'].map(makeNode),
      edges: result.edges,
    };
    expect(findPrerequisiteRoots(graph).map((n) => n.id)).toEqual(['a']);
  });

  it('leaves non-prerequisite cycles untouched', () => {
    const edges: KnowledgeEdge[] = [
      { source: 'a', target: 'b', relation: 'related', weight: 0.6 },
      { source: 'b', target: 'c', relation: 'analogous', weight: 0.6 },
      { source: 'c', target: 'a', relation: 'extends', weight: 0.6 },
    ];
    const result = sanitizePrerequisiteEdges(edges);
    expect(result.downgradedCount).toBe(0);
    expect(result.edges).toEqual(edges);
  });
});
