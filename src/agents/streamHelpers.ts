export const DEFAULT_STREAM_INACTIVITY_TIMEOUT_MS = 45_000;

export class StreamTimeoutError extends Error {
  readonly timeoutMs: number;

  constructor(timeoutMs: number) {
    const secs = Math.max(1, Math.round(timeoutMs / 1000));
    super(
      `The model did not respond within ${secs}s. Click Retry or switch to a faster model in Provider Settings.`,
    );
    this.name = 'StreamTimeoutError';
    this.timeoutMs = timeoutMs;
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
  wasTimedOut: () => boolean;
  cleanup: () => void;
};

/**
 * Combines a caller-supplied `AbortSignal` with a sliding inactivity timer that resets
 * whenever text or reasoning chunks arrive from the upstream LLM stream.
 */
export function createLinkedStreamAbort(
  callerSignal?: AbortSignal,
  inactivityTimeoutMs = DEFAULT_STREAM_INACTIVITY_TIMEOUT_MS,
): LinkedStreamAbort {
  const controller = new AbortController();
  let timedOut = false;
  let timerId: ReturnType<typeof setTimeout> | undefined;

  const clearTimer = () => {
    if (timerId !== undefined) {
      clearTimeout(timerId);
      timerId = undefined;
    }
  };

  const resetTimer = () => {
    clearTimer();
    if (inactivityTimeoutMs <= 0 || controller.signal.aborted) return;
    timerId = setTimeout(() => {
      timedOut = true;
      controller.abort(new StreamTimeoutError(inactivityTimeoutMs));
    }, inactivityTimeoutMs);
  };

  const handleCallerAbort = () => {
    clearTimer();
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

  return {
    signal: controller.signal,
    resetTimer,
    wasTimedOut: () => timedOut,
    cleanup: () => {
      clearTimer();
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
    if (linkedAbort.wasTimedOut()) {
      throw new StreamTimeoutError(inactivityTimeoutMs);
    }
    throw err;
  } finally {
    linkedAbort.cleanup();
  }

  if (linkedAbort.wasTimedOut()) {
    throw new StreamTimeoutError(inactivityTimeoutMs);
  }

  const visibleCleaned = fullText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  if (!visibleCleaned && sawReasoning && finishReason === 'length') {
    throw new Error(
      'The reasoning model exhausted its token budget thinking internally before replying. Click Retry or switch to a faster/non-reasoning model in Provider Settings.',
    );
  }

  return fullText;
}
