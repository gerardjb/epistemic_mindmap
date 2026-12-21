import { beforeEach, describe, expect, it } from 'vitest';
import rawStarterSeeds from '../data/starter-seeds.json';
import {
  CURRENT_SCHEMA_VERSION,
  StarterCatalogSchema,
  type KnowledgeGraph,
} from '../schema';
import {
  appendLlmTelemetryEvent,
  clearAllByokApiKeys,
  clearByokApiKey,
  clearLlmTelemetryEvents,
  createAtlasStore,
  DEFAULT_DATABASE_NAME,
  exportCartridgeJson,
  exportProfileBackupJson,
  getActiveProfileStorageKey,
  getByokApiKey,
  getLlmTelemetryEvents,
  getProviderSettings,
  importCartridgeJson,
  listConfiguredByokProviders,
  parseProfileBackupJson,
  saveProviderSettings,
  setByokApiKey,
  summarizeTelemetryByModel,
  summarizeTelemetryByRoutingMode,
} from './index';

const STARTER_CARTRIDGES = StarterCatalogSchema.parse(rawStarterSeeds).cartridges;

describe('BYOK localStorage key store & provider settings', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('stores, reads, lists, and clears BYOK API keys exclusively in localStorage', () => {
    expect(getByokApiKey('mock')).toBeNull();
    expect(getByokApiKey('google')).toBeNull();
    expect(listConfiguredByokProviders()).toEqual({
      google: false,
      openrouter: false,
      openai: false,
      anthropic: false,
    });

    setByokApiKey('google', '  AIza-secret-test-key  ');
    setByokApiKey('anthropic', 'sk-ant-secret-key');

    expect(getByokApiKey('google')).toBe('AIza-secret-test-key');
    expect(getByokApiKey('anthropic')).toBe('sk-ant-secret-key');
    expect(listConfiguredByokProviders()).toEqual({
      google: true,
      openrouter: false,
      openai: false,
      anthropic: true,
    });

    clearByokApiKey('google');
    expect(getByokApiKey('google')).toBeNull();
    expect(getByokApiKey('anthropic')).toBe('sk-ant-secret-key');

    clearAllByokApiKeys();
    expect(getByokApiKey('anthropic')).toBeNull();
  });

  it('persists non-secret provider settings with Mock default', () => {
    const initial = getProviderSettings();
    expect(initial.activeProvider).toBe('mock');

    const saved = saveProviderSettings({
      ...initial,
      activeProvider: 'openrouter',
      models: {
        ...initial.models,
        openrouter: 'openai/gpt-4o-mini',
      },
    });
    expect(saved.activeProvider).toBe('openrouter');
    expect(getProviderSettings().activeProvider).toBe('openrouter');
    expect(getProviderSettings().models.openrouter).toBe('openai/gpt-4o-mini');
  });
});

describe('Profile-scoped AtlasPersistenceStore', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('seeds default profiles once and isolates graph mutations per profileId', async () => {
    const store = createAtlasStore({ forceMemory: true });
    const seeded = await store.ensureSeededProfiles(STARTER_CARTRIDGES);

    expect(seeded.profiles).toHaveLength(2);
    const adultProfile = seeded.profiles[0]!;
    const kidsProfile = seeded.profiles[1]!;

    // Save a modified graph with the SAME graph ID under both profiles to verify namespace isolation.
    const sharedGraphId = STARTER_CARTRIDGES[0]!.id;
    const adultVersion: KnowledgeGraph = {
      ...structuredClone(STARTER_CARTRIDGES[0]!),
      title: 'Adult Progress Copy',
    };
    const kidsVersion: KnowledgeGraph = {
      ...structuredClone(STARTER_CARTRIDGES[0]!),
      title: 'Kids Isolated Copy',
    };

    await store.saveGraphForProfile(adultProfile.profileId, adultVersion);
    await store.saveGraphForProfile(kidsProfile.profileId, kidsVersion);

    const loadedAdult = await store.getGraphForProfile(adultProfile.profileId, sharedGraphId);
    const loadedKids = await store.getGraphForProfile(kidsProfile.profileId, sharedGraphId);

    expect(loadedAdult?.title).toBe('Adult Progress Copy');
    expect(loadedKids?.title).toBe('Kids Isolated Copy');

    // Re-running ensureSeededProfiles must NOT overwrite existing persisted progress.
    const reseeded = await store.ensureSeededProfiles(STARTER_CARTRIDGES);
    expect(reseeded.profiles).toHaveLength(2);
    const persistedAdult = await store.getGraphForProfile(adultProfile.profileId, sharedGraphId);
    expect(persistedAdult?.title).toBe('Adult Progress Copy');
  });

  it('deletes only the target profile graphs and session records', async () => {
    const store = createAtlasStore({ forceMemory: true });
    const seeded = await store.ensureSeededProfiles(STARTER_CARTRIDGES);
    const [p1, p2] = seeded.profiles;
    expect(p1).toBeDefined();
    expect(p2).toBeDefined();

    await store.saveSessionRecord({
      id: 'sess_1',
      profileId: p1!.profileId,
      graphId: p1!.activeGraphId,
      targetNodeId: 'bayesian_inference',
      mode: 'REVIEW',
      providerId: 'mock',
      messages: [
        { role: 'user', content: 'Because priors weight likelihoods.', timestamp: '2026-12-10T15:00:00Z' },
      ],
      diff: {
        targetNodeId: 'bayesian_inference',
        reasoningQuality: 3,
        demonstratedCausalReasoning: true,
        usedMultipleChoiceOnly: false,
        evidenceSummary: 'Good causal recall.',
        misconceptionsDetected: [],
        resolvedMisconceptions: [],
        proposedAdjacentNodes: [],
      },
      completedAt: '2026-12-10T15:01:00Z',
    });

    await store.savePrimerForNode(p1!.profileId, p1!.activeGraphId, {
      nodeId: 'bayesian_inference',
      audienceLevel: 'adult_expert',
      title: 'Bayesian Inference Primer',
      markdownBody: '## Bridge From What You Know\nPosterior combines prior and likelihood.',
      followUps: [],
      generatedByProvider: 'mock',
      generatedAt: '2026-12-10T15:02:00Z',
    });

    expect(
      await store.getPrimerForNode(p1!.profileId, p1!.activeGraphId, 'bayesian_inference'),
    ).toBeDefined();

    await store.deleteProfile(p1!.profileId);

    expect(await store.getProfile(p1!.profileId)).toBeUndefined();
    expect(await store.listGraphsForProfile(p1!.profileId)).toHaveLength(0);
    expect(
      await store.listSessionsForNode(p1!.profileId, p1!.activeGraphId, 'bayesian_inference'),
    ).toHaveLength(0);
    expect(
      await store.getPrimerForNode(p1!.profileId, p1!.activeGraphId, 'bayesian_inference'),
    ).toBeUndefined();
    expect(await store.getProfile(p2!.profileId)).toBeDefined();
    expect((await store.listGraphsForProfile(p2!.profileId)).length).toBeGreaterThan(0);
  });

  it('cleans up orphaned primers and sessions on node and graph artifact deletion', async () => {
    const store = createAtlasStore({ forceMemory: true });
    const seeded = await store.ensureSeededProfiles(STARTER_CARTRIDGES);
    const profile = seeded.profiles[0]!;
    const graphId = profile.activeGraphId;

    await store.saveSessionRecord({
      id: 'sess_node_cleanup',
      profileId: profile.profileId,
      graphId,
      targetNodeId: 'bayesian_inference',
      mode: 'REVIEW',
      providerId: 'mock',
      messages: [],
      diff: {
        targetNodeId: 'bayesian_inference',
        reasoningQuality: 3,
        demonstratedCausalReasoning: true,
        usedMultipleChoiceOnly: false,
        evidenceSummary: 'Good causal answer.',
        misconceptionsDetected: [],
        resolvedMisconceptions: [],
        proposedAdjacentNodes: [],
      },
      completedAt: '2026-12-10T15:01:00Z',
    });

    await store.savePrimerForNode(profile.profileId, graphId, {
      nodeId: 'bayesian_inference',
      audienceLevel: 'adult_expert',
      title: 'Bayesian Primer',
      markdownBody: 'Prior times likelihood.',
      followUps: [],
      generatedByProvider: 'mock',
      generatedAt: '2026-12-10T15:02:00Z',
    });

    await store.deleteNodeArtifacts(profile.profileId, graphId, 'bayesian_inference');

    expect(
      await store.listSessionsForNode(profile.profileId, graphId, 'bayesian_inference'),
    ).toHaveLength(0);
    expect(
      await store.getPrimerForNode(profile.profileId, graphId, 'bayesian_inference'),
    ).toBeUndefined();
  });

  it('supports defaultCartridgeId initial selection and namespaces active-profile key per custom DB', async () => {
    expect(getActiveProfileStorageKey(DEFAULT_DATABASE_NAME)).toBe(
      'epistemic-atlas:active-profile:v1',
    );
    expect(getActiveProfileStorageKey('epistemic-atlas-alpha1')).toBe(
      'epistemic-atlas:active-profile:v1:epistemic-atlas-alpha1',
    );

    const store = createAtlasStore({ forceMemory: true });
    const seeded = await store.ensureSeededProfiles(STARTER_CARTRIDGES, {
      defaultCartridgeId: 'kids_algebra_world_history',
    });

    expect(seeded.activeProfile.activeGraphId).toBe('kids_algebra_world_history');
  });

  it('persists profile-scoped SpaceLinks, rejects self-links, and cascades cleanup on graph or profile deletion', async () => {
    const store = createAtlasStore({ forceMemory: true });
    const seeded = await store.ensureSeededProfiles(STARTER_CARTRIDGES);
    const profile = seeded.profiles[0]!;
    const secondGraph = {
      ...structuredClone(STARTER_CARTRIDGES[1]!),
      id: 'foundations_space',
    };
    await store.saveGraphForProfile(profile.profileId, secondGraph);

    await expect(
      store.saveSpaceLink({
        id: 'bad_self_link',
        profileId: profile.profileId,
        sourceGraphId: secondGraph.id,
        targetGraphId: secondGraph.id,
        relation: 'remediates',
        createdAt: '2026-12-18T12:00:00Z',
      }),
    ).rejects.toThrow();

    await store.saveSpaceLink({
      id: 'slink_1',
      profileId: profile.profileId,
      sourceGraphId: secondGraph.id,
      targetGraphId: profile.activeGraphId,
      targetNodeId: 'self_attention_transformers',
      targetNodeLabel: 'Self-Attention & Transformers',
      relation: 'remediates',
      createdAt: '2026-12-18T12:00:00Z',
    });

    const links = await store.listSpaceLinksForProfile(profile.profileId);
    expect(links).toHaveLength(1);
    expect(links[0]?.relation).toBe('remediates');

    // Deleting either linked graph cascades deletion of the SpaceLink
    await store.deleteGraphForProfile(profile.profileId, secondGraph.id);
    expect(await store.listSpaceLinksForProfile(profile.profileId)).toHaveLength(0);
  });

  it('round-trips full ProfileBackupBundle while stripping embeddings and never leaking BYOK API keys', async () => {
    setByokApiKey('openrouter', 'sk-or-backup-secret-999');
    const store = createAtlasStore({ forceMemory: true });
    const seeded = await store.ensureSeededProfiles(STARTER_CARTRIDGES);
    const profile = seeded.profiles[0]!;
    const embeddedGraph: KnowledgeGraph = {
      ...structuredClone(seeded.graphs[0]!),
      nodes: seeded.graphs[0]!.nodes.map((n) => ({ ...n, embedding: [0.25, 0.5, 0.75] })),
    };

    const backupJson = exportProfileBackupJson({
      profile,
      graphs: [embeddedGraph],
      spaceLinks: [],
      sessions: [],
      primers: [
        {
          graphId: embeddedGraph.id,
          primer: {
            nodeId: embeddedGraph.nodes[0]!.id,
            audienceLevel: 'adult_expert',
            title: 'Primer',
            markdownBody: 'Intuition.',
            followUps: [],
            generatedByProvider: 'mock',
            generatedAt: '2026-12-18T12:00:00Z',
          },
        },
      ],
    });

    expect(backupJson).not.toContain('"embedding"');
    expect(backupJson).not.toContain('sk-or-backup-secret-999');

    const parsed = parseProfileBackupJson(backupJson);
    expect(parsed.profile.name).toBe(profile.name);
    expect(parsed.graphs).toHaveLength(1);
    expect(parsed.primers).toHaveLength(1);
    expect(parsed.graphs[0]?.nodes.every((n) => n.embedding === undefined)).toBe(true);

    expect(() => parseProfileBackupJson(JSON.stringify({ format: 'wrong' }))).toThrow();
  });
});

describe('Stripped .json cartridge export/import', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('strips 384-dim embeddings by default and never leaks BYOK API keys', () => {
    const secretKey = 'sk-super-secret-byok-key-9999';
    setByokApiKey('openai', secretKey);
    setByokApiKey('anthropic', 'sk-ant-another-secret');

    const graphWithEmbeddings: KnowledgeGraph = {
      ...structuredClone(STARTER_CARTRIDGES[0]!),
      nodes: STARTER_CARTRIDGES[0]!.nodes.map((node) => ({
        ...node,
        embedding: Array.from({ length: 384 }, () => 0.05),
      })),
    };

    const exported = exportCartridgeJson(graphWithEmbeddings, {
      exportedAt: '2026-12-10T15:30:00Z',
    });

    expect(exported).not.toContain('"embedding"');
    expect(exported).not.toContain(secretKey);
    expect(exported).not.toContain('sk-ant-another-secret');

    const imported = importCartridgeJson(exported);
    expect(imported.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(imported.nodes.every((n) => n.embedding === undefined)).toBe(true);
    expect(imported.nodes).toHaveLength(graphWithEmbeddings.nodes.length);
  });

  it('persists local LLM usage telemetry in localStorage and summarizes Auto vs Manual and per-model averages', () => {
    clearLlmTelemetryEvents();
    expect(getLlmTelemetryEvents()).toEqual([]);

    appendLlmTelemetryEvent({
      id: 'evt_1',
      timestamp: '2026-12-21T18:00:00Z',
      source: 'live',
      providerId: 'google',
      modelId: 'gemini-4-hydrogen',
      taskRole: 'tutor_chat',
      tier: 'balanced',
      routingMode: 'auto',
      inputTokens: 400,
      outputTokens: 200,
      reasoningTokens: 50,
      totalTokens: 600,
      latencyMs: 900,
      ttftMs: 250,
      fallbackUsed: false,
      ok: true,
    });

    appendLlmTelemetryEvent({
      id: 'evt_2',
      timestamp: '2026-12-21T18:01:00Z',
      source: 'live',
      providerId: 'google',
      modelId: 'gemini-3.8-flash',
      taskRole: 'tutor_chat',
      tier: 'balanced',
      routingMode: 'manual',
      inputTokens: 420,
      outputTokens: 380,
      reasoningTokens: 180,
      totalTokens: 800,
      latencyMs: 1400,
      ttftMs: 400,
      fallbackUsed: false,
      ok: true,
    });

    const events = getLlmTelemetryEvents();
    expect(events).toHaveLength(2);

    const byMode = summarizeTelemetryByRoutingMode(events, 'google');
    expect(byMode.auto.calls).toBe(1);
    expect(byMode.auto.avgTotalTokens).toBe(600);
    expect(byMode.auto.avgReasoningTokens).toBe(50);
    expect(byMode.auto.avgTtftMs).toBe(250);
    expect(byMode.manual.calls).toBe(1);
    expect(byMode.manual.avgTotalTokens).toBe(800);
    expect(byMode.manual.avgReasoningTokens).toBe(180);

    const byModel = summarizeTelemetryByModel(events, 'google');
    expect(byModel.map((row) => row.label)).toEqual(['gemini-3.8-flash', 'gemini-4-hydrogen']);

    clearLlmTelemetryEvents();
    expect(getLlmTelemetryEvents()).toEqual([]);
  });
});
