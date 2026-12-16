import type { KnowledgeNode } from '../schema';

export const EMBEDDING_MODEL_ID = 'Xenova/all-MiniLM-L6-v2' as const;
export const EMBEDDING_DIMENSION = 384 as const;

export type EmbedItemInput = {
  id: string;
  text: string;
};

export type EmbedderWorkerRequest =
  | {
      type: 'WARMUP';
      requestId: string;
    }
  | {
      type: 'EMBED_BATCH';
      requestId: string;
      items: EmbedItemInput[];
    }
  | {
      type: 'EMBED_SINGLE';
      requestId: string;
      text: string;
    };

export type EmbedderProgressStage = 'loading_model' | 'embedding' | 'ready';

export type EmbedderWorkerResponse =
  | {
      type: 'PROGRESS';
      requestId: string;
      stage: EmbedderProgressStage;
      /** 0..100 */
      progress: number;
      file?: string;
      completed?: number;
      total?: number;
    }
  | {
      type: 'WARMUP_DONE';
      requestId: string;
      modelId: string;
      dimension: number;
    }
  | {
      type: 'EMBED_BATCH_RESULT';
      requestId: string;
      embeddings: Record<string, number[]>;
    }
  | {
      type: 'EMBED_SINGLE_RESULT';
      requestId: string;
      embedding: number[];
    }
  | {
      type: 'ERROR';
      requestId: string;
      message: string;
    };

/**
 * Deterministic text representation used to embed any KnowledgeNode into 384-dim space.
 */
export function buildNodeEmbeddingText(
  node: Pick<KnowledgeNode, 'label' | 'summary' | 'domain'>,
): string {
  const parts = [node.label.trim()];
  if (node.domain && node.domain.trim().length > 0) {
    parts.push(`(${node.domain.trim()})`);
  }
  if (node.summary.trim().length > 0) {
    parts.push(`— ${node.summary.trim()}`);
  }
  return parts.join(' ');
}
