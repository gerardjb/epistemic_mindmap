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
import { createLanguageModel } from './provider';
import { buildReviewSystemPrompt } from './reviewAgent';
import { buildScaffoldSystemPrompt } from './scaffoldAgent';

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
  apiKey?: string | null;
  signal?: AbortSignal;
  onToken?: (chunk: string) => void;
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
  apiKey,
  signal,
  onToken,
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
  const model = createLanguageModel({
    providerId,
    modelId,
    apiKey,
  });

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

  const result = streamText({
    model,
    system,
    messages: modelMessages,
    abortSignal: signal,
    temperature: 0.6,
  });

  let fullText = '';
  for await (const delta of result.textStream) {
    fullText += delta;
    onToken?.(delta);
  }

  return fullText.trim();
}
