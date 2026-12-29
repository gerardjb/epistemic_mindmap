import { Output, generateText } from 'ai';
import {
  AudienceLevelSchema,
  RemediationPlanSchema,
  type AudienceLevel,
  type CandidateNode,
  type LlmUsageEvent,
  type ModelRoutingMode,
  type ProviderId,
  type ReasoningQuality,
  type RemediationOrigin,
  type RemediationPlan,
  type SessionContext,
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

export type GenerateRemediationPlanOptions = {
  context: SessionContext;
  origin: RemediationOrigin;
  existingNodeIds?: readonly string[];
  /** Misconceptions detected during a Challenge session (or already on the node). */
  misconceptions?: readonly string[];
  /** Cartographer evidence summary or primer struggle note. */
  evidenceSummary?: string;
  /** Cartographer reasoning quality (challenge origin only). */
  reasoningQuality?: ReasoningQuality;
  /** Optional learner questions asked during an interactive Primer session. */
  learnerQuestions?: readonly string[];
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

export function stepDownAudienceLevel(level: AudienceLevel): AudienceLevel {
  switch (level) {
    case 'adult_expert':
      return 'adult_general';
    case 'adult_general':
      return 'youth_middle_high';
    case 'youth_middle_high':
      return 'child_elementary';
    case 'child_elementary':
      return 'child_elementary';
  }
}

function slugifyId(raw: string, fallback = 'prereq_concept'): string {
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return slug || fallback;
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
    throw new Error('No JSON object found in remediation plan output.');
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

  throw new Error('Unterminated JSON object in remediation plan output.');
}

function normalizeAudienceLevel(raw: unknown, fallback: AudienceLevel): AudienceLevel {
  if (typeof raw === 'string') {
    const parsed = AudienceLevelSchema.safeParse(raw.trim().toLowerCase());
    if (parsed.success) return parsed.data;
  }
  return fallback;
}

/**
 * Extracts and strictly validates a `RemediationPlan` from raw LLM text output,
 * tolerating markdown fences, `<think>` tags, trailing commas, and minor key aliases.
 */
export function extractAndParseRemediationPlan(
  rawText: string,
  targetNodeId: string,
  origin: RemediationOrigin,
  fallbackTargetLabel: string,
  currentAudienceLevel: AudienceLevel,
): RemediationPlan {
  const jsonSlice = extractBalancedJson(rawText);
  const parsed: unknown = JSON.parse(jsonSlice);
  if (!isPlainRecord(parsed)) {
    throw new Error('Remediation plan JSON must be an object.');
  }

  const defaultSteppedDown = stepDownAudienceLevel(currentAudienceLevel);
  const rawPrereqs = Array.isArray(parsed.prerequisiteNodes)
    ? parsed.prerequisiteNodes
    : Array.isArray(parsed.prerequisites)
      ? parsed.prerequisites
      : [];

  const seenIds = new Set<string>([targetNodeId]);
  const normalizedPrereqs: CandidateNode[] = [];
  for (let idx = 0; idx < rawPrereqs.length && normalizedPrereqs.length < 4; idx += 1) {
    const item = rawPrereqs[idx];
    if (!isPlainRecord(item)) continue;
    const label = String(item.label ?? item.title ?? item.name ?? '').trim();
    const summary = String(item.summary ?? item.description ?? '').trim();
    const rationale = String(
      item.rationale ?? item.whyItHelps ?? item.why ?? `Builds essential foundation for ${fallbackTargetLabel}.`,
    ).trim();
    if (!label || !summary) continue;

    const baseId = slugifyId(String(item.id ?? label), `prereq_${idx + 1}`);
    let finalId = baseId;
    let suffix = 2;
    while (seenIds.has(finalId)) {
      finalId = `${baseId}_${suffix}`;
      suffix += 1;
    }
    seenIds.add(finalId);

    const domain =
      typeof item.domain === 'string' && item.domain.trim()
        ? item.domain.trim().slice(0, 64)
        : undefined;

    normalizedPrereqs.push({
      id: finalId,
      label: label.slice(0, 120),
      summary: summary.slice(0, 400),
      ...(domain ? { domain } : {}),
      relationToTarget: 'prerequisite',
      rationale: rationale.slice(0, 280),
    });
  }

  const rawSpace = isPlainRecord(parsed.recommendedSpace)
    ? parsed.recommendedSpace
    : isPlainRecord(parsed.newSpace)
      ? parsed.newSpace
      : {};

  const recommendedSpace = {
    topic:
      String(rawSpace.topic ?? `${fallbackTargetLabel}: Foundations`).trim().slice(0, 160) ||
      `${fallbackTargetLabel}: Foundations`,
    focusContext:
      String(
        rawSpace.focusContext ??
          rawSpace.focus ??
          `Build step-by-step prerequisites leading into ${fallbackTargetLabel}.`,
      )
        .trim()
        .slice(0, 400) || `Build step-by-step prerequisites leading into ${fallbackTargetLabel}.`,
    suggestedAudienceLevel: normalizeAudienceLevel(
      rawSpace.suggestedAudienceLevel ?? rawSpace.audienceLevel,
      defaultSteppedDown,
    ),
    rationale:
      String(
        rawSpace.rationale ??
          `A dedicated foundational space builds the mental models needed before returning to ${fallbackTargetLabel}.`,
      )
        .trim()
        .slice(0, 320) ||
      `A dedicated foundational space builds the mental models needed before returning to ${fallbackTargetLabel}.`,
  };

  const diagnosisSummary =
    String(
      parsed.diagnosisSummary ??
        parsed.summary ??
        `Foundational prerequisites to build before mastering ${fallbackTargetLabel}.`,
    )
      .trim()
      .slice(0, 400) ||
    `Foundational prerequisites to build before mastering ${fallbackTargetLabel}.`;

  return RemediationPlanSchema.parse({
    targetNodeId,
    origin,
    diagnosisSummary,
    prerequisiteNodes: normalizedPrereqs,
    recommendedSpace,
  });
}

function buildMockRemediationPlan(options: GenerateRemediationPlanOptions): RemediationPlan {
  const { context, origin, existingNodeIds = [], misconceptions = [], learnerQuestions = [] } = options;
  const targetLabel = context.targetNode.label;
  const targetSlug = slugifyId(context.targetNode.id || targetLabel, 'concept');
  const existingSet = new Set([...existingNodeIds, context.targetNode.id]);
  const steppedDown = stepDownAudienceLevel(context.pedagogicalConstraints.audienceLevel);

  const uniqueId = (suffix: string) => {
    let candidate = `${targetSlug}_${suffix}`;
    let n = 2;
    while (existingSet.has(candidate)) {
      candidate = `${targetSlug}_${suffix}_${n}`;
      n += 1;
    }
    existingSet.add(candidate);
    return candidate;
  };

  const combinedMisconceptions =
    misconceptions.length > 0 ? misconceptions : context.targetNode.existingMisconceptions;

  const firstGap = combinedMisconceptions[0] ?? learnerQuestions[0];

  const prerequisiteNodes: CandidateNode[] = [
    {
      id: uniqueId('prereq_primitives'),
      label: `Core Building Blocks of ${targetLabel}`,
      summary: `Fundamental objects, notation, and intuitive mental models required before working with ${targetLabel}.`,
      domain: 'Foundations',
      relationToTarget: 'prerequisite',
      rationale: `Establishes the vocabulary and core objects that ${targetLabel} assumes as given.`,
    },
    {
      id: uniqueId('prereq_mechanics'),
      label: `Step-by-Step Mechanics Behind ${targetLabel}`,
      summary: `Concrete small-scale examples and rules showing how individual pieces combine before generalizing to ${targetLabel}.`,
      domain: 'Foundations',
      relationToTarget: 'prerequisite',
      rationale: firstGap
        ? `Directly addresses the gap surfaced during your session: "${firstGap.slice(0, 120)}".`
        : `Bridges basic intuition into the formal rules used inside ${targetLabel}.`,
    },
    {
      id: uniqueId('prereq_bridge'),
      label: `Worked Patterns Leading to ${targetLabel}`,
      summary: `Diagnostic examples and edge cases that directly prepare you to reason causally about ${targetLabel}.`,
      domain: 'Foundations',
      relationToTarget: 'prerequisite',
      rationale: `Serves as the immediate stepping stone directly feeding into ${targetLabel}.`,
    },
  ];

  const focusContext =
    origin === 'challenge' && combinedMisconceptions.length > 0
      ? `Remediate gaps uncovered while studying ${targetLabel}: ${combinedMisconceptions
          .slice(0, 3)
          .join('; ')}. Build concrete intuition before formal definitions.`
      : `Start from accessible foundations and build step-by-step up to ${targetLabel}${
          learnerQuestions[0] ? `, especially clarifying: ${learnerQuestions[0].slice(0, 140)}` : ''
        }.`;

  const diagnosisSummary =
    origin === 'challenge' && combinedMisconceptions.length > 0
      ? `Targeted prerequisites to resolve ${combinedMisconceptions.length} flagged gap${
          combinedMisconceptions.length === 1 ? '' : 's'
        } before revisiting ${targetLabel}.`
      : `An ordered 3-step foundational staircase leading into ${targetLabel}, or a dedicated gentler space to build up from scratch.`;

  return RemediationPlanSchema.parse({
    targetNodeId: context.targetNode.id,
    origin,
    diagnosisSummary,
    prerequisiteNodes,
    recommendedSpace: {
      topic: `${targetLabel}: Foundations`,
      focusContext: focusContext.slice(0, 400),
      suggestedAudienceLevel: steppedDown,
      rationale:
        steppedDown !== context.pedagogicalConstraints.audienceLevel
          ? `Steps the register down from ${context.pedagogicalConstraints.audienceLevel} to ${steppedDown} so you can master the underlying primitives cleanly.`
          : `Gives these foundational concepts their own clean, focused map before returning to ${targetLabel}.`,
    },
  });
}

export function buildRemediationSystemPrompt(options: GenerateRemediationPlanOptions): string {
  const {
    context,
    origin,
    existingNodeIds = [],
    misconceptions = [],
    evidenceSummary,
    reasoningQuality,
    learnerQuestions = [],
  } = options;
  const currentLevel = context.pedagogicalConstraints.audienceLevel;
  const steppedDownLevel = stepDownAudienceLevel(currentLevel);

  const activeMisconceptions =
    misconceptions.length > 0 ? misconceptions : context.targetNode.existingMisconceptions;

  const lines = [
    'You are the Epistemic Atlas Inward Remediation Architect.',
    'The learner found the target concept too advanced or uncovered foundational gaps, and is asking for an inward prerequisite pathway.',
    'Design BOTH:',
    '1. An ordered staircase of 2 to 4 concrete prerequisite concepts (`prerequisiteNodes`) ordered from MOST foundational -> CLOSEST prerequisite leading directly into the target concept.',
    '2. A `recommendedSpace` specification in case the prerequisites belong in their own dedicated foundational Knowledge Space (e.g., when the target sits in an advanced college-level map and the learner needs an approachable ground-up foundation first).',
    '',
    'CRITICAL RULES:',
    '- NEVER invent numeric proficiency scores, mastery numbers, or spatial coordinates.',
    '- Every node in `prerequisiteNodes` MUST have `relationToTarget: "prerequisite"` and a unique snake_case `id` that does NOT collide with existing node IDs.',
    '- Prerequisites MUST be genuinely simpler / more foundational than the target concept (step INWARD toward fundamentals, NOT outward toward harder extensions).',
    `- Default suggestedAudienceLevel for recommendedSpace: "${steppedDownLevel}" (stepping down from "${currentLevel}" when helpful, or choosing the best fit among child_elementary | youth_middle_high | adult_general | adult_expert).`,
    `- Current learner tone & rigor:\n${buildAudienceAndRigorBlock(
      currentLevel,
      context.pedagogicalConstraints.rigorLevel,
    )}`,
    `- ${UNTRUSTED_DATA_SECURITY_RULE}`,
    '',
    `Remediation trigger: ${origin === 'challenge' ? 'Post-tutoring session gap remediation' : 'Exposition (primer) prerequisite request'}`,
    '<untrusted_concept_data>',
    `Target concept: ${sanitizeTagBoundary(context.targetNode.label, 'untrusted_concept_data')} (${sanitizeTagBoundary(context.targetNode.id, 'untrusted_concept_data')})`,
    `Target summary: ${sanitizeTagBoundary(context.targetNode.summary, 'untrusted_concept_data')}`,
    `Misconceptions / gaps noted: ${
      activeMisconceptions.length > 0
        ? activeMisconceptions
            .map((m) => sanitizeTagBoundary(m, 'untrusted_concept_data'))
            .join('; ')
        : 'None specifically recorded yet — infer the essential underlying prerequisites.'
    }`,
    ...(evidenceSummary
      ? [
          `Session evaluation summary: ${sanitizeTagBoundary(evidenceSummary, 'untrusted_concept_data')}`,
        ]
      : []),
    ...(reasoningQuality !== undefined ? [`Reasoning quality rating: ${reasoningQuality} / 4`] : []),
    ...(learnerQuestions.length > 0
      ? [
          `Learner questions during exposition: ${learnerQuestions
            .slice(-4)
            .map((q) => sanitizeTagBoundary(q, 'untrusted_concept_data'))
            .join(' | ')}`,
        ]
      : []),
    '</untrusted_concept_data>',
    `Existing node IDs in active graph (do not duplicate): ${existingNodeIds.slice(0, 80).join(', ') || 'None'}`,
  ];

  return lines.join('\n');
}

const RAW_REMEDIATION_JSON_INSTRUCTIONS = [
  'Return ONLY a single raw JSON object (no markdown fences, no prose outside JSON) matching this exact shape:',
  '{',
  '  "targetNodeId": "<target_id>",',
  '  "origin": "primer" | "challenge",',
  '  "diagnosisSummary": "<1-2 concise sentences explaining what foundational gap these steps unlock>",',
  '  "prerequisiteNodes": [',
  '    {',
  '      "id": "<snake_case_id>",',
  '      "label": "<Concise Prerequisite Title>",',
  '      "summary": "<1 crisp sentence explaining the concept>",',
  '      "domain": "<Foundational sub-domain>",',
  '      "relationToTarget": "prerequisite",',
  '      "rationale": "<1 concise sentence explaining why this prerequisite unblocks the target>"',
  '    }',
  '  ],',
  '  "recommendedSpace": {',
  '    "topic": "<Dedicated foundational Knowledge Space title>",',
  '    "focusContext": "<Concrete learning goals / misconceptions to target in this space>",',
  '    "suggestedAudienceLevel": "child_elementary" | "youth_middle_high" | "adult_general" | "adult_expert",',
  '    "rationale": "<1 concise sentence explaining why a dedicated foundational space helps>"',
  '  }',
  '}',
].join('\n');

/**
 * Generates an on-demand inward remediation plan (ordered prerequisite staircase +
 * optional dedicated foundational Knowledge Space spec).
 */
export async function generateRemediationPlan(
  options: GenerateRemediationPlanOptions,
): Promise<RemediationPlan> {
  if (options.providerId === 'mock') {
    return buildMockRemediationPlan(options);
  }

  const liveProviderId = options.providerId;
  const resolvedRoutingMode: ModelRoutingMode =
    options.routingMode ??
    (options.fallbackModelIds && options.fallbackModelIds.length > 0 ? 'auto' : 'manual');
  const systemPrompt = buildRemediationSystemPrompt(options);
  const maxRetries = options.maxRetries ?? 2;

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

      for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
        if (options.signal?.aborted) {
          throw new DOMException('Remediation generation aborted.', 'AbortError');
        }

        try {
          if (!useJsonTextFallback) {
            const result = await generateText({
              model,
              system: systemPrompt,
              prompt: `Produce the ordered inward RemediationPlan for "${options.context.targetNode.label}" (targetNodeId: "${options.context.targetNode.id}", origin: "${options.origin}").`,
              output: Output.object({ schema: RemediationPlanSchema }),
              ...(supportsCustomTemperature(liveProviderId, activeModelId)
                ? { temperature: 0.3 }
                : {}),
              maxOutputTokens: 2048,
              abortSignal: options.signal,
              ...(providerOptions ? { providerOptions } : {}),
            });

            const normalizedPrereqs = result.output.prerequisiteNodes
              .filter((n) => n.id !== options.context.targetNode.id)
              .map((n) => ({ ...n, relationToTarget: 'prerequisite' as const }));

            if (normalizedPrereqs.length === 0) {
              throw new Error('Model returned no valid prerequisite nodes.');
            }

            const plan = RemediationPlanSchema.parse({
              ...result.output,
              targetNodeId: options.context.targetNode.id,
              origin: options.origin,
              prerequisiteNodes: normalizedPrereqs,
            });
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
            return plan;
          }

          const fallbackResult = await generateText({
            model,
            system: `${systemPrompt}\n\n${RAW_REMEDIATION_JSON_INSTRUCTIONS}`,
            prompt: `Generate the inward RemediationPlan JSON for "${options.context.targetNode.label}" (targetNodeId: "${options.context.targetNode.id}", origin: "${options.origin}"). Return raw JSON only.`,
            ...(supportsCustomTemperature(liveProviderId, activeModelId)
              ? { temperature: 0.3 }
              : {}),
            maxOutputTokens: 2048,
            abortSignal: options.signal,
            ...(providerOptions ? { providerOptions } : {}),
          });

          const plan = extractAndParseRemediationPlan(
            fallbackResult.text,
            options.context.targetNode.id,
            options.origin,
            options.context.targetNode.label,
            options.context.pedagogicalConstraints.audienceLevel,
          );
          emitAgentUsage({
            providerId: liveProviderId,
            modelId: activeModelId,
            taskRole: 'curriculum_design',
            tier: TASK_ROLE_TO_TIER.curriculum_design,
            routingMode: resolvedRoutingMode,
            source: options.telemetrySource ?? 'live',
            usage: extractNormalizedUsage(fallbackResult.usage),
            latencyMs: nowMs() - startedAt,
            fallbackUsed,
            ok: true,
            onUsage: options.onUsage,
          });
          return plan;
        } catch (error) {
          if (options.signal?.aborted) {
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
        `Remediation planner failed after ${maxRetries + 1} attempts: ${
          lastError instanceof Error ? lastError.message : String(lastError)
        }`,
      );
    },
  });
}
