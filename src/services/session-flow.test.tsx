import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ChallengeDrawer } from '../components/ChallengeDrawer';
import { CreateSpaceModal } from '../components/CreateSpaceModal';
import { ExploreTopicBar, type DistalTopicNudge } from '../components/ExploreTopicBar';
import { PrimerDrawer } from '../components/PrimerDrawer';
import { RigorControlBadge, RigorShiftBanner } from '../components/RigorControlBadge';
import { NON_CAUSAL_SCORE_CAP, computeGraphMetrics } from '../engine';
import { BenchmarkComparisonSchema, type AudienceLevel, type ChallengeFormat, type RemediationSpaceSuggestion } from '../schema';
import { createAtlasStore, type AtlasPersistenceStore } from '../storage';
import { pickDefaultBaselineModel, runRoutingBenchmark } from './benchmark';
import type { EmbedderClient } from './embedderClient';
import { useAtlasState } from './useAtlasState';

// Enable React 18 act environment in Vitest/jsdom.
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom does not implement scrollIntoView by default.
if (typeof Element !== 'undefined' && !Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => {};
}

type HarnessProps = {
  store: AtlasPersistenceStore;
  embedder?: EmbedderClient;
  defaultChallengeFormat?: ChallengeFormat | null;
  onExpose: (api: ReturnType<typeof useAtlasState>) => void;
};

function MockSessionHarness({
  store,
  embedder,
  defaultChallengeFormat = 'socratic',
  onExpose,
}: HarnessProps) {
  const atlas = useAtlasState({ store, embedder });
  const [distalNudge, setDistalNudge] = useState<DistalTopicNudge | null>(null);
  const [createSpaceDraft, setCreateSpaceDraft] = useState<{
    topic: string;
    focusContext?: string;
    audienceLevel?: AudienceLevel;
    syncProfile?: boolean;
  } | null>(null);
  onExpose(atlas);

  const handleLaunchFoundationsSpace = (suggestion: RemediationSpaceSuggestion) => {
    setCreateSpaceDraft({
      topic: suggestion.topic,
      focusContext: suggestion.focusContext,
      audienceLevel: suggestion.suggestedAudienceLevel,
      syncProfile: suggestion.suggestedAudienceLevel !== atlas.activeProfile.audienceLevel,
    });
  };

  const handleJumpToPrerequisiteNode = (nodeId: string) => {
    atlas.closePrimer();
    atlas.closeChallenge();
    atlas.selectNode(nodeId);
  };

  return (
    <div>
      <div data-testid="active-graph-id">{atlas.activeGraph.id}</div>
      <div data-testid="node-count">{atlas.activeGraph.nodes.length}</div>
      <RigorControlBadge
        rigorLevel={atlas.activeSpaceRigor}
        adaptiveRigor={atlas.activeSpaceAdaptiveRigor}
        onChangeRigor={atlas.updateActiveGraphRigor}
      />
      {atlas.lastRigorShift && (
        <RigorShiftBanner
          shift={atlas.lastRigorShift}
          onLockCurrentRigor={() => {
            void atlas.updateActiveGraphRigor({
              rigorLevel: atlas.lastRigorShift!.nextRigor,
              adaptiveRigor: false,
            });
            atlas.dismissRigorShift();
          }}
          onDismiss={atlas.dismissRigorShift}
        />
      )}
      <ExploreTopicBar
        isExploring={atlas.isExploringTopic}
        isGeneratingSpace={atlas.isGeneratingCartridge}
        embedderStatus={atlas.embedderStatus}
        distalNudge={distalNudge}
        onExploreTopic={async (topic) => {
          const result = await atlas.exploreFreeformTopic(topic);
          if (result?.needsSpaceDecision) {
            setDistalNudge({
              topic: result.topic,
              activeGraphTitle: result.activeGraphTitle,
              closestNodeLabel: result.fit.closestNodeLabel,
              maxSimilarity: result.fit.maxSimilarity,
              embedding: result.embedding,
            });
          } else {
            setDistalNudge(null);
          }
        }}
        onOpenNewSpace={() => setCreateSpaceDraft({ topic: '' })}
        onCreateSpaceFromNudge={(topic) => {
          setDistalNudge(null);
          setCreateSpaceDraft({ topic });
        }}
        onAddDistalHereAnyway={async (nudge) => {
          setDistalNudge(null);
          await atlas.exploreFreeformTopic(nudge.topic, {
            forcePlace: true,
            precomputedEmbedding: nudge.embedding,
          });
        }}
        onDismissNudge={() => setDistalNudge(null)}
      />
      {atlas.selectedNode && atlas.selectedSessionContext && atlas.isPrimerOpen && (
        <PrimerDrawer
          profileId={atlas.activeProfile.profileId}
          graphId={atlas.activeGraph.id}
          sessionContext={atlas.selectedSessionContext}
          existingNodeIds={atlas.activeGraph.nodes.map((n) => n.id)}
          providerId="mock"
          modelId="epistemic-mock-v1"
          apiKey={null}
          store={store}
          mockChunkDelayMs={0}
          onAddPrerequisiteNodes={atlas.addProposedCandidatesToGraph}
          onAddPrerequisiteChain={atlas.addPrerequisiteChainToActiveGraph}
          onLaunchFoundationsSpace={handleLaunchFoundationsSpace}
          onSelectNode={handleJumpToPrerequisiteNode}
          onStartChallenge={() => atlas.openChallengeForNode(atlas.selectedNode!.id)}
          onOpenSettings={() => {}}
          onClose={atlas.closePrimer}
        />
      )}
      {atlas.selectedNode && atlas.selectedSessionContext && atlas.isChallengeOpen && (
        <ChallengeDrawer
          sessionContext={atlas.selectedSessionContext}
          existingNodeIds={atlas.activeGraph.nodes.map((n) => n.id)}
          providerId="mock"
          modelId="epistemic-mock-v1"
          initialFormat={defaultChallengeFormat ?? undefined}
          apiKey={null}
          mockChunkDelayMs={0}
          onCommitEvaluation={atlas.applySessionEvaluation}
          onAddCandidates={atlas.addProposedCandidatesToGraph}
          onAddPrerequisiteChain={atlas.addPrerequisiteChainToActiveGraph}
          onLaunchFoundationsSpace={handleLaunchFoundationsSpace}
          onSelectNode={handleJumpToPrerequisiteNode}
          gamificationLevel={atlas.effectiveGamificationLevel}
          onOpenSettings={() => {}}
          onClose={atlas.closeChallenge}
        />
      )}
      <CreateSpaceModal
        isOpen={createSpaceDraft !== null}
        initialTopic={createSpaceDraft?.topic ?? ''}
        initialFocusContext={createSpaceDraft?.focusContext ?? ''}
        initialAudienceLevel={createSpaceDraft?.audienceLevel}
        defaultUpdateProfileAudience={Boolean(createSpaceDraft?.syncProfile)}
        defaultAudienceLevel={atlas.activeProfile.audienceLevel}
        activeProvider="mock"
        activeProviderLabel="Mock Tutor"
        activeModelId="epistemic-mock-v1"
        hasActiveApiKey
        isGenerating={atlas.isGeneratingCartridge}
        onCreateSpace={async ({
          topic,
          focusContext,
          audienceLevel,
          alsoUpdateProfileAudience,
          nodeCount,
          signal,
        }) => {
          const created = await atlas.createGeneratedCartridge({
            topic,
            focusContext,
            audienceLevel,
            nodeCount,
            providerId: 'mock',
            signal,
          });
          if (alsoUpdateProfileAudience && audienceLevel !== atlas.activeProfile.audienceLevel) {
            await atlas.updateActiveProfileAudienceLevel(audienceLevel);
          }
          return created;
        }}
        onOpenSettings={() => {}}
        onClose={() => setCreateSpaceDraft(null)}
      />
    </div>
  );
}

async function flushPromises(cycles = 4) {
  for (let i = 0; i < cycles; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

describe('End-to-end ChallengeDrawer + Cartographer + Storage flow (Mock mode)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window.localStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('completes a SCAFFOLD session on an unvisited node, updates canvas mastery live, persists to profile storage, and adds a proposed neighbor', async () => {
    const store = createAtlasStore({ forceMemory: true });
    let latestAtlas!: ReturnType<typeof useAtlasState>;

    await act(async () => {
      root.render(
        <MockSessionHarness
          store={store}
          onExpose={(api) => {
            latestAtlas = api;
          }}
        />,
      );
    });
    await flushPromises();

    expect(latestAtlas.isHydrated).toBe(true);
    const targetId = 'embeddings_cosine_similarity';
    const beforeNode = latestAtlas.activeGraph.nodes.find((n) => n.id === targetId);
    expect(beforeNode?.status).toBe('UNVISITED');
    expect(beforeNode?.proficiency.score).toBe(0);
    expect(latestAtlas.nodeMetrics.get(targetId)?.recommendedMode).toBe('SCAFFOLD');

    // Launch SCAFFOLD session
    await act(async () => {
      latestAtlas.openChallengeForNode(targetId);
    });
    await flushPromises();

    // Opening mock tutor turn should reference an injected anchor node
    expect(container.textContent).toContain('Embeddings & Cosine Similarity');
    expect(container.textContent).toContain('Linear Algebra & Vector Spaces');

    // Type a substantive free-text causal explanation
    const textarea = container.querySelector('textarea') as HTMLTextAreaElement | null;
    expect(textarea).not.toBeNull();
    const sendButton = container.querySelector('button[aria-label="Send response"]') as HTMLButtonElement | null;
    expect(sendButton).not.toBeNull();

    const setNativeValue = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )?.set;

    await act(async () => {
      setNativeValue?.call(
        textarea,
        'Because queries and keys compute dot-product similarity, scaling by sqrt(d_k) prevents softmax saturation so gradients stay stable and values aggregate relevant context.',
      );
      textarea!.dispatchEvent(new Event('input', { bubbles: true }));
    });

    await act(async () => {
      sendButton!.click();
    });
    await flushPromises();

    // Click "Complete & Evaluate Session"
    const evalButton = Array.from(container.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('Complete & Evaluate Session'),
    );
    expect(evalButton).toBeDefined();
    expect(evalButton?.disabled).toBe(false);

    await act(async () => {
      evalButton!.click();
    });
    await flushPromises();

    // Verify Cartographer evaluation card rendered
    expect(container.textContent).toContain('Cartographer Evaluation Applied Live');
    expect(container.textContent).toContain('Causal Reasoning Verified');

    // Verify live graph state updated (canvas source of truth)
    const afterNode = latestAtlas.activeGraph.nodes.find((n) => n.id === targetId);
    expect(afterNode?.status).toBe('VISITED');
    expect(afterNode?.proficiency.score).toBeGreaterThan(0.4);
    expect(afterNode?.proficiency.hasCausalExplanation).toBe(true);
    expect(afterNode?.proficiency.evidenceCount).toBe(1);

    // Verify persistence to profile-scoped storage
    const persistedGraph = await store.getGraphForProfile(
      latestAtlas.activeProfile.profileId,
      latestAtlas.activeGraph.id,
    );
    expect(persistedGraph?.nodes.find((n) => n.id === targetId)?.status).toBe('VISITED');

    const persistedSessions = await store.listSessionsForNode(
      latestAtlas.activeProfile.profileId,
      latestAtlas.activeGraph.id,
      targetId,
    );
    expect(persistedSessions).toHaveLength(1);
    expect(persistedSessions[0]?.diff.demonstratedCausalReasoning).toBe(true);

    // Click "Add to Map" on the first proposed adjacent node
    const nodeCountBeforeAdd = latestAtlas.activeGraph.nodes.length;
    const addButton = Array.from(container.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('Add to Map'),
    );
    expect(addButton).toBeDefined();

    await act(async () => {
      addButton!.click();
    });
    await flushPromises();

    expect(latestAtlas.activeGraph.nodes.length).toBe(nodeCountBeforeAdd + 1);
  });

  it('restores decayed REVIEW node retention and lifts it to VISITED_MASTERED on causal recall', async () => {
    const store = createAtlasStore({ forceMemory: true });
    let latestAtlas!: ReturnType<typeof useAtlasState>;

    await act(async () => {
      root.render(
        <MockSessionHarness
          store={store}
          onExpose={(api) => {
            latestAtlas = api;
          }}
        />,
      );
    });
    await flushPromises();

    // bayesian_inference starts decayed (score 0.78, lastReviewed in Oct 2026) -> VISITED_REVIEW_DUE
    const targetId = 'bayesian_inference';
    expect(latestAtlas.nodeMetrics.get(targetId)?.visualCategory).toBe('VISITED_REVIEW_DUE');

    await act(async () => {
      latestAtlas.openChallengeForNode(targetId);
    });
    await flushPromises();

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement;
    const sendButton = container.querySelector('button[aria-label="Send response"]') as HTMLButtonElement;
    const setNativeValue = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )?.set;

    await act(async () => {
      setNativeValue?.call(
        textarea,
        'Because the posterior is proportional to prior times likelihood, a strong prior dampens noisy evidence until repeated observations shift the likelihood enough to dominate.',
      );
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      sendButton.click();
    });
    await flushPromises();

    const evalButton = Array.from(container.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('Complete & Evaluate Session'),
    )!;
    await act(async () => {
      evalButton.click();
    });
    await flushPromises();

    const updatedMetrics = computeGraphMetrics(latestAtlas.activeGraph).get(targetId);
    const updatedNode = latestAtlas.activeGraph.nodes.find((n) => n.id === targetId)!;
    expect(updatedNode.proficiency.score).toBeGreaterThanOrEqual(0.8);
    expect(updatedMetrics?.needsReview).toBe(false);
    expect(updatedMetrics?.visualCategory).toBe('VISITED_MASTERED');
  });

  it('enforces the Mastery Gate (< 0.80 cap) on multiple-choice-only answers without causal reasoning', async () => {
    const store = createAtlasStore({ forceMemory: true });
    let latestAtlas!: ReturnType<typeof useAtlasState>;

    await act(async () => {
      root.render(
        <MockSessionHarness
          store={store}
          onExpose={(api) => {
            latestAtlas = api;
          }}
        />,
      );
    });
    await flushPromises();

    // Seed an unvisited node to 0.77 without causal credit to verify the gate cap
    const targetId = 'self_attention_transformers';
    const seededGraph = structuredClone(latestAtlas.activeGraph);
    const node = seededGraph.nodes.find((n) => n.id === targetId)!;
    node.status = 'VISITED';
    node.proficiency = {
      score: 0.77,
      stabilityDays: 5,
      lastReviewed: new Date().toISOString(),
      evidenceCount: 2,
      hasCausalExplanation: false,
    };
    await store.saveGraphForProfile(latestAtlas.activeProfile.profileId, seededGraph);
    await act(async () => {
      await latestAtlas.selectProfile(latestAtlas.activeProfile.profileId);
    });
    await flushPromises();

    await act(async () => {
      latestAtlas.openChallengeForNode(targetId);
    });
    await flushPromises();

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement;
    const sendButton = container.querySelector('button[aria-label="Send response"]') as HTMLButtonElement;
    const setNativeValue = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )?.set;

    await act(async () => {
      setNativeValue?.call(textarea, 'Option B');
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      sendButton.click();
    });
    await flushPromises();

    const evalButton = Array.from(container.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('Complete & Evaluate Session'),
    )!;
    await act(async () => {
      evalButton.click();
    });
    await flushPromises();

    const afterNode = latestAtlas.activeGraph.nodes.find((n) => n.id === targetId)!;
    expect(afterNode.proficiency.hasCausalExplanation).toBe(false);
    expect(afterNode.proficiency.score).toBeLessThanOrEqual(NON_CAUSAL_SCORE_CAP);
    expect(container.textContent).toContain('Mastery Gate Active');
  });

  it('lazily embeds missing nodes via Web Worker, projects free-form Explore Topic queries, caches vectors in storage, and strips them on export', async () => {
    const store = createAtlasStore({ forceMemory: true });
    const mockEmbedder: EmbedderClient = {
      isSupported: true,
      async warmup() {},
      async embedBatch(items, onProgress) {
        const out: Record<string, number[]> = {};
        items.forEach((item, index) => {
          out[item.id] = [1, 0, 0];
          onProgress?.({
            stage: 'embedding',
            progress: Math.round(((index + 1) / items.length) * 100),
            completed: index + 1,
            total: items.length,
          });
        });
        return out;
      },
      async embedSingle(text) {
        // Return orthogonal vector for unrelated frontier topics, close vector for ML topics
        return text.toLowerCase().includes('byzantine') ? [0, 0, 1] : [0.98, 0.19, 0];
      },
      dispose() {},
    };

    let latestAtlas!: ReturnType<typeof useAtlasState>;
    await act(async () => {
      root.render(
        <MockSessionHarness
          store={store}
          embedder={mockEmbedder}
          onExpose={(api) => {
            latestAtlas = api;
          }}
        />,
      );
    });
    await flushPromises(6);

    // Lazy background embedder cached vectors into active graph & storage
    expect(latestAtlas.embedderStatus.state).toBe('ready');
    expect(latestAtlas.activeGraph.nodes.every((n) => n.embedding?.length === 3)).toBe(true);

    // Submit a distant foreign-domain topic through ExploreTopicBar -> triggers Domain-Fit Nudge first
    const input = container.querySelector(
      'input[aria-label="Explore related topic input"]',
    ) as HTMLInputElement;
    const form = container.querySelector(
      'form[aria-label="Explore related topic"]',
    ) as HTMLFormElement;
    const setInputValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;

    await act(async () => {
      setInputValue?.call(input, 'Byzantine Mosaic Art');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushPromises(6);

    // Graph must NOT be mutated while awaiting the learner's decision on the Domain-Fit Nudge Card
    expect(
      latestAtlas.activeGraph.nodes.some((n) => n.label === 'Byzantine Mosaic Art'),
    ).toBe(false);
    expect(container.textContent).toContain('Create New Space');
    expect(container.textContent).toContain('Add Here Anyway');

    // Clicking "Add Here Anyway" places the topic with its precomputed [0, 0, 1] embedding in FRONTIER mode
    const addAnywayBtn = Array.from(container.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('Add Here Anyway'),
    )!;
    await act(async () => {
      addAnywayBtn.click();
    });
    await flushPromises(6);

    const addedNode = latestAtlas.activeGraph.nodes.find((n) => n.label === 'Byzantine Mosaic Art');
    expect(addedNode).toBeDefined();
    expect(addedNode?.embedding).toEqual([0, 0, 1]);
    expect(latestAtlas.selectedNodeId).toBe(addedNode?.id);
    expect(latestAtlas.selectedMetrics?.recommendedMode).toBe('FRONTIER');

    // Persisted in storage WITH embeddings, yet exported .json strips embeddings!
    const persisted = await store.getGraphForProfile(
      latestAtlas.activeProfile.profileId,
      latestAtlas.activeGraph.id,
    );
    expect(persisted?.nodes.find((n) => n.id === addedNode?.id)?.embedding).toEqual([0, 0, 1]);

    const exportedJson = latestAtlas.exportActiveCartridgeJson();
    expect(exportedJson).not.toContain('"embedding"');
  });

  it('creates, updates, switches, and deletes local profiles and tracks selected node session history', async () => {
    const store = createAtlasStore({ forceMemory: true });
    let latestAtlas!: ReturnType<typeof useAtlasState>;

    await act(async () => {
      root.render(
        <MockSessionHarness
          store={store}
          onExpose={(api) => {
            latestAtlas = api;
          }}
        />,
      );
    });
    await flushPromises();

    const initialCount = latestAtlas.profiles.length;
    const created = await act(async () =>
      latestAtlas.createProfile({
        name: 'Emma',
        audienceLevel: 'child_elementary',
        starterCartridgeId: 'kids_algebra_world_history',
      }),
    );
    await flushPromises();

    expect(created).not.toBeNull();
    expect(latestAtlas.profiles.length).toBe(initialCount + 1);
    expect(latestAtlas.activeProfile.name).toBe('Emma');
    expect(latestAtlas.activeProfile.audienceLevel).toBe('child_elementary');
    expect(latestAtlas.activeGraph.id).toBe('kids_algebra_world_history');

    // Update audience register and add the other starter cartridge into Emma's profile
    await act(async () => {
      await latestAtlas.updateActiveProfileAudienceLevel('youth_middle_high');
      await latestAtlas.loadStarterCartridgeIntoProfile('ml_ai_atlas');
    });
    await flushPromises();
    expect(latestAtlas.activeProfile.audienceLevel).toBe('youth_middle_high');
    expect(latestAtlas.activeGraph.id).toBe('ml_ai_atlas');

    // Delete Emma's profile cleanly and fall back to remaining profile
    await act(async () => {
      await latestAtlas.deleteProfile(created!.profileId);
    });
    await flushPromises();
    expect(latestAtlas.profiles.length).toBe(initialCount);
    expect(latestAtlas.profiles.some((p) => p.profileId === created!.profileId)).toBe(false);

    // Prune a node from the active atlas and verify persistence
    const countBeforeRemove = latestAtlas.activeGraph.nodes.length;
    const nodeToRemove = 'state_space_models';
    await act(async () => {
      await latestAtlas.removeNode(nodeToRemove);
    });
    await flushPromises();
    expect(latestAtlas.activeGraph.nodes.length).toBe(countBeforeRemove - 1);
    expect(latestAtlas.activeGraph.nodes.some((n) => n.id === nodeToRemove)).toBe(false);

    const persistedAfterRemove = await store.getGraphForProfile(
      latestAtlas.activeProfile.profileId,
      latestAtlas.activeGraph.id,
    );
    expect(persistedAfterRemove?.nodes.some((n) => n.id === nodeToRemove)).toBe(false);

    // Spawn stepping-stone bridge nodes from a visited node to a distant frontier node
    const countBeforeBridge = latestAtlas.activeGraph.nodes.length;
    const bridgeResult = await act(async () =>
      latestAtlas.spawnBridgeToNode({
        targetNodeId: 'diffusion_generative_models',
        anchorNodeId: 'probability_distributions',
        stepCount: 2,
        providerId: 'mock',
      }),
    );
    await flushPromises();

    expect(bridgeResult).not.toBeNull();
    expect(bridgeResult?.stepNodes).toHaveLength(2);
    expect(latestAtlas.activeGraph.nodes.length).toBe(countBeforeBridge + 2);

    // First stepping stone connects directly to probability_distributions with scaffold weight
    const firstStepId = bridgeResult!.stepNodes[0]!.id;
    expect(
      latestAtlas.activeGraph.edges.some(
        (e) => e.source === 'probability_distributions' && e.target === firstStepId,
      ),
    ).toBe(true);
    expect(latestAtlas.nodeMetrics.get(firstStepId)?.recommendedMode).toBe('SCAFFOLD');
  });

  it('opens PrimerDrawer with interactive plot sliders and diagram, caches locally with zero mastery credit, and hands off to ChallengeDrawer', async () => {
    const store = createAtlasStore({ forceMemory: true });
    let latestAtlas!: ReturnType<typeof useAtlasState>;

    await act(async () => {
      root.render(
        <MockSessionHarness
          store={store}
          onExpose={(api) => {
            latestAtlas = api;
          }}
        />,
      );
    });
    await flushPromises();

    const targetId = 'self_attention_transformers';
    expect(latestAtlas.activeGraph.nodes.find((n) => n.id === targetId)?.proficiency.score).toBe(0);

    await act(async () => {
      latestAtlas.openPrimerForNode(targetId);
    });
    await flushPromises(6);

    // Primer rendered interactive plot, KaTeX math, and pipeline diagram
    expect(container.textContent).toContain('How Scaled Dot-Product Self-Attention Routes Information');
    expect(container.querySelectorAll('.katex').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('svg[role="img"]').length).toBeGreaterThanOrEqual(2);

    // Drag the interactive temperature slider and verify value updates
    const slider = container.querySelector('input[type="range"]') as HTMLInputElement | null;
    expect(slider).not.toBeNull();
    const setSliderVal = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    await act(async () => {
      setSliderVal?.call(slider, '0.25');
      slider!.dispatchEvent(new Event('input', { bubbles: true }));
      slider!.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(slider!.value).toBe('0.25');

    // Reading the primer MUST NOT grant proficiency credit (Mastery Gate preserved)
    const nodeAfterPrimer = latestAtlas.activeGraph.nodes.find((n) => n.id === targetId)!;
    expect(nodeAfterPrimer.status).toBe('UNVISITED');
    expect(nodeAfterPrimer.proficiency.score).toBe(0);

    // Cached cleanly in profile-scoped storage
    const cached = await store.getPrimerForNode(
      latestAtlas.activeProfile.profileId,
      latestAtlas.activeGraph.id,
      targetId,
    );
    expect(cached?.nodeId).toBe(targetId);

    // Interactive steering: click "Show Map" chip to explicitly request an offline vector map
    await import('../components/visuals/MapBlock');
    const showMapBtn = Array.from(container.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('Show Map'),
    );
    expect(showMapBtn).toBeDefined();

    await act(async () => {
      showMapBtn!.click();
    });
    await flushPromises(8);

    // Follow-up streamed an inline map and persisted followUps in cached primer (still 0 mastery credit!)
    expect(container.textContent).toContain('Guided Exploration');
    expect(container.textContent).toContain('Global Research & Impact Footprint');
    const cachedAfterSteer = await store.getPrimerForNode(
      latestAtlas.activeProfile.profileId,
      latestAtlas.activeGraph.id,
      targetId,
    );
    expect(cachedAfterSteer?.followUps).toHaveLength(2);
    expect(latestAtlas.activeGraph.nodes.find((n) => n.id === targetId)?.proficiency.score).toBe(0);

    // Handoff to Socratic ChallengeDrawer
    const handoffBtn = Array.from(container.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('Test Understanding'),
    );
    expect(handoffBtn).toBeDefined();
    await act(async () => {
      handoffBtn!.click();
    });
    await flushPromises();

    expect(latestAtlas.isPrimerOpen).toBe(false);
    expect(latestAtlas.isChallengeOpen).toBe(true);
    expect(container.querySelector('aside[aria-label="Socratic challenge drawer"]')).not.toBeNull();
  });

  it('preserves existing graph on colliding cartridge import and isolates async exploreFreeformTopic across profile switches', async () => {
    const store = createAtlasStore({ forceMemory: true });
    let resolveEmbed: ((vec: number[]) => void) | null = null;
    const deferredEmbedder: EmbedderClient = {
      isSupported: true,
      async warmup() {},
      async embedBatch() {
        return {};
      },
      embedSingle() {
        return new Promise<number[]>((resolve) => {
          resolveEmbed = resolve;
        });
      },
      dispose() {},
    };

    let latestAtlas!: ReturnType<typeof useAtlasState>;
    function Harness() {
      latestAtlas = useAtlasState({ store, embedder: deferredEmbedder, autoEmbedMissing: false });
      return null;
    }

    await act(async () => {
      root.render(<Harness />);
    });
    await flushPromises(4);

    const adultProfileId = latestAtlas.activeProfile.profileId;
    const originalGraphId = latestAtlas.activeGraph.id;
    const kidsProfile = latestAtlas.profiles.find((p) => p.profileId !== adultProfileId)!;

    // 1. Start an async free-form topic exploration on Adult profile, then switch to Kids profile BEFORE embed resolves
    let explorePromise!: ReturnType<typeof latestAtlas.exploreFreeformTopic>;
    await act(async () => {
      explorePromise = latestAtlas.exploreFreeformTopic('Category Theory');
    });

    await act(async () => {
      await latestAtlas.selectProfile(kidsProfile.profileId);
    });
    await flushPromises(3);
    expect(latestAtlas.activeProfile.profileId).toBe(kidsProfile.profileId);

    // Resolve the delayed embedding now that Kids profile is active
    await act(async () => {
      resolveEmbed?.([0.1, 0.2, 0.3]);
      await explorePromise;
    });
    await flushPromises(3);

    // Adult's original graph got "Category Theory", while Kids' active graph remained untouched
    const adultGraphAfter = await store.getGraphForProfile(adultProfileId, originalGraphId);
    expect(adultGraphAfter?.nodes.some((n) => n.label === 'Category Theory')).toBe(true);
    expect(latestAtlas.activeGraph.nodes.some((n) => n.label === 'Category Theory')).toBe(false);

    // 2. Re-importing a cartridge with the same id as an existing graph in Kids profile must NOT clobber existing progress
    const kidsOriginalId = latestAtlas.activeGraph.id;
    const exportedJson = latestAtlas.exportActiveCartridgeJson();
    let imported!: Awaited<ReturnType<typeof latestAtlas.importCartridgeFromJson>>;
    await act(async () => {
      imported = await latestAtlas.importCartridgeFromJson(exportedJson);
    });
    await flushPromises(3);

    expect(imported.id).not.toBe(kidsOriginalId);
    expect(imported.id).toContain(`${kidsOriginalId}_import_`);
    const kidsGraphs = await store.listGraphsForProfile(kidsProfile.profileId);
    expect(kidsGraphs.some((g) => g.id === kidsOriginalId)).toBe(true);
    expect(kidsGraphs.some((g) => g.id === imported.id)).toBe(true);
  });

  it('creates an on-the-fly naive Knowledge Space, activates and persists it, and disambiguates duplicate topic IDs', async () => {
    const store = createAtlasStore({ forceMemory: true });
    let latestAtlas!: ReturnType<typeof useAtlasState>;

    await act(async () => {
      root.render(
        <MockSessionHarness
          store={store}
          onExpose={(api) => {
            latestAtlas = api;
          }}
        />,
      );
    });
    await flushPromises(4);

    const originalGraphId = latestAtlas.activeGraph.id;

    let createdFirst!: Awaited<ReturnType<typeof latestAtlas.createGeneratedCartridge>>;
    await act(async () => {
      createdFirst = await latestAtlas.createGeneratedCartridge({
        topic: 'Marine Ecology',
        focusContext: 'Coral reefs and pelagic food webs',
        audienceLevel: 'adult_general',
        nodeCount: 12,
        providerId: 'mock',
      });
    });
    await flushPromises(4);

    expect(createdFirst.nodes).toHaveLength(12);
    expect(createdFirst.nodes.every((n) => n.status === 'UNVISITED' && n.proficiency.score === 0)).toBe(
      true,
    );
    expect(latestAtlas.activeGraph.id).toBe(createdFirst.id);
    expect(latestAtlas.selectedNodeId).toBeNull();

    // Creating a second space with the same subject disambiguates ID instead of overwriting
    let createdSecond!: Awaited<ReturnType<typeof latestAtlas.createGeneratedCartridge>>;
    await act(async () => {
      createdSecond = await latestAtlas.createGeneratedCartridge({
        topic: 'Marine Ecology',
        audienceLevel: 'adult_general',
        nodeCount: 8,
        providerId: 'mock',
      });
    });
    await flushPromises(4);

    expect(createdSecond.id).not.toBe(createdFirst.id);
    expect(createdSecond.id).toBe(`${createdFirst.id}_2`);
    expect(latestAtlas.activeGraph.id).toBe(createdSecond.id);

    const persistedGraphs = await store.listGraphsForProfile(latestAtlas.activeProfile.profileId);
    expect(persistedGraphs.some((g) => g.id === originalGraphId)).toBe(true);
    expect(persistedGraphs.some((g) => g.id === createdFirst.id)).toBe(true);
    expect(persistedGraphs.some((g) => g.id === createdSecond.id)).toBe(true);
  });

  it('supports inward remediation from PrimerDrawer (prerequisite staircase) and ChallengeDrawer (new Foundations Space + profile register sync)', async () => {
    const store = createAtlasStore({ forceMemory: true });
    let latestAtlas!: ReturnType<typeof useAtlasState>;

    await act(async () => {
      root.render(
        <MockSessionHarness
          store={store}
          onExpose={(api) => {
            latestAtlas = api;
          }}
        />,
      );
    });
    await flushPromises(4);

    // Adult Technical profile starts on adult_expert
    expect(latestAtlas.activeProfile.audienceLevel).toBe('adult_expert');
    const targetId = 'self_attention_transformers';
    const initialNodeCount = latestAtlas.activeGraph.nodes.length;

    // 1. Entry Point (a): PrimerDrawer -> "Need Prerequisites?" -> "Add All (3) as Staircase" -> Jump to Step 1
    await act(async () => {
      latestAtlas.openPrimerForNode(targetId);
    });
    await flushPromises(6);

    const needPrereqsBtn = Array.from(container.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('Need Prerequisites?'),
    )!;
    expect(needPrereqsBtn).toBeDefined();

    await act(async () => {
      needPrereqsBtn.click();
    });
    await flushPromises(6);

    expect(container.textContent).toContain('Foundations & Remediation Pathway');
    const addAllBtn = Array.from(container.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('Add All (3) as Staircase'),
    )!;
    expect(addAllBtn).toBeDefined();

    await act(async () => {
      addAllBtn.click();
    });
    await flushPromises(4);

    // 3 naive prerequisite nodes added and wired into targetId
    expect(latestAtlas.activeGraph.nodes.length).toBe(initialNodeCount + 3);
    expect(
      latestAtlas.activeGraph.edges.some(
        (e) => e.target === targetId && e.relation === 'prerequisite',
      ),
    ).toBe(true);

    // Click "Start with Step 1" to jump inward
    const startStep1Btn = Array.from(container.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('Start with Step 1:'),
    )!;
    expect(startStep1Btn).toBeDefined();
    await act(async () => {
      startStep1Btn.click();
    });
    await flushPromises(2);
    expect(latestAtlas.isPrimerOpen).toBe(false);
    expect(latestAtlas.selectedNodeId).not.toBe(targetId);
    expect(latestAtlas.selectedNodeId).toBeTruthy();

    // 2. Entry Point (b): ChallengeDrawer -> low-quality evaluation -> Remediate -> Launch Foundations Space (with Option 2 register sync)
    await act(async () => {
      latestAtlas.openChallengeForNode(targetId);
    });
    await flushPromises(4);

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement;
    const sendButton = container.querySelector('button[aria-label="Send response"]') as HTMLButtonElement;
    const setNativeValue = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )?.set;

    await act(async () => {
      setNativeValue?.call(textarea, 'Option B');
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      sendButton.click();
    });
    await flushPromises(4);

    const evalButton = Array.from(container.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('Complete & Evaluate Session'),
    )!;
    await act(async () => {
      evalButton.click();
    });
    await flushPromises(4);

    const remediateBtn = Array.from(container.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('Build Foundations') || btn.textContent?.includes('Suggest Prerequisites'),
    )!;
    expect(remediateBtn).toBeDefined();
    await act(async () => {
      remediateBtn.click();
    });
    await flushPromises(4);

    const createSpaceBtn = Array.from(container.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('Create Foundations Space'),
    )!;
    expect(createSpaceBtn).toBeDefined();
    await act(async () => {
      createSpaceBtn.click();
    });
    await flushPromises(2);

    // CreateSpaceModal opens pre-populated with stepped-down register (adult_general) and Option 2 checkbox checked
    const syncCheckbox = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(syncCheckbox).not.toBeNull();
    expect(syncCheckbox.checked).toBe(true);

    const generateBtn = Array.from(container.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('Generate Space'),
    )!;
    await act(async () => {
      generateBtn.click();
    });
    await flushPromises(6);

    // New naive Foundations Space is active AND profile register stepped down to adult_general
    expect(latestAtlas.activeGraph.title).toContain('Foundations');
    expect(latestAtlas.activeGraph.nodes.every((n) => n.status === 'UNVISITED')).toBe(true);
    expect(latestAtlas.activeProfile.audienceLevel).toBe('adult_general');
  });

  it('auto-links remediation spaces, supports returning directly to the parent node, and manages manual SpaceLinks', async () => {
    const store = createAtlasStore({ forceMemory: true });
    let latestAtlas!: ReturnType<typeof useAtlasState>;

    await act(async () => {
      root.render(
        <MockSessionHarness
          store={store}
          onExpose={(api) => {
            latestAtlas = api;
          }}
        />,
      );
    });
    await flushPromises(4);

    const parentGraphId = latestAtlas.activeGraph.id;
    const parentNodeId = 'self_attention_transformers';

    // Create a Foundations Space automatically linked back to the parent graph + node
    let foundationsGraph!: Awaited<ReturnType<typeof latestAtlas.createGeneratedCartridge>>;
    await act(async () => {
      foundationsGraph = await latestAtlas.createGeneratedCartridge({
        topic: 'Linear Algebra Foundations',
        audienceLevel: 'adult_general',
        nodeCount: 8,
        providerId: 'mock',
        linkToParent: {
          targetGraphId: parentGraphId,
          targetNodeId: parentNodeId,
          targetNodeLabel: 'Self-Attention & Transformers',
          relation: 'remediates',
        },
      });
    });
    await flushPromises(4);

    expect(latestAtlas.activeGraph.id).toBe(foundationsGraph.id);
    expect(latestAtlas.spaceLinks).toHaveLength(1);
    expect(latestAtlas.spaceLinks[0]?.sourceGraphId).toBe(foundationsGraph.id);
    expect(latestAtlas.spaceLinks[0]?.targetGraphId).toBe(parentGraphId);
    expect(latestAtlas.spaceLinks[0]?.targetNodeId).toBe(parentNodeId);
    expect(latestAtlas.graphSummaries.get(foundationsGraph.id)?.totalNodes).toBe(8);

    // Return portal switches back to parent graph AND highlights parentNodeId
    await act(async () => {
      await latestAtlas.selectCartridge(parentGraphId, { selectNodeId: parentNodeId });
    });
    await flushPromises(2);
    expect(latestAtlas.activeGraph.id).toBe(parentGraphId);
    expect(latestAtlas.selectedNodeId).toBe(parentNodeId);

    // Manual link deduplicates identical pair and unlink removes it cleanly
    const manualLink = await act(async () =>
      latestAtlas.linkSpaces({
        sourceGraphId: parentGraphId,
        targetGraphId: foundationsGraph.id,
        relation: 'related',
      }),
    );
    expect(manualLink).not.toBeNull();
    expect(latestAtlas.spaceLinks).toHaveLength(2);

    const dupLink = await act(async () =>
      latestAtlas.linkSpaces({
        sourceGraphId: parentGraphId,
        targetGraphId: foundationsGraph.id,
        relation: 'related',
      }),
    );
    expect(dupLink?.id).toBe(manualLink?.id);
    expect(latestAtlas.spaceLinks).toHaveLength(2);

    await act(async () => {
      await latestAtlas.unlinkSpaces(manualLink!.id);
    });
    expect(latestAtlas.spaceLinks).toHaveLength(1);

    // Deleting the linked foundations space removes it, cascades SpaceLink cleanup, and switches back cleanly
    let removedActive!: boolean;
    await act(async () => {
      await latestAtlas.selectCartridge(foundationsGraph.id);
    });
    await act(async () => {
      removedActive = await latestAtlas.deleteCartridge(foundationsGraph.id);
    });
    await flushPromises(3);
    expect(removedActive).toBe(true);
    expect(latestAtlas.activeGraph.id).toBe(parentGraphId);
    expect(latestAtlas.graphs).toHaveLength(1);
    expect(latestAtlas.spaceLinks).toHaveLength(0);

    // Guard: cannot delete the last remaining Knowledge Space in the profile
    let removedLast!: boolean;
    await act(async () => {
      removedLast = await latestAtlas.deleteCartridge(parentGraphId);
    });
    expect(removedLast).toBe(false);
    expect(latestAtlas.graphs).toHaveLength(1);
  });

  it('supports cross-space anchor borrowing toggle, renaming spaces, and full profile backup & restore', async () => {
    const store = createAtlasStore({ forceMemory: true });
    let latestAtlas!: ReturnType<typeof useAtlasState>;

    await act(async () => {
      root.render(
        <MockSessionHarness
          store={store}
          onExpose={(api) => {
            latestAtlas = api;
          }}
        />,
      );
    });
    await flushPromises(4);

    const originalProfileId = latestAtlas.activeProfile.profileId;
    const parentGraphId = latestAtlas.activeGraph.id;
    const targetNodeId = 'self_attention_transformers';

    // 1. Create a linked Foundations Space, master a node inside it, and rename it
    let foundationsGraph!: Awaited<ReturnType<typeof latestAtlas.createGeneratedCartridge>>;
    await act(async () => {
      foundationsGraph = await latestAtlas.createGeneratedCartridge({
        topic: 'Matrix Foundations',
        audienceLevel: 'adult_general',
        nodeCount: 8,
        providerId: 'mock',
        linkToParent: {
          targetGraphId: parentGraphId,
          targetNodeId,
          targetNodeLabel: 'Self-Attention & Transformers',
          relation: 'remediates',
        },
      });
    });
    await flushPromises(4);

    // Rename space & edit description
    await act(async () => {
      await latestAtlas.updateCartridgeMetadata(foundationsGraph.id, {
        title: 'Linear Algebra Essentials',
        description: 'Core matrix operations before attention.',
      });
    });
    await flushPromises(2);
    expect(latestAtlas.activeGraph.title).toBe('Linear Algebra Essentials');
    expect(latestAtlas.activeGraph.description).toBe('Core matrix operations before attention.');

    // Mark the first node of Linear Algebra Essentials as mastered via store + reload
    const firstFoundationsNode = latestAtlas.activeGraph.nodes[0]!;
    const masteredFoundations = structuredClone(latestAtlas.activeGraph);
    masteredFoundations.nodes[0]!.status = 'VISITED';
    masteredFoundations.nodes[0]!.proficiency = {
      score: 0.92,
      stabilityDays: 20,
      lastReviewed: new Date().toISOString(),
      evidenceCount: 3,
      hasCausalExplanation: true,
    };
    await store.saveGraphForProfile(originalProfileId, masteredFoundations);
    await act(async () => {
      await latestAtlas.selectProfile(originalProfileId);
    });
    await flushPromises(4);

    // Switch back to parent ML graph and select targetNodeId -> cross-space anchor should appear!
    await act(async () => {
      await latestAtlas.selectCartridge(parentGraphId, { selectNodeId: targetNodeId });
    });
    await flushPromises(2);

    expect(latestAtlas.crossSpaceAnchorsEnabled).toBe(true);
    expect(
      latestAtlas.selectedSessionContext?.anchorNodes.some((a) =>
        a.label.includes(`${firstFoundationsNode.label} (Linear Algebra Essentials)`),
      ),
    ).toBe(true);

    // Turning off cross-space anchor borrowing removes it immediately
    await act(async () => {
      await latestAtlas.setCrossSpaceAnchorsEnabled(false);
    });
    await flushPromises(2);
    expect(
      latestAtlas.selectedSessionContext?.anchorNodes.some((a) =>
        a.label.includes('Linear Algebra Essentials'),
      ),
    ).toBe(false);

    // 2. Full Profile Backup & Restore creates a clean isolated profile preserving all spaces & links
    let backupJson = '';
    await act(async () => {
      backupJson = await latestAtlas.exportActiveProfileBackupJson();
    });
    expect(backupJson).toContain('"epistemic-atlas-profile-backup"');
    expect(backupJson).not.toContain('"embedding"');

    let restoredProfile!: Awaited<ReturnType<typeof latestAtlas.importProfileBackupFromJson>>;
    await act(async () => {
      restoredProfile = await latestAtlas.importProfileBackupFromJson(backupJson);
    });
    await flushPromises(4);

    expect(restoredProfile.profileId).not.toBe(originalProfileId);
    expect(restoredProfile.name).toContain('(Restored)');
    expect(latestAtlas.activeProfile.profileId).toBe(restoredProfile.profileId);
    expect(latestAtlas.graphs).toHaveLength(2);
    expect(latestAtlas.spaceLinks).toHaveLength(1);
    expect(latestAtlas.spaceLinks[0]?.profileId).toBe(restoredProfile.profileId);
    expect(latestAtlas.crossSpaceAnchorsEnabled).toBe(false);
  });

  it('runs the 3-task A/B routing benchmark end-to-end in Mock mode and selects gemini-3.8-flash as Google baseline', async () => {
    expect(
      pickDefaultBaselineModel(
        'google',
        ['gemini-2.5-flash', 'gemini-3.5-flash', 'gemini-3.8-flash', 'gemini-4-hydrogen'],
        'gemini-2.5-flash',
      ),
    ).toBe('gemini-3.8-flash');

    const progressUpdates: number[] = [];
    const report = await runRoutingBenchmark({
      providerId: 'mock',
      baselineModelId: 'epistemic-mock-v1',
      onProgress: (p) => progressUpdates.push(p.completed),
    });

    expect(() => BenchmarkComparisonSchema.parse(report)).not.toThrow();
    expect(report.autoArm.tasks).toHaveLength(3);
    expect(report.baselineArm.tasks).toHaveLength(3);
    expect(report.autoArm.allSucceeded).toBe(true);
    expect(report.baselineArm.allSucceeded).toBe(true);
    expect(report.autoArm.totalTokens).toBeGreaterThan(0);
    expect(progressUpdates[progressUpdates.length - 1]).toBe(6);
  });

  it('tracks live thinking streak, Epistemic Medals, Next Quest priority, and persisted gamificationLevel across sessions', async () => {
    const store = createAtlasStore({ forceMemory: true });
    let latestAtlas!: ReturnType<typeof useAtlasState>;

    await act(async () => {
      root.render(
        <MockSessionHarness
          store={store}
          onExpose={(api) => {
            latestAtlas = api;
          }}
        />,
      );
    });
    await flushPromises(4);

    // Starter ML atlas has decayed REVIEW nodes -> Next Quest prioritizes the most urgent Memory Rescue
    expect(latestAtlas.gamificationSummary.nextQuest?.kind).toBe('memory_rescue');
    const urgentNodeId = latestAtlas.gamificationSummary.nextQuest!.nodeId;
    expect(latestAtlas.nodeMetrics.get(urgentNodeId)?.visualCategory).toBe('VISITED_REVIEW_DUE');
    expect(latestAtlas.gamificationSummary.streak.currentStreakDays).toBe(0);

    // Complete a Challenge session on the recommended urgent Memory Rescue node
    await act(async () => {
      latestAtlas.openChallengeForNode(urgentNodeId);
    });
    await flushPromises(3);

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement;
    const sendButton = container.querySelector(
      'button[aria-label="Send response"]',
    ) as HTMLButtonElement;
    const setNativeValue = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )?.set;

    await act(async () => {
      setNativeValue?.call(
        textarea,
        'Because regularization penalizes large weights and constrains model complexity, it reduces variance on unseen test data at the cost of a small increase in bias.',
      );
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      sendButton.click();
    });
    await flushPromises(3);

    const evalButton = Array.from(container.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('Complete & Evaluate Session'),
    )!;
    await act(async () => {
      evalButton.click();
    });
    await flushPromises(4);

    // Streak increments to 1d, memory_guardian & causal_key medals progress/unlock, and Next Quest advances off urgentNodeId
    expect(latestAtlas.gamificationSummary.streak.currentStreakDays).toBe(1);
    expect(latestAtlas.gamificationSummary.rescuedReviewCount).toBe(1);
    expect(
      latestAtlas.gamificationSummary.medals.find((m) => m.id === 'causal_key')?.unlocked,
    ).toBe(true);
    expect(
      latestAtlas.gamificationSummary.medals.find((m) => m.id === 'memory_guardian')
        ?.progressCurrent,
    ).toBe(1);
    expect(latestAtlas.gamificationSummary.nextQuest?.nodeId).not.toBe(urgentNodeId);

    // Profile gamificationLevel persists cleanly via setGamificationLevel
    await act(async () => {
      await latestAtlas.setGamificationLevel('subtle');
    });
    await flushPromises(2);
    expect(latestAtlas.effectiveGamificationLevel).toBe('subtle');
    const persistedProfiles = await store.listProfiles();
    const persistedActive = persistedProfiles.find(
      (p) => p.profileId === latestAtlas.activeProfile.profileId,
    );
    expect(persistedActive?.gamificationLevel).toBe('subtle');
  });

  it('persists Fog-of-War exploration toggle per profile and computes live fog visibility across nodes', async () => {
    const store = createAtlasStore({ forceMemory: true });
    let latestAtlas!: ReturnType<typeof useAtlasState>;

    await act(async () => {
      root.render(
        <MockSessionHarness
          store={store}
          onExpose={(api) => {
            latestAtlas = api;
          }}
        />,
      );
    });
    await flushPromises(4);

    expect(latestAtlas.fogOfWarEnabled).toBe(false);
    // Active ML starter graph has illuminated visited nodes and at least one visible/fogged unvisited node
    const fogValues = Object.values(latestAtlas.gamificationSummary.fogVisibilityByNodeId);
    expect(fogValues).toContain('illuminated');

    await act(async () => {
      await latestAtlas.setFogOfWarEnabled(true);
    });
    await flushPromises(2);

    expect(latestAtlas.fogOfWarEnabled).toBe(true);
    const persistedProfiles = await store.listProfiles();
    const persistedActive = persistedProfiles.find(
      (p) => p.profileId === latestAtlas.activeProfile.profileId,
    );
    expect(persistedActive?.fogOfWarEnabled).toBe(true);
  });

  it('renders MasteryCeremonyCard unlock celebration and Confidence Calibration reveal on Challenge evaluation', async () => {
    const store = createAtlasStore({ forceMemory: true });
    let latestAtlas!: ReturnType<typeof useAtlasState>;

    await act(async () => {
      root.render(
        <MockSessionHarness
          store={store}
          onExpose={(api) => {
            latestAtlas = api;
          }}
        />,
      );
    });
    await flushPromises(4);

    // Enable full ceremony mode and open a decayed REVIEW node (bayesian_inference starts at 0.78)
    await act(async () => {
      await latestAtlas.setGamificationLevel('full');
      latestAtlas.openChallengeForNode('bayesian_inference');
    });
    await flushPromises(3);

    // Select "Solid Mechanism" self-confidence check-in before answering
    const solidBtn = Array.from(container.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('Solid Mechanism'),
    )!;
    expect(solidBtn).toBeDefined();
    await act(async () => {
      solidBtn.click();
    });

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement;
    const sendButton = container.querySelector(
      'button[aria-label="Send response"]',
    ) as HTMLButtonElement;
    const setNativeValue = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )?.set;

    await act(async () => {
      setNativeValue?.call(
        textarea,
        'Because Bayes theorem multiplies the prior belief by the likelihood of new observations, repeated strong evidence overcomes a stubborn prior and updates the posterior distribution.',
      );
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      sendButton.click();
    });
    await flushPromises(3);

    const evalButton = Array.from(container.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('Complete & Evaluate Session'),
    )!;
    await act(async () => {
      evalButton.click();
    });
    await flushPromises(4);

    // Ceremony card rendered with Mastery Gate Unlocked, 80%+ progressbar, and Calibrated Mastery reveal
    const ceremonyCard = container.querySelector('[data-testid="mastery-ceremony-card"]');
    expect(ceremonyCard).not.toBeNull();
    expect(ceremonyCard?.textContent).toContain('Mastery Gate Unlocked!');
    const progressBar = container.querySelector('[role="progressbar"]');
    expect(Number(progressBar?.getAttribute('aria-valuenow'))).toBeGreaterThanOrEqual(80);

    const calibrationReveal = container.querySelector(
      '[data-testid="confidence-calibration-reveal"]',
    );
    expect(calibrationReveal).not.toBeNull();
    expect(calibrationReveal?.textContent).toContain('Calibrated Mastery');
  });

  it('runs MCQ practice loop, captures distractor misconception, caps score <0.80, and hands off to Socratic Challenge', async () => {
    const store = createAtlasStore({ forceMemory: true });
    let latestAtlas!: ReturnType<typeof useAtlasState>;

    await act(async () => {
      root.render(
        <MockSessionHarness
          store={store}
          onExpose={(api) => {
            latestAtlas = api;
          }}
        />,
      );
    });
    await flushPromises(4);

    const findButton = (label: string) => {
      const btn = Array.from(container.querySelectorAll('button')).find(
        (b) => (b.textContent ?? '').trim() === label,
      );
      if (!btn) {
        throw new Error(`Button "${label}" not found`);
      }
      return btn;
    };

    await act(async () => {
      latestAtlas.openChallengeForNode('self_attention_transformers');
    });
    await flushPromises(6);

    // Switch to MCQ tab (orthogonal format switcher)
    const mcqTab = findButton('MCQ');
    await act(async () => {
      mcqTab.click();
    });
    await flushPromises(6);

    // Q1: click distractor A (index 0: Queries) -> captures misconception
    const optionsQ1 = () =>
      Array.from(container.querySelectorAll('[aria-label="Multiple choice options"] button')) as HTMLButtonElement[];
    await act(async () => {
      optionsQ1()[0]!.click();
    });
    await flushPromises(2);
    expect(container.textContent).toContain('Misconception captured for Socratic follow-up');
    expect(container.textContent).toContain(
      'confuses Queries with Values in attention output blending',
    );

    const advanceBtn = () => {
      const btn = Array.from(container.querySelectorAll('button')).find((b) =>
        /Next Question|Finish & Apply Fluency/i.test(b.textContent ?? ''),
      );
      if (!btn) throw new Error('Advance button not found');
      return btn;
    };

    // Advance & answer Q2-Q5 correctly (correctIndex: 1, 1, 0, 1)
    const correctIndices = [1, 1, 0, 1];
    for (const correctIdx of correctIndices) {
      await act(async () => {
        advanceBtn().click();
      });
      await flushPromises(2);
      await act(async () => {
        optionsQ1()[correctIdx]!.click();
      });
      await flushPromises(2);
    }

    // Finish & Apply Fluency
    await act(async () => {
      advanceBtn().click();
    });
    await flushPromises(6);

    const updatedNode = latestAtlas.activeGraph.nodes.find(
      (n) => n.id === 'self_attention_transformers',
    )!;
    expect(updatedNode.status).toBe('VISITED');
    expect(updatedNode.proficiency.score).toBeLessThanOrEqual(NON_CAUSAL_SCORE_CAP);
    expect(updatedNode.proficiency.hasCausalExplanation).toBe(false);
    expect(updatedNode.proficiency.practiceFluency?.mcqPassed).toBe(true);
    expect(updatedNode.misconceptions).toContain(
      'confuses Queries with Values in attention output blending',
    );

    // Socratic handoff CTA must appear and carry the captured misconception into Socratic context
    const handoffBtn = findButton(
      'Fluency complete — Step into Socratic Challenge to unlock Mastery (80%+).',
    );
    await act(async () => {
      handoffBtn.click();
    });
    await flushPromises(6);

    expect(latestAtlas.selectedSessionContext?.targetNode.existingMisconceptions).toContain(
      'confuses Queries with Values in attention output blending',
    );
    const socraticTab = findButton('Socratic');
    expect(socraticTab.getAttribute('aria-selected')).toBe('true');
  });

  it('runs Free-Form Drill loop with math equivalence and decouples per-space rigor + lock from profile tone', async () => {
    const store = createAtlasStore({ forceMemory: true });
    let latestAtlas!: ReturnType<typeof useAtlasState>;

    await act(async () => {
      root.render(
        <MockSessionHarness
          store={store}
          onExpose={(api) => {
            latestAtlas = api;
          }}
        />,
      );
    });
    await flushPromises(4);

    const findButton = (label: string) => {
      const btn = Array.from(container.querySelectorAll('button')).find(
        (b) => (b.textContent ?? '').trim() === label,
      );
      if (!btn) {
        throw new Error(`Button "${label}" not found`);
      }
      return btn;
    };

    // Load the Kids Algebra & World History cartridge into the active profile
    await act(async () => {
      await latestAtlas.loadStarterCartridgeIntoProfile('kids_algebra_world_history');
    });
    await flushPromises(4);

    // Switch to Drill format on factoring_quadratics
    await act(async () => {
      latestAtlas.openChallengeForNode('factoring_quadratics');
    });
    await flushPromises(6);

    const drillTab = findButton('Drill');
    await act(async () => {
      drillTab.click();
    });
    await flushPromises(6);

    const answers = ['2.0', '3', '0', '2*(x+1)', '1/2'];
    const submitDrillAnswer = async (val: string) => {
      const input = container.querySelector(
        'input[aria-label="Your drill answer"]',
      ) as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )?.set;
      await act(async () => {
        setter?.call(input, val);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      const form = input.closest('form')!;
      await act(async () => {
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
      await flushPromises(2);
    };

    const advanceBtn = () => {
      const btn = Array.from(container.querySelectorAll('button')).find((b) =>
        /Next Problem|Finish & Apply Fluency/i.test(b.textContent ?? ''),
      );
      if (!btn) throw new Error('Drill advance button not found');
      return btn;
    };

    for (let i = 0; i < answers.length; i += 1) {
      await submitDrillAnswer(answers[i]!);
      expect(container.textContent).toContain('Correct!');
      await act(async () => {
        advanceBtn().click();
      });
      await flushPromises(4);
    }

    const quadNode = latestAtlas.activeGraph.nodes.find(
      (n) => n.id === 'factoring_quadratics',
    )!;
    expect(quadNode.status).toBe('VISITED');
    expect(quadNode.proficiency.score).toBeLessThanOrEqual(NON_CAUSAL_SCORE_CAP);
    expect(quadNode.proficiency.hasCausalExplanation).toBe(false);
    expect(quadNode.proficiency.practiceFluency?.drillPassed).toBe(true);

    const sessions = await store.listSessionsForNode(
      latestAtlas.activeProfile.profileId,
      latestAtlas.activeGraph.id,
      'factoring_quadratics',
    );
    expect(sessions[0]?.format).toBe('drill');
    expect(sessions[0]?.practiceSummary?.accuracy).toBe(1);

    // Manually pin per-space rigor to advanced + locked while profile tone stays unchanged
    const originalAudience = latestAtlas.activeProfile.audienceLevel;
    await act(async () => {
      await latestAtlas.updateActiveGraphRigor({
        rigorLevel: 'advanced',
        adaptiveRigor: false,
      });
    });
    await flushPromises(2);

    expect(latestAtlas.activeSpaceRigor).toBe('advanced');
    expect(latestAtlas.activeSpaceAdaptiveRigor).toBe(false);
    expect(latestAtlas.activeProfile.audienceLevel).toBe(originalAudience);
    expect(latestAtlas.selectedSessionContext?.pedagogicalConstraints.rigorLevel).toBe(
      'advanced',
    );
  });

  it('graduates adaptive rigor after 2 deep Socratic sessions, shows RigorShiftBanner lock control, and invalidates cached primers on rigor change', async () => {
    const store = createAtlasStore({ forceMemory: true });
    let latestAtlas!: ReturnType<typeof useAtlasState>;

    await act(async () => {
      root.render(
        <MockSessionHarness
          store={store}
          onExpose={(api) => {
            latestAtlas = api;
          }}
        />,
      );
    });
    await flushPromises(4);

    // ml_ai_atlas defaults to adult_expert -> 'advanced' (L4)
    expect(latestAtlas.activeSpaceRigor).toBe('advanced');

    // Open & cache PrimerDrawer at L4
    await act(async () => {
      latestAtlas.openPrimerForNode('self_attention_transformers');
    });
    await flushPromises(8);
    const cachedAtL4 = await store.getPrimerForNode(
      latestAtlas.activeProfile.profileId,
      latestAtlas.activeGraph.id,
      'self_attention_transformers',
    );
    expect(cachedAtL4?.rigorLevel).toBe('advanced');
    await act(async () => {
      latestAtlas.closePrimer();
    });
    await flushPromises(2);

    // Complete 2 consecutive quality-4 Socratic sessions with causal reasoning -> graduate L4 -> L5
    const causalTranscript = [
      {
        role: 'user' as const,
        content:
          'Because dot-product variance scales linearly with d_k, dividing by sqrt(d_k) prevents softmax saturation and vanishing gradients.',
        timestamp: '2026-12-10T12:00:00Z',
      },
    ];
    for (let i = 1; i <= 2; i += 1) {
      await act(async () => {
        await latestAtlas.applySessionEvaluation({
          diff: {
            targetNodeId: 'self_attention_transformers',
            reasoningQuality: 4,
            demonstratedCausalReasoning: true,
            usedMultipleChoiceOnly: false,
            evidenceSummary: `Deep causal explanation ${i}`,
            misconceptionsDetected: [],
            resolvedMisconceptions: [],
            proposedAdjacentNodes: [],
          },
          messages: causalTranscript,
          mode: 'SCAFFOLD',
          format: 'socratic',
          providerId: 'mock',
          now: new Date(Date.parse('2026-12-10T12:00:00Z') + i * 60_000),
        });
      });
      await flushPromises(3);
    }

    expect(latestAtlas.activeSpaceRigor).toBe('specialist');
    expect(latestAtlas.lastRigorShift?.direction).toBe('graduated');
    expect(container.textContent).toContain('Graduated to Specialist (L5)');

    // Click "Lock at L5" on RigorShiftBanner
    const lockBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      (b.textContent ?? '').includes('Lock at L5'),
    );
    expect(lockBtn).toBeDefined();
    await act(async () => {
      lockBtn!.click();
    });
    await flushPromises(3);
    expect(latestAtlas.activeSpaceAdaptiveRigor).toBe(false);
    expect(latestAtlas.lastRigorShift).toBeNull();

    // Open RigorControlBadge popover and switch manually to Foundations (L1)
    const badgeBtn = container.querySelector(
      'button[aria-label^="Space rigor level:"]',
    ) as HTMLButtonElement;
    await act(async () => {
      badgeBtn.click();
    });
    await flushPromises(2);
    const foundationsOption = Array.from(
      container.querySelectorAll('button[role="menuitemradio"]'),
    ).find((b) => (b.textContent ?? '').includes('Foundations')) as HTMLButtonElement;
    await act(async () => {
      foundationsOption.click();
    });
    await flushPromises(3);
    expect(latestAtlas.activeSpaceRigor).toBe('foundations');

    // Re-opening PrimerDrawer should regenerate at L1 rather than serving the stale L4 cache
    await act(async () => {
      latestAtlas.openPrimerForNode('self_attention_transformers');
    });
    await flushPromises(8);
    const regeneratedAtL1 = await store.getPrimerForNode(
      latestAtlas.activeProfile.profileId,
      latestAtlas.activeGraph.id,
      'self_attention_transformers',
    );
    expect(regeneratedAtL1?.rigorLevel).toBe('foundations');
  });

  it('cues the learner to pick a practice mode with the Mastery Gate reminder before starting any session stream', async () => {
    const store = createAtlasStore({ forceMemory: true });
    let latestAtlas!: ReturnType<typeof useAtlasState>;

    await act(async () => {
      root.render(
        <MockSessionHarness
          store={store}
          defaultChallengeFormat={null}
          onExpose={(api) => {
            latestAtlas = api;
          }}
        />,
      );
    });
    await flushPromises(4);

    // Open a decayed REVIEW node without an initialFormat -> Mode Picker appears, NO Socratic textarea/stream yet
    await act(async () => {
      latestAtlas.openChallengeForNode('bayesian_inference');
    });
    await flushPromises(4);

    expect(container.querySelector('[aria-label="Choose practice mode"]')).not.toBeNull();
    expect(container.textContent).toContain('Only Socratic Challenge unlocks Mastery (80%+)');
    expect(container.textContent).toContain('Multiple Choice (MCQ)');
    expect(container.textContent).toContain('Free-Form Drill');
    expect(container.querySelector('textarea')).toBeNull();

    // Clicking the Socratic Challenge card launches the Socratic tutor stream
    const socraticCard = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Socratic Challenge'),
    )!;
    expect(socraticCard).toBeDefined();
    await act(async () => {
      socraticCard.click();
    });
    await flushPromises(4);

    expect(container.querySelector('[aria-label="Choose practice mode"]')).toBeNull();
    expect(container.querySelector('textarea')).not.toBeNull();

    // Opening a different node resets cleanly back to the Mode Picker, where MCQ launches directly
    await act(async () => {
      latestAtlas.openChallengeForNode('self_attention_transformers');
    });
    await flushPromises(4);

    expect(container.querySelector('[aria-label="Choose practice mode"]')).not.toBeNull();
    const mcqCard = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Multiple Choice (MCQ)'),
    )!;
    await act(async () => {
      mcqCard.click();
    });
    await flushPromises(6);

    expect(container.querySelector('[aria-label="Multiple choice options"]')).not.toBeNull();
  });
});
