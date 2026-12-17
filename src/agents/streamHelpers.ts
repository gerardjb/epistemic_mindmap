export const DEFAULT_STREAM_INACTIVITY_TIMEOUT_MS = 45_000;
export const DEFAULT_FIRST_VISIBLE_TOKEN_TIMEOUT_MS = 45_000;

export class StreamTimeoutError extends Error {
  readonly timeoutMs: number;
  readonly reason: 'inactivity' | 'reasoning_cap';

  constructor(timeoutMs: number, reason: 'inactivity' | 'reasoning_cap' = 'inactivity') {
    const secs = Math.max(1, Math.round(timeoutMs / 1000));
    super(
      reason === 'reasoning_cap'
        ? `The model spent over ${secs}s reasoning internally without producing a visible reply. Click Retry or switch to a faster model in Provider Settings.`
        : `The model did not respond within ${secs}s. Click Retry or switch to a faster model in Provider Settings.`,
    );
    this.name = 'StreamTimeoutError';
    this.timeoutMs = timeoutMs;
    this.reason = reason;
  }
}

export type StreamPartLike =
  | { type: 'text-delta'; text: string }
  | { type: 'reasoning-start' }
  | { type: 'reasoning-delta'; text: string }
  | { type: 'finish'; finishReason?: string }
  | { type: 'error'; error: unknown }
  | { type: string };

export type LinkedStreamAbort = {
  signal: AbortSignal;
  resetTimer: () => void;
  markVisibleText: () => void;
  timeoutReason: () => 'inactivity' | 'reasoning_cap' | null;
  wasTimedOut: () => boolean;
  cleanup: () => void;
};

/**
 * Combines a caller-supplied `AbortSignal` with:
 * 1. A sliding `inactivityTimeoutMs` timer reset whenever text or reasoning chunks arrive.
 * 2. A hard `firstVisibleTokenTimeoutMs` cap cleared only once the first visible `text-delta`
 *    arrives, preventing reasoning models from looping in hidden thinking indefinitely.
 */
export function createLinkedStreamAbort(
  callerSignal?: AbortSignal,
  inactivityTimeoutMs = DEFAULT_STREAM_INACTIVITY_TIMEOUT_MS,
  firstVisibleTokenTimeoutMs = DEFAULT_FIRST_VISIBLE_TOKEN_TIMEOUT_MS,
): LinkedStreamAbort {
  const controller = new AbortController();
  let timedOutReason: 'inactivity' | 'reasoning_cap' | null = null;
  let inactivityTimerId: ReturnType<typeof setTimeout> | undefined;
  let visibleTimerId: ReturnType<typeof setTimeout> | undefined;
  let hasSeenVisibleText = false;

  const clearInactivityTimer = () => {
    if (inactivityTimerId !== undefined) {
      clearTimeout(inactivityTimerId);
      inactivityTimerId = undefined;
    }
  };

  const clearVisibleTimer = () => {
    if (visibleTimerId !== undefined) {
      clearTimeout(visibleTimerId);
      visibleTimerId = undefined;
    }
  };

  const resetTimer = () => {
    clearInactivityTimer();
    if (inactivityTimeoutMs <= 0 || controller.signal.aborted) return;
    inactivityTimerId = setTimeout(() => {
      timedOutReason = 'inactivity';
      clearVisibleTimer();
      controller.abort(new StreamTimeoutError(inactivityTimeoutMs, 'inactivity'));
    }, inactivityTimeoutMs);
  };

  const markVisibleText = () => {
    hasSeenVisibleText = true;
    clearVisibleTimer();
  };

  const handleCallerAbort = () => {
    clearInactivityTimer();
    clearVisibleTimer();
    controller.abort(callerSignal?.reason);
  };

  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort(callerSignal.reason);
    } else {
      callerSignal.addEventListener('abort', handleCallerAbort, { once: true });
    }
  }

  resetTimer();

  if (firstVisibleTokenTimeoutMs > 0 && !controller.signal.aborted && !hasSeenVisibleText) {
    visibleTimerId = setTimeout(() => {
      if (hasSeenVisibleText || controller.signal.aborted) return;
      timedOutReason = 'reasoning_cap';
      clearInactivityTimer();
      controller.abort(new StreamTimeoutError(firstVisibleTokenTimeoutMs, 'reasoning_cap'));
    }, firstVisibleTokenTimeoutMs);
  }

  return {
    signal: controller.signal,
    resetTimer,
    markVisibleText,
    timeoutReason: () => timedOutReason,
    wasTimedOut: () => timedOutReason !== null,
    cleanup: () => {
      clearInactivityTimer();
      clearVisibleTimer();
      callerSignal?.removeEventListener('abort', handleCallerAbort);
    },
  };
}

export type ConsumeFullStreamOptions = {
  linkedAbort: LinkedStreamAbort;
  inactivityTimeoutMs?: number;
  onToken?: (chunk: string) => void;
  onReasoningDelta?: (chunk: string) => void;
};

/**
 * Consumes a Vercel AI SDK `fullStream` iterable, surfacing stream `error` parts
 * immediately, notifying callers during hidden reasoning phases (e.g., Nemotron / DeepSeek),
 * and enforcing the sliding inactivity timeout.
 */
export async function consumeFullTextStream(
  fullStream: AsyncIterable<StreamPartLike>,
  {
    linkedAbort,
    inactivityTimeoutMs = DEFAULT_STREAM_INACTIVITY_TIMEOUT_MS,
    onToken,
    onReasoningDelta,
  }: ConsumeFullStreamOptions,
): Promise<string> {
  let fullText = '';
  let sawReasoning = false;
  let finishReason: string | undefined;

  try {
    for await (const part of fullStream) {
      if (part.type === 'error') {
        const rawErr = (part as { type: 'error'; error: unknown }).error;
        if (rawErr instanceof Error) {
          throw rawErr;
        }
        throw new Error(typeof rawErr === 'string' ? rawErr : 'Upstream model stream failed.');
      }

      if (part.type === 'reasoning-start') {
        sawReasoning = true;
        linkedAbort.resetTimer();
        onReasoningDelta?.('');
        continue;
      }

      if (part.type === 'reasoning-delta') {
        sawReasoning = true;
        linkedAbort.resetTimer();
        const delta = (part as { type: 'reasoning-delta'; text: string }).text;
        onReasoningDelta?.(delta);
        continue;
      }

      if (part.type === 'text-delta') {
        linkedAbort.resetTimer();
        const delta = (part as { type: 'text-delta'; text: string }).text;
        if (delta) {
          linkedAbort.markVisibleText();
          fullText += delta;
          onToken?.(delta);
        }
        continue;
      }

      if (part.type === 'finish') {
        const reason = (part as { type: 'finish'; finishReason?: string }).finishReason;
        if (typeof reason === 'string') {
          finishReason = reason;
        }
        continue;
      }

      if (part.type === 'text-start' || part.type === 'ping') {
        linkedAbort.resetTimer();
      }
    }
  } catch (err) {
    const reason = linkedAbort.timeoutReason();
    if (reason) {
      throw new StreamTimeoutError(inactivityTimeoutMs, reason);
    }
    throw err;
  } finally {
    linkedAbort.cleanup();
  }

  const finalReason = linkedAbort.timeoutReason();
  if (finalReason) {
    throw new StreamTimeoutError(inactivityTimeoutMs, finalReason);
  }

  const visibleCleaned = fullText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  if (!visibleCleaned && sawReasoning && finishReason === 'length') {
    throw new Error(
      'The reasoning model exhausted its token budget thinking internally before replying. Click Retry or switch to a faster/non-reasoning model in Provider Settings.',
    );
  }

  return fullText;
}
