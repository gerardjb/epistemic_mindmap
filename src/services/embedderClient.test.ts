import { describe, expect, it } from 'vitest';
import type { EmbedderWorkerRequest, EmbedderWorkerResponse } from '../engine';
import {
  createEmbedderClient,
  type EmbedderProgressEvent,
  type WorkerLike,
} from './embedderClient';

function createStubWorker(
  onRequest: (req: EmbedderWorkerRequest, emit: (res: EmbedderWorkerResponse) => void) => void,
): WorkerLike & { terminated: boolean; triggerError: (msg: string) => void } {
  const messageListeners = new Set<(event: MessageEvent<EmbedderWorkerResponse>) => void>();
  const errorListeners = new Set<(event: ErrorEvent) => void>();

  const emit = (response: EmbedderWorkerResponse) => {
    const event = { data: response } as MessageEvent<EmbedderWorkerResponse>;
    for (const listener of messageListeners) {
      listener(event);
    }
  };

  return {
    terminated: false,
    triggerError(msg: string) {
      const event = { message: msg } as ErrorEvent;
      for (const listener of errorListeners) {
        listener(event);
      }
    },
    postMessage(message: EmbedderWorkerRequest) {
      queueMicrotask(() => onRequest(message, emit));
    },
    addEventListener(type, listener) {
      if (type === 'message') {
        messageListeners.add(listener as (event: MessageEvent<EmbedderWorkerResponse>) => void);
      } else {
        errorListeners.add(listener as (event: ErrorEvent) => void);
      }
    },
    removeEventListener(type, listener) {
      if (type === 'message') {
        messageListeners.delete(listener as (event: MessageEvent<EmbedderWorkerResponse>) => void);
      } else {
        errorListeners.delete(listener as (event: ErrorEvent) => void);
      }
    },
    terminate() {
      this.terminated = true;
      messageListeners.clear();
      errorListeners.clear();
    },
  };
}

describe('embedderClient typed Web Worker RPC', () => {
  it('streams model download & batch progress events and resolves 384-dim vectors', async () => {
    const stub = createStubWorker((req, emit) => {
      if (req.type === 'EMBED_BATCH') {
        emit({
          type: 'PROGRESS',
          requestId: req.requestId,
          stage: 'loading_model',
          progress: 50,
          file: 'onnx/model_quantized.onnx',
        });
        const embeddings: Record<string, number[]> = {};
        req.items.forEach((item, index) => {
          embeddings[item.id] = [index + 0.1, 0.2, 0.9];
          emit({
            type: 'PROGRESS',
            requestId: req.requestId,
            stage: 'embedding',
            progress: Math.round(((index + 1) / req.items.length) * 100),
            completed: index + 1,
            total: req.items.length,
          });
        });
        emit({
          type: 'EMBED_BATCH_RESULT',
          requestId: req.requestId,
          embeddings,
        });
      }
    });

    const client = createEmbedderClient({ createWorker: () => stub });
    const progressLog: EmbedderProgressEvent[] = [];

    const result = await client.embedBatch(
      [
        { id: 'n1', text: 'Linear Algebra' },
        { id: 'n2', text: 'Self-Attention' },
      ],
      (evt) => progressLog.push(evt),
    );

    expect(result.n1).toEqual([0.1, 0.2, 0.9]);
    expect(result.n2).toEqual([1.1, 0.2, 0.9]);
    expect(progressLog.some((p) => p.stage === 'loading_model' && p.progress === 50)).toBe(true);
    expect(progressLog.some((p) => p.stage === 'embedding' && p.completed === 2)).toBe(true);

    client.dispose();
    expect(stub.terminated).toBe(true);
  });

  it('embeds single free-form topic strings and propagates worker errors cleanly', async () => {
    const stub = createStubWorker((req, emit) => {
      if (req.type === 'EMBED_SINGLE') {
        if (req.text.includes('FAIL')) {
          emit({
            type: 'ERROR',
            requestId: req.requestId,
            message: 'Offline hub unreachable',
          });
          return;
        }
        emit({
          type: 'EMBED_SINGLE_RESULT',
          requestId: req.requestId,
          embedding: [0.5, 0.5, 0.7071],
        });
      }
    });

    const client = createEmbedderClient({ createWorker: () => stub });
    const vector = await client.embedSingle('Quantum Entanglement');
    expect(vector).toEqual([0.5, 0.5, 0.7071]);

    await expect(client.embedSingle('FAIL topic')).rejects.toThrow('Offline hub unreachable');
    client.dispose();
  });

  it('terminates crashed workers on error and spawns a clean replacement on the next call', async () => {
    let spawnCount = 0;
    const workers: Array<ReturnType<typeof createStubWorker>> = [];

    const client = createEmbedderClient({
      createWorker: () => {
        spawnCount += 1;
        const currentSpawn = spawnCount;
        const stub = createStubWorker((req, emit) => {
          if (currentSpawn === 1) {
            stub.triggerError('WASM OOM crash');
            return;
          }
          if (req.type === 'EMBED_SINGLE') {
            emit({
              type: 'EMBED_SINGLE_RESULT',
              requestId: req.requestId,
              embedding: [0.25, 0.75],
            });
          }
        });
        workers.push(stub);
        return stub;
      },
    });

    await expect(client.embedSingle('first')).rejects.toThrow('WASM OOM crash');
    expect(workers[0]?.terminated).toBe(true);

    const recovered = await client.embedSingle('second');
    expect(spawnCount).toBe(2);
    expect(recovered).toEqual([0.25, 0.75]);

    client.dispose();
  });

  it('rejects hung requests after inactivityTimeoutMs and resets the worker', async () => {
    const hungWorker = createStubWorker(() => {
      // Intentionally never responds
    });
    const client = createEmbedderClient({
      createWorker: () => hungWorker,
      inactivityTimeoutMs: 40,
    });

    await expect(client.embedSingle('stalled')).rejects.toThrow(/timed out/i);
    expect(hungWorker.terminated).toBe(true);
    client.dispose();
  });
});
