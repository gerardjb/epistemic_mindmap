import { Output, generateText } from 'ai';
import {
  CURRENT_SCHEMA_VERSION,
  CartridgeGenerationRequestSchema,
  EdgeRelationSchema,
  GeneratedCartridgeDraftSchema,
  GraphSchema,
  sanitizePrerequisiteEdges,
  type AudienceLevel,
  type CartridgeGenerationRequest,
  type EdgeRelation,
  type GeneratedCartridgeDraft,
  type KnowledgeEdge,
  type KnowledgeGraph,
  type KnowledgeNode,
  type LlmUsageEvent,
  type ModelRoutingMode,
  type ProviderId,
  type RigorLevel,
  type TelemetrySource,
} from '../schema';
import {
  UNTRUSTED_DATA_SECURITY_RULE,
  buildAudienceAndRigorBlock,
  sanitizeTagBoundary,
} from './prompts';
import { buildProviderOptions, createLanguageModel, supportsCustomTemperature } from './provider';
import { TASK_ROLE_TO_TIER, isRetryableModelFallbackError, withModelFallback } from './router';
import { emitAgentUsage, extractNormalizedUsage, nowMs } from './telemetry';

export type GenerateKnowledgeCartridgeOptions = {
  topic: string;
  focusContext?: string;
  audienceLevel: AudienceLevel;
  rigorLevel?: RigorLevel;
  nodeCount?: number;
  providerId: ProviderId;
  modelId?: string;
  fallbackModelIds?: readonly string[];
  routingMode?: ModelRoutingMode;
  telemetrySource?: TelemetrySource;
  onUsage?: (event: LlmUsageEvent) => void;
  apiKey?: string | null;
  signal?: AbortSignal;
  maxRetries?: number;
};

function slugifyId(raw: string, fallback = 'concept'): string {
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return slug || fallback;
}

function normalizeEdgeRelation(raw: unknown): EdgeRelation {
  if (typeof raw === 'string') {
    const lower = raw.trim().toLowerCase();
    const direct = EdgeRelationSchema.safeParse(lower);
    if (direct.success) return direct.data;
    if (lower.includes('prereq') || lower.includes('found') || lower.includes('depend')) {
      return 'prerequisite';
    }
    if (lower.includes('analog') || lower.includes('similar') || lower.includes('parallel')) {
      return 'analogous';
    }
    if (lower.includes('extend') || lower.includes('build') || lower.includes('advanc')) {
      return 'extends';
    }
  }
  return 'related';
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractBalancedJson(raw: string): string {
  const cleaned = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch?.[1] ? fenceMatch[1].trim() : cleaned;
  const start = candidate.indexOf('{');
  if (start === -1) {
    throw new Error('No JSON object found in knowledge space output.');
  }

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < candidate.length; i += 1) {
    const ch = candidate[i]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return candidate.slice(start, i + 1).replace(/,\s*([}\]])/g, '$1');
      }
    }
  }

  throw new Error('Unterminated JSON object in knowledge space output.');
}

/**
 * Extracts and validates a `GeneratedCartridgeDraft` from raw LLM text output,
 * tolerating markdown fences, trailing commas, `from`/`to` edge aliases, and non-strict synonyms.
 */
export function extractAndParseCartridgeDraft(rawText: string): GeneratedCartridgeDraft {
  const jsonSlice = extractBalancedJson(rawText);
  const parsed: unknown = JSON.parse(jsonSlice);
  if (!isPlainRecord(parsed)) {
    throw new Error('Generated knowledge space JSON must be an object.');
  }

  const rawNodes = Array.isArray(parsed.nodes) ? parsed.nodes : [];
  const normalizedNodes = rawNodes
    .map((item, idx) => {
      if (!isPlainRecord(item)) return null;
      const label = String(item.label ?? item.title ?? item.name ?? '').trim();
      const summary = String(item.summary ?? item.description ?? '').trim();
      const rawId = String(item.id ?? label ?? `concept_${idx + 1}`).trim();
      const domain =
        typeof item.domain === 'string' && item.domain.trim()
          ? item.domain.trim().slice(0, 64)
          : undefined;
      if (!label || !summary) return null;
      return {
        id: slugifyId(rawId, `concept_${idx + 1}`),
        label: label.slice(0, 120),
        summary: summary.slice(0, 400),
        ...(domain ? { domain } : {}),
      };
    })
    .filter((n): n is NonNullable<typeof n> => Boolean(n))
    .slice(0, 20);

  const rawEdges = Array.isArray(parsed.edges) ? parsed.edges : [];
  const normalizedEdges = rawEdges
    .map((item) => {
      if (!isPlainRecord(item)) return null;
      const source = String(item.source ?? item.from ?? '').trim();
      const target = String(item.target ?? item.to ?? '').trim();
      if (!source || !target) return null;
      const rawWeight =
        typeof item.weight === 'number'
          ? item.weight
          : typeof item.weight === 'string'
            ? Number(item.weight)
            : 0.72;
      const weight = Number.isFinite(rawWeight)
        ? Math.max(0.1, Math.min(1, Number(rawWeight.toFixed(2))))
        : 0.72;
      return {
        source: slugifyId(source),
        target: slugifyId(target),
        relation: normalizeEdgeRelation(item.relation ?? item.type),
        weight,
      };
    })
    .filter((e): e is NonNullable<typeof e> => Boolean(e))
    .slice(0, 60);

  return GeneratedCartridgeDraftSchema.parse({
    ...(typeof parsed.id === 'string' && parsed.id.trim() ? { id: slugifyId(parsed.id) } : {}),
    title: String(parsed.title ?? 'New Knowledge Space').trim().slice(0, 120) || 'New Knowledge Space',
    description: typeof parsed.description === 'string' ? parsed.description.trim().slice(0, 500) : '',
    nodes: normalizedNodes,
    edges: normalizedEdges,
  });
}

/**
 * Deterministically converts an LLM-generated `GeneratedCartridgeDraft` into a strictly
 * validated, 100% naive (`UNVISITED`, 0 mastery, zero embeddings) `KnowledgeGraph`.
 * Deduplicates IDs, strips self-loops/dangling edges, and guarantees graph connectivity.
 */
export function materializeNaiveKnowledgeGraph(
  draft: GeneratedCartridgeDraft,
  audienceLevel: AudienceLevel,
  fallbackTopic: string,
  rigorLevel?: RigorLevel,
): KnowledgeGraph {
  const idMap = new Map<string, string>();
  const usedIds = new Set<string>();
  const nodes: KnowledgeNode[] = [];

  for (const rawNode of draft.nodes) {
    const baseSlug = slugifyId(rawNode.id || rawNode.label, 'concept');
    let finalId = baseSlug;
    let suffix = 2;
    while (usedIds.has(finalId)) {
      finalId = `${baseSlug}_${suffix}`;
      suffix += 1;
    }
    usedIds.add(finalId);
    idMap.set(rawNode.id, finalId);
    idMap.set(baseSlug, finalId);

    nodes.push({
      id: finalId,
      label: rawNode.label.trim(),
      summary: rawNode.summary.trim(),
      ...(rawNode.domain?.trim() ? { domain: rawNode.domain.trim() } : {}),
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
  }

  const edges: KnowledgeEdge[] = [];
  const edgeKeys = new Set<string>();

  const tryAddEdge = (source: string, target: string, relation: EdgeRelation, weight: number) => {
    if (!usedIds.has(source) || !usedIds.has(target) || source === target) return;
    const key = source < target ? `${source}::${target}` : `${target}::${source}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push({
      source,
      target,
      relation,
      weight: Math.max(0.1, Math.min(1, Number(weight.toFixed(2)))),
    });
  };

  for (const edge of draft.edges) {
    const src = idMap.get(edge.source) ?? idMap.get(slugifyId(edge.source));
    const tgt = idMap.get(edge.target) ?? idMap.get(slugifyId(edge.target));
    if (src && tgt) {
      tryAddEdge(src, tgt, edge.relation, edge.weight);
    }
  }

  // Ensure no isolated orphan nodes remain if the model omitted some edges
  const degree = new Map<string, number>();
  for (const n of nodes) degree.set(n.id, 0);
  for (const e of edges) {
    degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
    degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
  }
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i]!;
    if ((degree.get(node.id) ?? 0) === 0 && nodes.length > 1) {
      const neighbor = nodes[i === 0 ? 1 : i - 1]!;
      tryAddEdge(neighbor.id, node.id, 'related', 0.68);
      degree.set(node.id, 1);
      degree.set(neighbor.id, (degree.get(neighbor.id) ?? 0) + 1);
    }
  }

  const { edges: dagEdges } = sanitizePrerequisiteEdges(edges);
  const graphId = slugifyId(draft.id || draft.title || fallbackTopic, 'custom_atlas');

  return GraphSchema.parse({
    schemaVersion: CURRENT_SCHEMA_VERSION,
    id: graphId,
    title: draft.title.trim() || fallbackTopic.trim(),
    description:
      draft.description.trim() ||
      `Custom naive learning space curated for exploring ${fallbackTopic.trim()}.`,
    defaultAudienceLevel: audienceLevel,
    ...(rigorLevel ? { rigorLevel } : {}),
    nodes,
    edges: dagEdges,
  });
}

function buildMockCartridgeDraft(request: CartridgeGenerationRequest): GeneratedCartridgeDraft {
  const topic = request.topic.trim();
  const focusNote = request.focusContext?.trim();
  const count = Math.max(4, Math.min(16, request.nodeCount));
  const prefix = slugifyId(topic, 'topic').slice(0, 22);

  const templates: Array<{
    suffix: string;
    label: string;
    summary: string;
    domain: string;
  }> = [
    {
      suffix: 'origins_context',
      label: `${topic}: Origins & Landscape`,
      summary: `Foundational historical roots, vocabulary, and framing questions that orient any newcomer to ${topic}.`,
      domain: 'Foundations',
    },
    {
      suffix: 'core_principles',
      label: `${topic}: Core Principles`,
      summary: `The governing rules, constraints, and primary causal mechanisms that explain how ${topic} behaves.`,
      domain: 'Foundations',
    },
    {
      suffix: 'key_components',
      label: `${topic}: Building Blocks & Structure`,
      summary: `How the main parts of ${topic} fit together and depend on one another in practice.`,
      domain: 'Core Mechanics',
    },
    {
      suffix: 'driving_forces',
      label: `${topic}: Trade-offs & Tension`,
      summary: `Competing pressures, constraints, and feedback loops that shape decisions and evolution in ${topic}.`,
      domain: 'Core Mechanics',
    },
    {
      suffix: 'landmark_examples',
      label: `${topic}: Landmark Cases & Examples`,
      summary: `Concrete, high-signal real-world cases illustrating the core patterns of ${topic} in action.`,
      domain: 'Applied Practice',
    },
    {
      suffix: 'methods_tools',
      label: `${topic}: Methods, Craft & Techniques`,
      summary: `How practitioners observe, analyze, build, or participate effectively within ${topic}.`,
      domain: 'Applied Practice',
    },
    {
      suffix: 'common_misconceptions',
      label: `${topic}: Pitfalls & Failure Modes`,
      summary: `Frequent myths, edge cases, and subtle traps that distinguish surface familiarity from genuine mastery in ${topic}.`,
      domain: 'Critical Thinking',
    },
    {
      suffix: 'regional_variations',
      label: `${topic}: Diversity & Context Shifts`,
      summary: `How ${topic} adapts across regions, eras, scales, or environments—and which principles remain invariant.`,
      domain: 'Context & Variation',
    },
    {
      suffix: 'cultural_human_impact',
      label: `${topic}: Human & Social Dimension`,
      summary: `Everyday lived experience, community norms, and broader cultural significance connected to ${topic}.`,
      domain: 'Context & Variation',
    },
    {
      suffix: 'cross_domain_bridges',
      label: `${topic}: Connections to Adjacent Fields`,
      summary: `How insights from ${topic} reinforce or borrow from neighboring disciplines and mental models.`,
      domain: 'Synthesis',
    },
    {
      suffix: 'modern_debates',
      label: `${topic}: Contemporary Debates`,
      summary: `Open questions, modern transformations, and competing viewpoints actively reshaping ${topic} today.`,
      domain: 'Frontiers',
    },
    {
      suffix: 'frontier_synthesis',
      label: `${topic}: Deep Synthesis & Transfer`,
      summary: `Combining foundational mechanics and real-world nuance to reason confidently about novel scenarios in ${topic}.`,
      domain: 'Frontiers',
    },
    {
      suffix: 'historical_turning_points',
      label: `${topic}: Major Turning Points`,
      summary: `Key inflection moments where new ideas, events, or breakthroughs fundamentally redirected ${topic}.`,
      domain: 'Foundations',
    },
    {
      suffix: 'measurement_evaluation',
      label: `${topic}: Evidence & Signals of Quality`,
      summary: `What concrete evidence or sensory cues tell an experienced observer whether something in ${topic} works well.`,
      domain: 'Critical Thinking',
    },
    {
      suffix: 'everyday_entry_points',
      label: `${topic}: First-Hand Exploration Guide`,
      summary: `Practical ways to experience, taste, test, or investigate ${topic} directly in the real world.`,
      domain: 'Applied Practice',
    },
    {
      suffix: 'long_horizon_outlook',
      label: `${topic}: Future Trajectories`,
      summary: `Emerging pressures and long-term trends likely to define the next chapter of ${topic}.`,
      domain: 'Frontiers',
    },
  ];

  const chosen = templates.slice(0, count).map((tpl) => ({
    id: `${prefix}_${tpl.suffix}`,
    label: tpl.label,
    summary: focusNote && tpl.suffix === 'origins_context'
      ? `${tpl.summary} Tailored focus: ${focusNote}.`
      : tpl.summary,
    domain: tpl.domain,
  }));

  // Guarantee 2–3 zero-in-degree entry roots (chosen[0], chosen[1], and chosen[7] when present)
  // with strictly acyclic, non-transitive prerequisite edges.
  const edges: GeneratedCartridgeDraft['edges'] = [];
  if (chosen.length >= 3) {
    edges.push({ source: chosen[0]!.id, target: chosen[2]!.id, relation: 'prerequisite', weight: 0.82 });
  }
  if (chosen.length >= 4) {
    edges.push({ source: chosen[1]!.id, target: chosen[3]!.id, relation: 'prerequisite', weight: 0.8 });
  }
  if (chosen.length >= 5) {
    edges.push({ source: chosen[2]!.id, target: chosen[4]!.id, relation: 'prerequisite', weight: 0.78 });
  }

  for (let i = 0; i < chosen.length - 1; i += 1) {
    const src = chosen[i]!.id;
    const tgt = chosen[i + 1]!.id;
    if (edges.some((e) => (e.source === src && e.target === tgt) || (e.source === tgt && e.target === src))) {
      continue;
    }
    edges.push({
      source: src,
      target: tgt,
      relation: i % 3 === 0 ? 'extends' : i % 2 === 0 ? 'analogous' : 'related',
      weight: 0.74,
    });
  }
  // Add a few cross-links so the force-directed map has organic cluster structure
  if (chosen.length >= 6) {
    edges.push({ source: chosen[0]!.id, target: chosen[4]!.id, relation: 'related', weight: 0.68 });
    edges.push({ source: chosen[1]!.id, target: chosen[5]!.id, relation: 'extends', weight: 0.72 });
  }
  if (chosen.length >= 10) {
    edges.push({ source: chosen[7]!.id, target: chosen[9]!.id, relation: 'related', weight: 0.66 });
    edges.push({ source: chosen[4]!.id, target: chosen[8]!.id, relation: 'analogous', weight: 0.7 });
  }

  return GeneratedCartridgeDraftSchema.parse({
    id: `${prefix}_atlas`,
    title: topic,
    description: focusNote
      ? `Naive learning atlas for ${topic} (${focusNote}).`
      : `Naive learning atlas curated for exploring ${topic} from first principles.`,
    nodes: chosen,
    edges,
  });
}

export function buildCartridgeSystemPrompt(request: CartridgeGenerationRequest): string {
  const safeTopic = sanitizeTagBoundary(request.topic, 'untrusted_concept_data');
  const safeFocus = request.focusContext
    ? sanitizeTagBoundary(request.focusContext, 'untrusted_concept_data')
    : null;

  return [
    'You are the Epistemic Atlas Knowledge Space Curator.',
    `Design a cohesive, well-structured starter knowledge graph containing exactly ${request.nodeCount} distinct, genuinely teachable concepts for the learner's chosen topic.`,
    '',
    buildAudienceAndRigorBlock(request.audienceLevel, request.rigorLevel),
    '',
    'CURATION RULES:',
    `- Emit ${request.nodeCount} high-value, concrete concept nodes grouped cleanly into 2–4 natural thematic "domain" tags (e.g., History, Geography, Cuisine, Culture — or Foundations, Mechanics, Applications).`,
    '- Every node must have a concise snake_case "id", a crisp human-readable "label", and a 1–2 sentence "summary" explaining concrete mechanisms, context, or significance.',
    '- Connect concepts with meaningful "edges" (typically 1.3x–1.8x the number of nodes) using relation types "prerequisite" | "analogous" | "related" | "extends" and weights between 0.55 and 0.90.',
    '- STRICT PREREQUISITE EDGE CURATION RULES (4 mandatory invariants):',
    '  1. Mechanism-Blocking Test (Anti-Cosine-Similarity Rule): Emit "prerequisite" ONLY when a learner cannot genuinely grasp the mechanism of "target" without first understanding "source" (e.g., Linear Algebra -> Self-Attention). NEVER tag close semantic siblings as prerequisites—use "analogous" (e.g., L1 <-> L2 Regularization) or "related" (e.g., Tunisian Cuisine <-> Tunisian Architecture) instead.',
    '  2. Explicit Direction: "source" is the foundational prerequisite learned FIRST, and "target" is the dependent concept unlocked AFTER.',
    '  3. Sparsity, Transitive Reduction & Entry Roots: Guarantee 2–3 entry-point roots (nodes with zero incoming "prerequisite" edges) in every new space; omit redundant transitive shortcuts (skip A -> C when A -> B -> C exists); aim for 0–15% prerequisite edges on survey/cultural/history spaces vs. ~25–45% on cumulative technical/STEM domains.',
    '  4. Strict DAG Acyclicity: "prerequisite" edges MUST form a strict directed acyclic graph (never mutual prerequisites or cycles).',
    '- NEVER create self-loop edges (source === target) or edges referencing node IDs not in "nodes".',
    '- NEVER invent proficiency scores, visited statuses, or spatial coordinates—all nodes start unvisited as a naive learning space.',
    `- ${UNTRUSTED_DATA_SECURITY_RULE}`,
    '',
    '<untrusted_concept_data>',
    `Requested Topic: ${safeTopic}`,
    ...(safeFocus ? [`Learner Focus / Goals: ${safeFocus}`] : []),
    '</untrusted_concept_data>',
  ].join('\n');
}

const RAW_CARTRIDGE_JSON_INSTRUCTIONS = [
  'Return ONLY a single raw JSON object (no markdown fences, no commentary) with this exact shape:',
  '{',
  '  "id": "<snake_case_atlas_id>",',
  '  "title": "<Concise Atlas Title>",',
  '  "description": "<1-2 sentence overview of this knowledge space>",',
  '  "nodes": [',
  '    {',
  '      "id": "<snake_case_node_id>",',
  '      "label": "<Concept Title>",',
  '      "summary": "<1-2 sentence mechanism/context summary>",',
  '      "domain": "<Thematic Pillar>"',
  '    }',
  '  ],',
  '  "edges": [',
  '    {',
  '      "source": "<node_id_a>",',
  '      "target": "<node_id_b>",',
  '      "relation": "prerequisite" | "analogous" | "related" | "extends",',
  '      "weight": 0.78',
  '    }',
  '  ]',
  '}',
].join('\n');

/**
 * Generates an on-the-fly, strictly validated naive (`UNVISITED`) KnowledgeGraph cartridge
 * for any user-specified subject. Works offline in Mock mode and across all 4 BYOK providers
 * with automatic single-call JSON extraction on OpenRouter.
 */
export async function generateKnowledgeCartridge(
  options: GenerateKnowledgeCartridgeOptions,
): Promise<KnowledgeGraph> {
  const request = CartridgeGenerationRequestSchema.parse({
    topic: options.topic,
    focusContext: options.focusContext?.trim() || undefined,
    audienceLevel: options.audienceLevel,
    ...(options.rigorLevel ? { rigorLevel: options.rigorLevel } : {}),
    nodeCount: options.nodeCount ?? 12,
  });

  if (options.providerId === 'mock') {
    const mockDraft = buildMockCartridgeDraft(request);
    return materializeNaiveKnowledgeGraph(
      mockDraft,
      request.audienceLevel,
      request.topic,
      request.rigorLevel,
    );
  }

  const liveProviderId = options.providerId;
  const resolvedRoutingMode: ModelRoutingMode =
    options.routingMode ??
    (options.fallbackModelIds && options.fallbackModelIds.length > 0 ? 'auto' : 'manual');
  const system = buildCartridgeSystemPrompt(request);
  const totalAttempts = Math.max(1, (options.maxRetries ?? 2) + 1);

  return withModelFallback({
    primaryModelId: options.modelId,
    fallbackModelIds: options.fallbackModelIds,
    signal: options.signal,
    run: async (activeModelId) => {
      const startedAt = nowMs();
      const fallbackUsed = Boolean(activeModelId && options.modelId && activeModelId !== options.modelId);
      const model = createLanguageModel({
        providerId: liveProviderId,
        modelId: activeModelId,
        apiKey: options.apiKey,
      });

      const providerOptions = buildProviderOptions(
        options.providerId,
        activeModelId,
        'curriculum_design',
      );
      let lastError: unknown;
      let useJsonTextFallback = options.providerId === 'openrouter';

      for (let attempt = 1; attempt <= totalAttempts; attempt += 1) {
        const retryNote =
          attempt > 1
            ? `\n\nPrevious attempt failed (${
                lastError instanceof Error ? lastError.message : String(lastError)
              }). Return strictly valid JSON with ${request.nodeCount} distinct nodes and valid edges.`
            : '';

        try {
          if (!useJsonTextFallback) {
            const result = await generateText({
              model,
              output: Output.object({ schema: GeneratedCartridgeDraftSchema }),
              system,
              prompt: `Curate a ${request.nodeCount}-node starter knowledge space for "${request.topic}".${retryNote}`,
              abortSignal: options.signal,
              ...(supportsCustomTemperature(liveProviderId, activeModelId)
                ? { temperature: 0.45 }
                : {}),
              maxOutputTokens: 4096,
              ...(providerOptions ? { providerOptions } : {}),
            });

            const graph = materializeNaiveKnowledgeGraph(
              result.output,
              request.audienceLevel,
              request.topic,
              request.rigorLevel,
            );
            emitAgentUsage({
              providerId: liveProviderId,
              modelId: activeModelId,
              taskRole: 'curriculum_design',
              tier: TASK_ROLE_TO_TIER.curriculum_design,
              routingMode: resolvedRoutingMode,
              source: options.telemetrySource ?? 'live',
              usage: extractNormalizedUsage(result.usage),
              latencyMs: nowMs() - startedAt,
              fallbackUsed,
              ok: true,
              onUsage: options.onUsage,
            });
            return graph;
          }

          const fallback = await generateText({
            model,
            system: `${system}\n\n${RAW_CARTRIDGE_JSON_INSTRUCTIONS}`,
            prompt: `Curate a ${request.nodeCount}-node starter knowledge space for "${request.topic}" and output ONLY valid JSON.${retryNote}`,
            abortSignal: options.signal,
            ...(supportsCustomTemperature(liveProviderId, activeModelId)
              ? { temperature: 0.35 }
              : {}),
            maxOutputTokens: 4096,
            ...(providerOptions ? { providerOptions } : {}),
          });

          const draft = extractAndParseCartridgeDraft(fallback.text);
          const graph = materializeNaiveKnowledgeGraph(
            draft,
            request.audienceLevel,
            request.topic,
            request.rigorLevel,
          );
          emitAgentUsage({
            providerId: liveProviderId,
            modelId: activeModelId,
            taskRole: 'curriculum_design',
            tier: TASK_ROLE_TO_TIER.curriculum_design,
            routingMode: resolvedRoutingMode,
            source: options.telemetrySource ?? 'live',
            usage: extractNormalizedUsage(fallback.usage),
            latencyMs: nowMs() - startedAt,
            fallbackUsed,
            ok: true,
            onUsage: options.onUsage,
          });
          return graph;
        } catch (error) {
          if (error instanceof DOMException && error.name === 'AbortError') {
            throw error;
          }
          if (isRetryableModelFallbackError(error)) {
            emitAgentUsage({
              providerId: liveProviderId,
              modelId: activeModelId,
              taskRole: 'curriculum_design',
              tier: TASK_ROLE_TO_TIER.curriculum_design,
              routingMode: resolvedRoutingMode,
              source: options.telemetrySource ?? 'live',
              latencyMs: nowMs() - startedAt,
              fallbackUsed,
              ok: false,
              errorLabel: error instanceof Error ? error.message : String(error),
              onUsage: options.onUsage,
            });
            throw error;
          }
          lastError = error;
          useJsonTextFallback = true;
        }
      }

      emitAgentUsage({
        providerId: liveProviderId,
        modelId: activeModelId,
        taskRole: 'curriculum_design',
        tier: TASK_ROLE_TO_TIER.curriculum_design,
        routingMode: resolvedRoutingMode,
        source: options.telemetrySource ?? 'live',
        latencyMs: nowMs() - startedAt,
        fallbackUsed,
        ok: false,
        errorLabel: lastError instanceof Error ? lastError.message : String(lastError),
        onUsage: options.onUsage,
      });
      throw new Error(
        `Failed to generate knowledge space after ${totalAttempts} attempt(s): ${
          lastError instanceof Error ? lastError.message : String(lastError)
        }`,
      );
    },
  });
}
