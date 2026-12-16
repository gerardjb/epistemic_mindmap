import type {
  EmbedItemInput,
  EmbedderProgressStage,
  EmbedderWorkerRequest,
  EmbedderWorkerResponse,
} from '../engine';

export type WorkerLike = {
  postMessage: (message: EmbedderWorkerRequest) => void;
  addEventListener: (
    type: 'message' | 'error',
    listener: (event: MessageEvent<EmbedderWorkerResponse> | ErrorEvent) => void,
  ) => void;
  removeEventListener: (
    type: 'message' | 'error',
    listener: (event: MessageEvent<EmbedderWorkerResponse> | ErrorEvent) => void,
  ) => void;
  terminate: () => void;
};

export type EmbedderProgressEvent = {
  stage: EmbedderProgressStage;
  progress: number;
  file?: string;
  completed?: number;
  total?: number;
};

export type EmbedderStatus = {
  state: 'idle' | 'loading_model' | 'embedding' | 'ready' | 'unavailable';
  progress: number;
  embeddedCount: number;
  totalCount: number;
  detail?: string;
};

export type EmbedderClient = {
  readonly isSupported: boolean;
  warmup(onProgress?: (event: EmbedderProgressEvent) => void): Promise<void>;
  embedBatch(
    items: EmbedItemInput[],
    onProgress?: (event: EmbedderProgressEvent) => void,
  ): Promise<Record<string, number[]>>;
  embedSingle(
    text: string,
    onProgress?: (event: EmbedderProgressEvent) => void,
  ): Promise<number[]>;
  dispose(): void;
};

type PendingRequest = {
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
  onProgress?: (event: EmbedderProgressEvent) => void;
  timerId?: ReturnType<typeof setTimeout>;
};

const DEFAULT_INACTIVITY_TIMEOUT_MS = 45_000;

let requestCounter = 0;

function nextRequestId(): string {
  requestCounter += 1;
  return `emb_${Date.now().toString(36)}_${requestCounter}`;
}

function createBrowserEmbedderWorker(): WorkerLike {
  return new Worker(new URL('../engine/embedder.worker.ts', import.meta.url), {
    type: 'module',
  }) as unknown as WorkerLike;
}

/**
 * Typed RPC client for `src/engine/embedder.worker.ts`.
 * Keeps `@huggingface/transformers` completely off the main UI thread.
 */
export function createEmbedderClient(options?: {
  createWorker?: () => WorkerLike;
  inactivityTimeoutMs?: number;
}): EmbedderClient {
  const inactivityTimeoutMs = options?.inactivityTimeoutMs ?? DEFAULT_INACTIVITY_TIMEOUT_MS;
  const canCreateWorker =
    typeof options?.createWorker === 'function' || typeof Worker !== 'undefined';

  if (!canCreateWorker) {
    return {
      isSupported: false,
      async warmup() {
        throw new Error('Web Workers are not available in this environment.');
      },
      async embedBatch() {
        throw new Error('Web Workers are not available in this environment.');
      },
      async embedSingle() {
        throw new Error('Web Workers are not available in this environment.');
      },
      dispose() {},
    };
  }

  let worker: WorkerLike | null = null;
  const pending = new Map<string, PendingRequest>();

  const clearTimer = (entry: PendingRequest) => {
    if (entry.timerId !== undefined) {
      clearTimeout(entry.timerId);
      entry.timerId = undefined;
    }
  };

  const resetWorker = () => {
    if (worker) {
      worker.removeEventListener('message', handleMessage);
      worker.removeEventListener('error', handleError);
      try {
        worker.terminate();
      } catch {
        // Ignore terminate errors on already-dead workers
      }
      worker = null;
    }
  };

  const armTimeout = (requestId: string, entry: PendingRequest) => {
    clearTimer(entry);
    if (inactivityTimeoutMs <= 0) return;
    entry.timerId = setTimeout(() => {
      const active = pending.get(requestId);
      if (!active) return;
      pending.delete(requestId);
      clearTimer(active);
      // Reset the worker if no other requests are actively running or if it appears hung
      resetWorker();
      for (const [otherId, otherEntry] of pending.entries()) {
        pending.delete(otherId);
        clearTimer(otherEntry);
        otherEntry.reject(
          new Error(`Embedding Web Worker timed out after ${inactivityTimeoutMs}ms.`),
        );
      }
      active.reject(new Error(`Embedding Web Worker timed out after ${inactivityTimeoutMs}ms.`));
    }, inactivityTimeoutMs);
  };

  const handleMessage = (event: MessageEvent<EmbedderWorkerResponse> | ErrorEvent) => {
    if (!('data' in event)) return;
    const msg = event.data;
    if (!msg || typeof msg !== 'object') return;

    const entry = pending.get(msg.requestId);
    if (!entry) return;

    if (msg.type === 'PROGRESS') {
      armTimeout(msg.requestId, entry);
      entry.onProgress?.({
        stage: msg.stage,
        progress: msg.progress,
        file: msg.file,
        completed: msg.completed,
        total: msg.total,
      });
      return;
    }

    pending.delete(msg.requestId);
    clearTimer(entry);

    if (msg.type === 'ERROR') {
      entry.reject(new Error(msg.message));
      return;
    }

    if (msg.type === 'WARMUP_DONE') {
      entry.resolve(undefined);
      return;
    }

    if (msg.type === 'EMBED_BATCH_RESULT') {
      entry.resolve(msg.embeddings);
      return;
    }

    if (msg.type === 'EMBED_SINGLE_RESULT') {
      entry.resolve(msg.embedding);
    }
  };

  const handleError = (event: MessageEvent<EmbedderWorkerResponse> | ErrorEvent) => {
    const message =
      'message' in event && typeof event.message === 'string' && event.message.length > 0
        ? event.message
        : 'Embedding Web Worker encountered an unexpected error.';

    // Terminate and clear the crashed worker so the next request spawns a clean instance.
    resetWorker();

    for (const [id, entry] of pending.entries()) {
      pending.delete(id);
      clearTimer(entry);
      entry.reject(new Error(message));
    }
  };

  const ensureWorker = (): WorkerLike => {
    if (!worker) {
      worker = options?.createWorker ? options.createWorker() : createBrowserEmbedderWorker();
      worker.addEventListener('message', handleMessage);
      worker.addEventListener('error', handleError);
    }
    return worker;
  };

  const sendRequest = <TResult>(
    buildRequest: (requestId: string) => EmbedderWorkerRequest,
    onProgress?: (event: EmbedderProgressEvent) => void,
  ): Promise<TResult> => {
    const instance = ensureWorker();
    const requestId = nextRequestId();
    return new Promise<TResult>((resolve, reject) => {
      const entry: PendingRequest = {
        resolve: resolve as (value: unknown) => void,
        reject,
        onProgress,
      };
      pending.set(requestId, entry);
      armTimeout(requestId, entry);
      try {
        instance.postMessage(buildRequest(requestId));
      } catch (err) {
        pending.delete(requestId);
        clearTimer(entry);
        resetWorker();
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  };

  return {
    isSupported: true,
    warmup(onProgress) {
      return sendRequest<void>((requestId) => ({ type: 'WARMUP', requestId }), onProgress);
    },
    embedBatch(items, onProgress) {
      if (items.length === 0) {
        return Promise.resolve({});
      }
      return sendRequest<Record<string, number[]>>(
        (requestId) => ({ type: 'EMBED_BATCH', requestId, items }),
        onProgress,
      );
    },
    embedSingle(text, onProgress) {
      return sendRequest<number[]>(
        (requestId) => ({ type: 'EMBED_SINGLE', requestId, text }),
        onProgress,
      );
    },
    dispose() {
      resetWorker();
      for (const [id, entry] of pending.entries()) {
        pending.delete(id);
        clearTimer(entry);
        entry.reject(new Error('Embedder client disposed.'));
      }
    },
  };
}

let sharedClient: EmbedderClient | null = null;

export function getDefaultEmbedderClient(): EmbedderClient {
  if (!sharedClient) {
    sharedClient = createEmbedderClient();
  }
  return sharedClient;
}
