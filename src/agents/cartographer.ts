import { Output, generateText } from 'ai';
import {
  CartographerDiffSchema,
  SessionContextSchema,
  type CartographerDiff,
  type ChatMessage,
  type LlmUsageEvent,
  type ModelRoutingMode,
  type ProviderId,
  type SessionContext,
  type TelemetrySource,
} from '../schema';
import { evaluateMockTranscript } from './mockAgent';
import {
  UNTRUSTED_DATA_SECURITY_RULE,
  buildAudienceAndRigorBlock,
  sanitizeTagBoundary,
  windowChatHistory,
} from './prompts';
import { buildProviderOptions, createLanguageModel, supportsCustomTemperature } from './provider';
import { TASK_ROLE_TO_TIER, isRetryableModelFallbackError, withModelFallback } from './router';
import { emitAgentUsage, estimateMockTokens, extractNormalizedUsage, nowMs } from './telemetry';

export function buildCartographerSystemPrompt(
  context: SessionContext,
  existingNodeIds: readonly string[],
): string {
  return [
    'You are the Epistemic Atlas Cartographer evaluator.',
    'Analyze the Socratic learning transcript against a strict pedagogical rubric and emit ONLY structured diagnostic signals matching the schema.',
    '',
    'CRITICAL RULES:',
    '- NEVER invent numeric proficiency scores, FSRS stability values, or spatial coordinates. The deterministic engine computes those from your discrete rubric signals.',
    `- targetNodeId MUST equal "${context.targetNode.id}".`,
    '- reasoningQuality MUST be a discrete integer 1, 2, 3, or 4:',
    '  1 = Struggled, guessed randomly, or could not explain core mechanics.',
    '  2 = Partial recall, surface-level intuition, or selection-only answer without causal "why/how".',
    '  3 = Clear, accurate free-text causal explanation ("why/how") in the learner’s own words.',
    '  4 = Deep causal mastery with accurate transfer, edge-case handling, or synthesis.',
    '- Set demonstratedCausalReasoning = true ONLY when the learner articulated an explicit free-text causal explanation.',
    '- Set usedMultipleChoiceOnly = true if the learner only selected options without justifying them in free text.',
    '- Record specific misconceptionsDetected and any previously flagged misconceptions that were resolvedMisconceptions.',
    '- Propose 0 to 2 high-value adjacent candidate nodes in proposedAdjacentNodes with snake_case IDs that DO NOT collide with existing node IDs. When reasoningQuality <= 2 or misconceptionsDetected is non-empty, prefer foundational relationToTarget: "prerequisite" nodes that remediate the root gap rather than harder extensions.',
    '- STRICT PREREQUISITE EDGE CURATION RULES for proposedAdjacentNodes[].relationToTarget:',
    '  * Mechanism-Blocking Test (Anti-Cosine-Similarity Rule): Emit "prerequisite" ONLY when a learner cannot genuinely grasp the mechanism of the target node without first understanding the candidate concept. NEVER tag close semantic siblings as "prerequisite"—use "analogous" or "related" instead.',
    '  * Explicit Direction: "prerequisite" points candidate -> target (candidate is learned FIRST); "extends" points target -> candidate (candidate builds on top of target).',
    `- ${UNTRUSTED_DATA_SECURITY_RULE}`,
    '',
    buildAudienceAndRigorBlock(
      context.pedagogicalConstraints.audienceLevel,
      context.pedagogicalConstraints.rigorLevel,
    ),
    `Session mode: ${context.sessionMode}`,
    '<untrusted_concept_data>',
    `Target concept: ${sanitizeTagBoundary(context.targetNode.label, 'untrusted_concept_data')} (${sanitizeTagBoundary(context.targetNode.id, 'untrusted_concept_data')}) — ${sanitizeTagBoundary(context.targetNode.summary, 'untrusted_concept_data')}`,
    `Existing misconceptions on target node: ${
      context.targetNode.existingMisconceptions.length > 0
        ? context.targetNode.existingMisconceptions
            .map((m) => sanitizeTagBoundary(m, 'untrusted_concept_data'))
            .join('; ')
        : 'None'
    }`,
    '</untrusted_concept_data>',
    `Existing node IDs in graph (do not duplicate in proposedAdjacentNodes): ${existingNodeIds.join(', ') || 'None'}`,
  ].join('\n');
}

const RAW_JSON_SCHEMA_INSTRUCTIONS = [
  'Return ONLY a single raw JSON object (no markdown fences, no commentary) with this exact shape:',
  '{',
  '  "targetNodeId": "<string>",',
  '  "reasoningQuality": 1 | 2 | 3 | 4,',
  '  "demonstratedCausalReasoning": true | false,',
  '  "usedMultipleChoiceOnly": true | false,',
  '  "evidenceSummary": "<concise 1-2 sentence rubric summary>",',
  '  "misconceptionsDetected": ["<string>"],',
  '  "resolvedMisconceptions": ["<string>"],',
  '  "proposedAdjacentNodes": [',
  '    {',
  '      "id": "<snake_case_id>",',
  '      "label": "<Title>",',
  '      "summary": "<1 sentence summary>",',
  '      "relationToTarget": "prerequisite" | "analogous" | "related" | "extends",',
  '      "rationale": "<why this is a valuable next node>"',
  '    }',
  '  ]',
  '}',
].join('\n');

function formatTranscriptForCartographer(messages: readonly ChatMessage[]): string {
  if (messages.length === 0) {
    return '<learner_transcript>\n(Empty transcript)\n</learner_transcript>';
  }
  const windowed = windowChatHistory(messages, 30);
  const body = windowed
    .map(
      (msg, idx) =>
        `[Turn ${idx + 1} | ${msg.role.toUpperCase()}]: ${sanitizeTagBoundary(msg.content, 'learner_transcript')}`,
    )
    .join('\n\n');
  return `<learner_transcript>\n${body}\n</learner_transcript>`;
}

function extractBalancedJsonObject(raw: string): string {
  // Strip ```json ... ``` or ``` ... ``` fences if present
  const fenceMatch = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch?.[1] ? fenceMatch[1].trim() : raw.trim();

  const start = candidate.indexOf('{');
  if (start === -1) {
    throw new Error('No JSON object found in model output.');
  }

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < candidate.length; i += 1) {
    const ch = candidate[i]!;
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return candidate.slice(start, i + 1);
      }
    }
  }

  throw new Error('Unterminated JSON object in model output.');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Extracts and strictly validates a `CartographerDiff` from raw LLM text output
 * (handling markdown code fences, prose preambles, and stringified discrete ratings).
 */
export function extractAndParseCartographerDiff(
  rawText: string,
  targetNodeId: string,
): CartographerDiff {
  const jsonSlice = extractBalancedJsonObject(rawText);
  const parsedUnknown: unknown = JSON.parse(jsonSlice);

  if (!isRecord(parsedUnknown)) {
    throw new Error('Cartographer JSON output must be an object.');
  }

  const rawQuality = parsedUnknown.reasoningQuality;
  const normalizedQuality =
    typeof rawQuality === 'string' && /^[1-4]$/.test(rawQuality.trim())
      ? Number(rawQuality.trim())
      : rawQuality;

  const rawCandidates = Array.isArray(parsedUnknown.proposedAdjacentNodes)
    ? parsedUnknown.proposedAdjacentNodes.slice(0, 4)
    : [];

  return CartographerDiffSchema.parse({
    ...parsedUnknown,
    targetNodeId,
    reasoningQuality: normalizedQuality,
    proposedAdjacentNodes: rawCandidates,
  });
}

export type EvaluateSessionTranscriptOptions = {
  context: SessionContext;
  messages: readonly ChatMessage[];
  existingNodeIds?: readonly string[];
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

export class CartographerValidationError extends Error {
  readonly attempts: number;
  readonly lastCause: unknown;

  constructor(attempts: number, lastCause: unknown) {
    const detail = lastCause instanceof Error ? lastCause.message : String(lastCause);
    super(
      `Cartographer failed to produce a valid structured rubric after ${attempts} attempt(s): ${detail}`,
    );
    this.name = 'CartographerValidationError';
    this.attempts = attempts;
    this.lastCause = lastCause;
  }
}

/**
 * Evaluates a completed Socratic session transcript using Zod-validated structured output.
 * Primary path uses native Vercel AI SDK `Output.object({ schema })`.
 * If a provider/model (e.g., free OpenRouter models) does not support strict JSON-schema
 * output or fails validation, falls back automatically to raw JSON prompting + balanced
 * JSON extraction validated through `CartographerDiffSchema`.
 */
export async function evaluateSessionTranscript({
  context,
  messages,
  existingNodeIds = [],
  providerId,
  modelId,
  fallbackModelIds,
  routingMode,
  telemetrySource = 'live',
  onUsage,
  apiKey,
  signal,
  maxRetries = 2,
}: EvaluateSessionTranscriptOptions): Promise<CartographerDiff> {
  const validatedContext = SessionContextSchema.parse(context);
  const resolvedRoutingMode: ModelRoutingMode =
    routingMode ?? (fallbackModelIds && fallbackModelIds.length > 0 ? 'auto' : 'manual');

  if (providerId === 'mock') {
    const startedAt = nowMs();
    const diff = evaluateMockTranscript(validatedContext, messages, existingNodeIds);
    const inputTokens =
      estimateMockTokens(buildCartographerSystemPrompt(validatedContext, existingNodeIds)) +
      estimateMockTokens(formatTranscriptForCartographer(messages));
    const outputTokens = estimateMockTokens(JSON.stringify(diff));
    emitAgentUsage({
      providerId: 'mock',
      modelId,
      taskRole: 'structured_eval',
      tier: TASK_ROLE_TO_TIER.structured_eval,
      routingMode: routingMode ?? 'auto',
      source: telemetrySource,
      usage: {
        inputTokens,
        outputTokens,
        textOutputTokens: outputTokens,
        totalTokens: inputTokens + outputTokens,
      },
      latencyMs: Math.max(1, nowMs() - startedAt),
      ok: true,
      onUsage,
    });
    return diff;
  }

  const system = buildCartographerSystemPrompt(validatedContext, existingNodeIds);
  const transcriptText = formatTranscriptForCartographer(messages);
  const totalAttempts = Math.max(1, maxRetries + 1);

  return withModelFallback({
    primaryModelId: modelId,
    fallbackModelIds,
    signal,
    run: async (activeModelId) => {
      const startedAt = nowMs();
      const fallbackUsed = Boolean(activeModelId && modelId && activeModelId !== modelId);
      const model = createLanguageModel({
        providerId,
        modelId: activeModelId,
        apiKey,
      });

      let lastError: unknown;
      let useJsonTextFallback = providerId === 'openrouter';

      for (let attempt = 1; attempt <= totalAttempts; attempt += 1) {
        const retryNote =
          attempt > 1
            ? `\n\nPrevious attempt failed (${
                lastError instanceof Error ? lastError.message : String(lastError)
              }). Return strictly valid JSON matching the schema with targetNodeId="${validatedContext.targetNode.id}".`
            : '';

        try {
          const providerOptions = buildProviderOptions(
            providerId,
            activeModelId,
            'structured_eval',
          );
          if (!useJsonTextFallback) {
            const result = await generateText({
              model,
              output: Output.object({ schema: CartographerDiffSchema }),
              system,
              prompt: `Evaluate the following Socratic learning transcript for "${validatedContext.targetNode.label}":\n\n${transcriptText}${retryNote}`,
              abortSignal: signal,
              ...(supportsCustomTemperature(providerId, activeModelId) ? { temperature: 0.2 } : {}),
              ...(providerOptions ? { providerOptions } : {}),
            });

            const parsed = CartographerDiffSchema.parse({
              ...result.output,
              targetNodeId: validatedContext.targetNode.id,
            });
            emitAgentUsage({
              providerId,
              modelId: activeModelId,
              taskRole: 'structured_eval',
              tier: TASK_ROLE_TO_TIER.structured_eval,
              routingMode: resolvedRoutingMode,
              source: telemetrySource,
              usage: extractNormalizedUsage(result.usage),
              latencyMs: nowMs() - startedAt,
              attempts: attempt,
              usedJsonFallback: false,
              fallbackUsed,
              ok: true,
              onUsage,
            });
            return parsed;
          }

          const fallbackResult = await generateText({
            model,
            system: `${system}\n\n${RAW_JSON_SCHEMA_INSTRUCTIONS}`,
            prompt: `Evaluate the following Socratic learning transcript for "${validatedContext.targetNode.label}" and output ONLY valid JSON:\n\n${transcriptText}${retryNote}`,
            abortSignal: signal,
            ...(supportsCustomTemperature(providerId, activeModelId) ? { temperature: 0.15 } : {}),
            maxOutputTokens: 4096,
            ...(providerOptions ? { providerOptions } : {}),
          });

          const parsed = extractAndParseCartographerDiff(
            fallbackResult.text,
            validatedContext.targetNode.id,
          );
          emitAgentUsage({
            providerId,
            modelId: activeModelId,
            taskRole: 'structured_eval',
            tier: TASK_ROLE_TO_TIER.structured_eval,
            routingMode: resolvedRoutingMode,
            source: telemetrySource,
            usage: extractNormalizedUsage(fallbackResult.usage),
            latencyMs: nowMs() - startedAt,
            attempts: attempt,
            usedJsonFallback: true,
            fallbackUsed,
            ok: true,
            onUsage,
          });
          return parsed;
        } catch (error) {
          if (error instanceof DOMException && error.name === 'AbortError') {
            throw error;
          }
          // Let `withModelFallback` immediately step down to the next tier on 429/404/503
          if (isRetryableModelFallbackError(error)) {
            emitAgentUsage({
              providerId,
              modelId: activeModelId,
              taskRole: 'structured_eval',
              tier: TASK_ROLE_TO_TIER.structured_eval,
              routingMode: resolvedRoutingMode,
              source: telemetrySource,
              latencyMs: nowMs() - startedAt,
              fallbackUsed,
              ok: false,
              errorLabel: error instanceof Error ? error.message : String(error),
              onUsage,
            });
            throw error;
          }
          lastError = error;
          useJsonTextFallback = true;
        }
      }

      emitAgentUsage({
        providerId,
        modelId: activeModelId,
        taskRole: 'structured_eval',
        tier: TASK_ROLE_TO_TIER.structured_eval,
        routingMode: resolvedRoutingMode,
        source: telemetrySource,
        latencyMs: nowMs() - startedAt,
        fallbackUsed,
        ok: false,
        errorLabel: lastError instanceof Error ? lastError.message : String(lastError),
        onUsage,
      });
      throw new CartographerValidationError(totalAttempts, lastError);
    },
  });
}
