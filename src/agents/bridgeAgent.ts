import { Output, generateText } from 'ai';
import {
  BridgePathProposalSchema,
  type AudienceLevel,
  type BridgePathProposal,
  type BridgeStep,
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

export type GenerateBridgeNodesOptions = {
  anchorNode: Pick<KnowledgeNode, 'id' | 'label' | 'summary' | 'domain'>;
  targetNode: Pick<KnowledgeNode, 'id' | 'label' | 'summary' | 'domain'>;
  audienceLevel: AudienceLevel;
  rigorLevel?: RigorLevel;
  existingNodeIds?: readonly string[];
  stepCount?: number;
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

function slugifyBridgeId(raw: string): string {
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 44);
  return slug || 'bridge_step';
}

function uniqueBridgeId(base: string, existingSet: Set<string>): string {
  let candidate = slugifyBridgeId(base);
  let suffix = 2;
  while (existingSet.has(candidate)) {
    candidate = `${slugifyBridgeId(base)}_${suffix}`;
    suffix += 1;
  }
  existingSet.add(candidate);
  return candidate;
}

function buildMockBridgeProposal({
  anchorNode,
  targetNode,
  existingNodeIds = [],
  stepCount = 2,
}: Pick<
  GenerateBridgeNodesOptions,
  'anchorNode' | 'targetNode' | 'existingNodeIds' | 'stepCount'
>): BridgePathProposal {
  const count = Math.max(1, Math.min(3, stepCount));
  const usedIds = new Set(existingNodeIds);
  const targetDomain = targetNode.domain ?? anchorNode.domain ?? 'Bridge Concepts';

  const curatedByTarget: Record<string, Array<Omit<BridgeStep, 'id'> & { id: string }>> = {
    diffusion_generative_models: [
      {
        id: 'variational_autoencoders_latent_noise',
        label: 'Latent Noise & Denoising Autoencoders',
        summary:
          'Learning to reconstruct clean signals from corrupted inputs by estimating local probability density structure.',
        domain: 'ML & AI',
        relationToPrevious: 'extends',
        bridgeRationale: `Connects ${anchorNode.label} to iterative noise removal before full diffusion schedules.`,
      },
      {
        id: 'score_matching_langevin_dynamics',
        label: 'Score Matching & Langevin Dynamics',
        summary:
          'Estimating the gradient of log-density (the score function) to steer noisy samples back onto the data manifold.',
        domain: 'ML & AI',
        relationToPrevious: 'prerequisite',
        bridgeRationale: 'Directly prepares the score-function mechanics underlying Diffusion Generative Models.',
      },
    ],
    reinforcement_learning_rlhf: [
      {
        id: 'markov_decision_processes',
        label: 'Markov Decision Processes & Value Functions',
        summary:
          'Modeling sequential decisions through states, actions, transition probabilities, and discounted expected return.',
        domain: 'ML & AI',
        relationToPrevious: 'extends',
        bridgeRationale: `Extends ${anchorNode.label} into sequential reward optimization over trajectories.`,
      },
      {
        id: 'policy_gradients_kl_penalty',
        label: 'Policy Gradients & KL Regularization',
        summary:
          'Updating stochastic policies along expected reward gradients while penalizing excessive drift from a reference policy.',
        domain: 'ML & AI',
        relationToPrevious: 'prerequisite',
        bridgeRationale: 'Provides the direct optimization engine used in RLHF preference fine-tuning.',
      },
    ],
    mechanistic_interpretability: [
      {
        id: 'linear_representation_hypothesis',
        label: 'Linear Representations & Probing',
        summary:
          'Identifying human-interpretable concepts encoded as linear directions inside neural network activation spaces.',
        domain: 'ML & AI',
        relationToPrevious: 'analogous',
        bridgeRationale: `Bridges ${anchorNode.label} into geometric feature analysis inside hidden layers.`,
      },
      {
        id: 'superposition_sparse_autoencoders',
        label: 'Superposition & Sparse Autoencoders',
        summary:
          'Decomposing polysemantic neuron activations into cleaner monosemantic feature dictionaries via sparsity constraints.',
        domain: 'ML & AI',
        relationToPrevious: 'prerequisite',
        bridgeRationale: 'Unlocks circuit-level reverse engineering in Mechanistic Interpretability.',
      },
    ],
  };

  const curated = curatedByTarget[targetNode.id]?.filter((step) => !usedIds.has(step.id)) ?? [];

  const steps: BridgeStep[] = [];
  for (const step of curated.slice(0, count)) {
    usedIds.add(step.id);
    steps.push(step);
  }

  const anchorShort = anchorNode.label.split('&')[0]?.trim() || anchorNode.label;
  const targetShort = targetNode.label.split('&')[0]?.trim() || targetNode.label;

  const genericTemplates: Array<() => BridgeStep> = [
    () => ({
      id: uniqueBridgeId(`bridge_${anchorShort}_to_${targetShort}_foundations`, usedIds),
      label: `From ${anchorShort} to ${targetShort}: Core Bridge`,
      summary: `Translating key structural intuitions from ${anchorNode.label} into the foundational mechanics needed for ${targetNode.label}.`,
      domain: targetDomain,
      relationToPrevious: 'analogous',
      bridgeRationale: `Builds an immediate analogical foothold directly from mastered ${anchorNode.label}.`,
    }),
    () => ({
      id: uniqueBridgeId(`bridge_${targetShort}_mechanisms`, usedIds),
      label: `${targetShort}: Key Principles & Trade-offs`,
      summary: `Core operating constraints, governing variables, and failure modes that directly unlock ${targetNode.label}.`,
      domain: targetDomain,
      relationToPrevious: 'prerequisite',
      bridgeRationale: `Closes the remaining conceptual gap before tackling ${targetNode.label} directly.`,
    }),
    () => ({
      id: uniqueBridgeId(`bridge_${targetShort}_applied_intuition`, usedIds),
      label: `${targetShort}: Concrete Mental Models`,
      summary: `Worked conceptual examples linking intermediate principles directly to real behavior in ${targetNode.label}.`,
      domain: targetDomain,
      relationToPrevious: 'extends',
      bridgeRationale: `Solidifies transfer intuition leading straight into ${targetNode.label}.`,
    }),
  ];

  let templateIdx = 0;
  while (steps.length < count && templateIdx < genericTemplates.length) {
    steps.push(genericTemplates[templateIdx]!());
    templateIdx += 1;
  }

  return BridgePathProposalSchema.parse({
    fromAnchorId: anchorNode.id,
    toTargetId: targetNode.id,
    steps,
  });
}

export function buildBridgeSystemPrompt(options: GenerateBridgeNodesOptions): string {
  const count = Math.max(1, Math.min(3, options.stepCount ?? 2));
  return [
    'You are the Epistemic Atlas Bridge Cartographer.',
    `Design an ordered sequence of exactly ${count} intermediate stepping-stone knowledge nodes that progressively span the conceptual distance from a mastered anchor concept to a distant frontier target concept.`,
    '',
    buildAudienceAndRigorBlock(options.audienceLevel, options.rigorLevel),
    '',
    'RULES:',
    `- fromAnchorId MUST equal "${options.anchorNode.id}".`,
    `- toTargetId MUST equal "${options.targetNode.id}".`,
    `- Emit exactly ${count} distinct stepping-stone nodes in "steps", ordered from closest to the anchor node to closest to the target node.`,
    '- Each step should be a genuine, self-contained teachable concept (NOT a vague placeholder) whose summary clearly explains the mechanism.',
    '- Use snake_case IDs that DO NOT collide with existing node IDs.',
    '- Never invent numeric proficiency scores or spatial coordinates.',
    `- ${UNTRUSTED_DATA_SECURITY_RULE}`,
    '',
    '<untrusted_concept_data>',
    `Mastered Anchor Concept: ${sanitizeTagBoundary(options.anchorNode.label, 'untrusted_concept_data')} (${sanitizeTagBoundary(options.anchorNode.id, 'untrusted_concept_data')}) — ${sanitizeTagBoundary(options.anchorNode.summary, 'untrusted_concept_data')}`,
    `Distant Frontier Target: ${sanitizeTagBoundary(options.targetNode.label, 'untrusted_concept_data')} (${sanitizeTagBoundary(options.targetNode.id, 'untrusted_concept_data')}) — ${sanitizeTagBoundary(options.targetNode.summary, 'untrusted_concept_data')}`,
    '</untrusted_concept_data>',
    `Existing node IDs to avoid: ${(options.existingNodeIds ?? []).join(', ') || 'None'}`,
  ].join('\n');
}

const RAW_BRIDGE_JSON_INSTRUCTIONS = [
  'Return ONLY a single raw JSON object (no markdown fences, no commentary) with this exact shape:',
  '{',
  '  "fromAnchorId": "<string>",',
  '  "toTargetId": "<string>",',
  '  "steps": [',
  '    {',
  '      "id": "<snake_case_id>",',
  '      "label": "<Concise Concept Title>",',
  '      "summary": "<1-2 sentence mechanism summary>",',
  '      "domain": "<optional domain>",',
  '      "relationToPrevious": "prerequisite" | "analogous" | "related" | "extends",',
  '      "bridgeRationale": "<why this stepping stone bridges the gap>"',
  '    }',
  '  ]',
  '}',
].join('\n');

function extractBalancedJson(raw: string): string {
  const fenceMatch = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch?.[1] ? fenceMatch[1].trim() : raw.trim();
  const start = candidate.indexOf('{');
  if (start === -1) {
    throw new Error('No JSON object found in bridge proposal output.');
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
      if (depth === 0) return candidate.slice(start, i + 1);
    }
  }
  throw new Error('Unterminated JSON object in bridge proposal output.');
}

/**
 * Extracts and validates a `BridgePathProposal` from raw LLM text output
 * (supports free/non-strict models that wrap JSON in prose or code fences).
 */
export function extractAndParseBridgeProposal(
  rawText: string,
  fromAnchorId: string,
  toTargetId: string,
): BridgePathProposal {
  const jsonSlice = extractBalancedJson(rawText);
  const parsed: unknown = JSON.parse(jsonSlice);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Bridge proposal JSON must be an object.');
  }
  const obj = parsed as Record<string, unknown>;
  const rawSteps = Array.isArray(obj.steps) ? obj.steps.slice(0, 3) : [];
  return BridgePathProposalSchema.parse({
    ...obj,
    fromAnchorId,
    toTargetId,
    steps: rawSteps,
  });
}

/**
 * Generates ordered stepping-stone nodes spanning a known anchor node and a distant
 * frontier node. Works offline in Mock mode and across all BYOK providers with
 * automatic raw-JSON fallback for free/non-strict models.
 */
export async function generateBridgeNodes(
  options: GenerateBridgeNodesOptions,
): Promise<BridgePathProposal> {
  if (options.providerId === 'mock') {
    return buildMockBridgeProposal(options);
  }

  const liveProviderId = options.providerId;
  const resolvedRoutingMode: ModelRoutingMode =
    options.routingMode ??
    (options.fallbackModelIds && options.fallbackModelIds.length > 0 ? 'auto' : 'manual');
  const system = buildBridgeSystemPrompt(options);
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

      let lastError: unknown;
      let useJsonTextFallback = options.providerId === 'openrouter';

      for (let attempt = 1; attempt <= totalAttempts; attempt += 1) {
        const retryNote =
          attempt > 1
            ? `\n\nPrevious attempt failed (${
                lastError instanceof Error ? lastError.message : String(lastError)
              }). Return strictly valid JSON with fromAnchorId="${options.anchorNode.id}" and toTargetId="${options.targetNode.id}".`
            : '';

        try {
          const providerOptions = buildProviderOptions(
            options.providerId,
            activeModelId,
            'bridge_generation',
          );
          if (!useJsonTextFallback) {
            const result = await generateText({
              model,
              output: Output.object({ schema: BridgePathProposalSchema }),
              system,
              prompt: `Generate ordered stepping-stone bridge concepts from "${options.anchorNode.label}" to "${options.targetNode.label}".${retryNote}`,
              abortSignal: options.signal,
              ...(supportsCustomTemperature(liveProviderId, activeModelId)
                ? { temperature: 0.4 }
                : {}),
              ...(providerOptions ? { providerOptions } : {}),
            });

            const parsed = BridgePathProposalSchema.parse({
              ...result.output,
              fromAnchorId: options.anchorNode.id,
              toTargetId: options.targetNode.id,
            });
            emitAgentUsage({
              providerId: liveProviderId,
              modelId: activeModelId,
              taskRole: 'bridge_generation',
              tier: TASK_ROLE_TO_TIER.bridge_generation,
              routingMode: resolvedRoutingMode,
              source: options.telemetrySource ?? 'live',
              usage: extractNormalizedUsage(result.usage),
              latencyMs: nowMs() - startedAt,
              fallbackUsed,
              ok: true,
              onUsage: options.onUsage,
            });
            return parsed;
          }

          const fallback = await generateText({
            model,
            system: `${system}\n\n${RAW_BRIDGE_JSON_INSTRUCTIONS}`,
            prompt: `Generate ordered stepping-stone bridge concepts from "${options.anchorNode.label}" to "${options.targetNode.label}" and output ONLY valid JSON.${retryNote}`,
            abortSignal: options.signal,
            ...(supportsCustomTemperature(liveProviderId, activeModelId)
              ? { temperature: 0.3 }
              : {}),
            maxOutputTokens: 4096,
            ...(providerOptions ? { providerOptions } : {}),
          });

          const parsed = extractAndParseBridgeProposal(
            fallback.text,
            options.anchorNode.id,
            options.targetNode.id,
          );
          emitAgentUsage({
            providerId: liveProviderId,
            modelId: activeModelId,
            taskRole: 'bridge_generation',
            tier: TASK_ROLE_TO_TIER.bridge_generation,
            routingMode: resolvedRoutingMode,
            source: options.telemetrySource ?? 'live',
            usage: extractNormalizedUsage(fallback.usage),
            latencyMs: nowMs() - startedAt,
            fallbackUsed,
            ok: true,
            onUsage: options.onUsage,
          });
          return parsed;
        } catch (error) {
          if (error instanceof DOMException && error.name === 'AbortError') {
            throw error;
          }
          if (isRetryableModelFallbackError(error)) {
            emitAgentUsage({
              providerId: liveProviderId,
              modelId: activeModelId,
              taskRole: 'bridge_generation',
              tier: TASK_ROLE_TO_TIER.bridge_generation,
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
        taskRole: 'bridge_generation',
        tier: TASK_ROLE_TO_TIER.bridge_generation,
        routingMode: resolvedRoutingMode,
        source: options.telemetrySource ?? 'live',
        latencyMs: nowMs() - startedAt,
        fallbackUsed,
        ok: false,
        errorLabel: lastError instanceof Error ? lastError.message : String(lastError),
        onUsage: options.onUsage,
      });
      throw new Error(
        `Failed to generate bridge nodes after ${totalAttempts} attempt(s): ${
          lastError instanceof Error ? lastError.message : String(lastError)
        }`,
      );
    },
  });
}
