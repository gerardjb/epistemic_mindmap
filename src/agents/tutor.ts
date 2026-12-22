import { streamText, type ModelMessage } from 'ai';
import {
  SessionContextSchema,
  type ChatMessage,
  type ProviderId,
  type SessionContext,
} from '../schema';
import { buildFrontierSystemPrompt } from './frontierAgent';
import { generateMockTutorResponse, streamMockText } from './mockAgent';
import { windowChatHistory } from './prompts';
import { buildProviderOptions, createLanguageModel, supportsCustomTemperature } from './provider';
import { buildReviewSystemPrompt } from './reviewAgent';
import { withModelFallback } from './router';
import { buildScaffoldSystemPrompt } from './scaffoldAgent';
import {
  DEFAULT_STREAM_INACTIVITY_TIMEOUT_MS,
  consumeFullTextStream,
  createLinkedStreamAbort,
} from './streamHelpers';

export function buildSystemPromptForMode(context: SessionContext): string {
  const validated = SessionContextSchema.parse(context);
  switch (validated.sessionMode) {
    case 'REVIEW':
      return buildReviewSystemPrompt(validated);
    case 'SCAFFOLD':
      return buildScaffoldSystemPrompt(validated);
    case 'FRONTIER':
      return buildFrontierSystemPrompt(validated);
  }
}

export type StreamTutorTurnOptions = {
  context: SessionContext;
  messages: readonly ChatMessage[];
  providerId: ProviderId;
  modelId?: string;
  fallbackModelIds?: readonly string[];
  apiKey?: string | null;
  signal?: AbortSignal;
  onToken?: (chunk: string) => void;
  onReasoningDelta?: (chunk: string) => void;
  inactivityTimeoutMs?: number;
  mockChunkDelayMs?: number;
};

/**
 * Streams a single Socratic tutor turn using the mode-specific sub-agent prompt.
 * Uses the built-in offline Mock mode when `providerId === 'mock'`, or Vercel AI SDK
 * `streamText` directly from the browser for BYOK providers.
 */
export async function streamTutorTurn({
  context,
  messages,
  providerId,
  modelId,
  fallbackModelIds,
  apiKey,
  signal,
  onToken,
  onReasoningDelta,
  inactivityTimeoutMs = DEFAULT_STREAM_INACTIVITY_TIMEOUT_MS,
  mockChunkDelayMs,
}: StreamTutorTurnOptions): Promise<string> {
  const validatedContext = SessionContextSchema.parse(context);

  if (providerId === 'mock') {
    const reply = generateMockTutorResponse(validatedContext, messages);
    return streamMockText(reply, {
      onToken,
      signal,
      chunkDelayMs: mockChunkDelayMs,
    });
  }

  const system = buildSystemPromptForMode(validatedContext);
  const windowedMessages = windowChatHistory(messages, 20);
  const modelMessages: ModelMessage[] =
    windowedMessages.length === 0
      ? [
          {
            role: 'user',
            content: `Begin the ${validatedContext.sessionMode} Socratic session for "${validatedContext.targetNode.label}". Ask your opening challenge question now.`,
          },
        ]
      : windowedMessages.map((msg) => ({
          role: msg.role,
          content: msg.content,
        }));

  let emittedAnyVisibleToken = false;
  return withModelFallback({
    primaryModelId: modelId,
    fallbackModelIds,
    signal,
    canFallback: () => !emittedAnyVisibleToken,
    run: async (activeModelId) => {
      const model = createLanguageModel({
        providerId,
        modelId: activeModelId,
        apiKey,
      });

      const linkedAbort = createLinkedStreamAbort(signal, inactivityTimeoutMs);
      const providerOptions = buildProviderOptions(providerId, activeModelId, 'tutor_chat');
      const result = streamText({
        model,
        system,
        messages: modelMessages,
        abortSignal: linkedAbort.signal,
        ...(supportsCustomTemperature(providerId, activeModelId) ? { temperature: 0.6 } : {}),
        maxOutputTokens: 4096,
        maxRetries: 1,
        ...(providerOptions ? { providerOptions } : {}),
      });

      const fullText = await consumeFullTextStream(result.fullStream, {
        linkedAbort,
        inactivityTimeoutMs,
        onToken: (chunk) => {
          emittedAnyVisibleToken = true;
          onToken?.(chunk);
        },
        onReasoningDelta,
      });

      const cleaned = fullText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
      if (!cleaned) {
        throw new Error(
          'Model returned an empty response. Click Retry or try a different model in Provider Settings.',
        );
      }

      return cleaned;
    },
  });
}
