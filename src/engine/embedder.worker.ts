import {
  env,
  pipeline,
  type FeatureExtractionPipeline,
  type ProgressInfo,
} from '@huggingface/transformers';
import {
  EMBEDDING_DIMENSION,
  EMBEDDING_MODEL_ID,
  type EmbedderWorkerRequest,
  type EmbedderWorkerResponse,
} from './embedderProtocol';

// Configure transformers.js strictly for browser Web Worker execution (no local filesystem probes).
env.allowLocalModels = false;
env.useBrowserCache = true;

let extractorPromise: Promise<FeatureExtractionPipeline> | null = null;
let modelLoaded = false;

function postResponse(message: EmbedderWorkerResponse): void {
  self.postMessage(message);
}

function getSingletonExtractor(requestId: string): Promise<FeatureExtractionPipeline> {
  if (!extractorPromise) {
    extractorPromise = pipeline('feature-extraction', EMBEDDING_MODEL_ID, {
      dtype: 'q8',
      progress_callback: (info: ProgressInfo) => {
        if (info.status === 'progress' && typeof info.progress === 'number') {
          postResponse({
            type: 'PROGRESS',
            requestId,
            stage: 'loading_model',
            progress: Math.max(0, Math.min(100, Math.round(info.progress))),
            file: 'file' in info ? info.file : undefined,
          });
        } else if (info.status === 'ready') {
          modelLoaded = true;
          postResponse({
            type: 'PROGRESS',
            requestId,
            stage: 'ready',
            progress: 100,
          });
        }
      },
    }).catch((error: unknown) => {
      // Reset singleton on transient download error so a later retry can succeed.
      extractorPromise = null;
      modelLoaded = false;
      throw error;
    });
  }
  return extractorPromise;
}

async function computeNormalizedEmbedding(
  extractor: FeatureExtractionPipeline,
  text: string,
): Promise<number[]> {
  const output = await extractor(text, {
    pooling: 'mean',
    normalize: true,
  });

  const rawData = output.data as Float32Array | number[];
  const vector = Array.from(rawData, (val) => Number(val));
  if (vector.length === 0) {
    throw new Error('Embedding model returned an empty vector.');
  }
  return vector;
}

self.addEventListener('message', async (event: MessageEvent<EmbedderWorkerRequest>) => {
  const req = event.data;
  if (!req || typeof req !== 'object') return;

  try {
    if (!modelLoaded) {
      postResponse({
        type: 'PROGRESS',
        requestId: req.requestId,
        stage: 'loading_model',
        progress: 0,
      });
    }

    const extractor = await getSingletonExtractor(req.requestId);
    modelLoaded = true;

    if (req.type === 'WARMUP') {
      postResponse({
        type: 'WARMUP_DONE',
        requestId: req.requestId,
        modelId: EMBEDDING_MODEL_ID,
        dimension: EMBEDDING_DIMENSION,
      });
      return;
    }

    if (req.type === 'EMBED_SINGLE') {
      const embedding = await computeNormalizedEmbedding(extractor, req.text);
      postResponse({
        type: 'EMBED_SINGLE_RESULT',
        requestId: req.requestId,
        embedding,
      });
      return;
    }

    if (req.type === 'EMBED_BATCH') {
      const embeddings: Record<string, number[]> = {};
      const total = req.items.length;

      for (let i = 0; i < total; i += 1) {
        const item = req.items[i]!;
        embeddings[item.id] = await computeNormalizedEmbedding(extractor, item.text);
        postResponse({
          type: 'PROGRESS',
          requestId: req.requestId,
          stage: 'embedding',
          progress: total === 0 ? 100 : Math.round(((i + 1) / total) * 100),
          completed: i + 1,
          total,
        });
      }

      postResponse({
        type: 'EMBED_BATCH_RESULT',
        requestId: req.requestId,
        embeddings,
      });
    }
  } catch (error) {
    postResponse({
      type: 'ERROR',
      requestId: req.requestId,
      message: error instanceof Error ? error.message : String(error),
    });
  }
});
