import { Output, generateText } from 'ai';
import {
  CartographerDiffSchema,
  SessionContextSchema,
  type CartographerDiff,
  type ChatMessage,
  type ProviderId,
  type SessionContext,
} from '../schema';
import { evaluateMockTranscript } from './mockAgent';
import { createLanguageModel } from './provider';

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
    '- Propose 0 to 2 high-value adjacent candidate nodes in proposedAdjacentNodes with snake_case IDs that DO NOT collide with existing node IDs.',
    '',
    `Audience level: ${context.pedagogicalConstraints.audienceLevel}`,
    `Session mode: ${context.sessionMode}`,
    `Target concept: ${context.targetNode.label} (${context.targetNode.id}) — ${context.targetNode.summary}`,
    `Existing misconceptions on target node: ${
      context.targetNode.existingMisconceptions.length > 0
        ? context.targetNode.existingMisconceptions.join('; ')
        : 'None'
    }`,
    `Existing node IDs in graph (do not duplicate in proposedAdjacentNodes): ${existingNodeIds.join(', ') || 'None'}`,
  ].join('\n');
}

function formatTranscriptForCartographer(messages: readonly ChatMessage[]): string {
  if (messages.length === 0) {
    return '(Empty transcript)';
  }
  return messages
    .map((msg, idx) => `[Turn ${idx + 1} | ${msg.role.toUpperCase()}]: ${msg.content}`)
    .join('\n\n');
}

export type EvaluateSessionTranscriptOptions = {
  context: SessionContext;
  messages: readonly ChatMessage[];
  existingNodeIds?: readonly string[];
  providerId: ProviderId;
  modelId?: string;
  apiKey?: string | null;
  signal?: AbortSignal;
  maxRetries?: number;
};

export class CartographerValidationError extends Error {
  readonly attempts: number;
  readonly lastCause: unknown;

  constructor(attempts: number, lastCause: unknown) {
    const detail = lastCause instanceof Error ? lastCause.message : String(lastCause);
    super(`Cartographer failed to produce a valid structured rubric after ${attempts} attempt(s): ${detail}`);
    this.name = 'CartographerValidationError';
    this.attempts = attempts;
    this.lastCause = lastCause;
  }
}

/**
 * Evaluates a completed Socratic session transcript using Zod-validated structured output.
 * Retries automatically when a live model emits malformed or schema-invalid output.
 */
export async function evaluateSessionTranscript({
  context,
  messages,
  existingNodeIds = [],
  providerId,
  modelId,
  apiKey,
  signal,
  maxRetries = 2,
}: EvaluateSessionTranscriptOptions): Promise<CartographerDiff> {
  const validatedContext = SessionContextSchema.parse(context);

  if (providerId === 'mock') {
    return evaluateMockTranscript(validatedContext, messages, existingNodeIds);
  }

  const model = createLanguageModel({
    providerId,
    modelId,
    apiKey,
  });

  const system = buildCartographerSystemPrompt(validatedContext, existingNodeIds);
  const transcriptText = formatTranscriptForCartographer(messages);
  const totalAttempts = Math.max(1, maxRetries + 1);
  let lastError: unknown;

  for (let attempt = 1; attempt <= totalAttempts; attempt += 1) {
    const retryNote =
      attempt > 1
        ? `\n\nPrevious attempt failed schema validation (${
            lastError instanceof Error ? lastError.message : String(lastError)
          }). Return strictly valid JSON matching the schema with targetNodeId="${validatedContext.targetNode.id}".`
        : '';

    try {
      const result = await generateText({
        model,
        output: Output.object({ schema: CartographerDiffSchema }),
        system,
        prompt: `Evaluate the following Socratic learning transcript for "${validatedContext.targetNode.label}":\n\n${transcriptText}${retryNote}`,
        abortSignal: signal,
        temperature: 0.2,
      });

      const parsed = CartographerDiffSchema.parse({
        ...result.output,
        targetNodeId: validatedContext.targetNode.id,
      });

      return parsed;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw error;
      }
      lastError = error;
    }
  }

  throw new CartographerValidationError(totalAttempts, lastError);
}
