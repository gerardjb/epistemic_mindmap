import type { ProviderId } from '../schema';
import type { EmbedderStatus } from './useAtlasState';

export const APP_VERSION = '0.4.0-dev' as const;

export type DiagnosticSnapshotInput = {
  activeProvider: ProviderId;
  activeModelId: string;
  storageBackend: 'indexeddb' | 'memory';
  embedderState: EmbedderStatus['state'];
  nodeCount: number;
  edgeCount: number;
};

/**
 * Builds a strictly non-secret JSON diagnostic snapshot for beta bug reports.
 * NEVER includes BYOK API keys, learner transcripts, or private node contents.
 */
export function buildDiagnosticSnapshot(input: DiagnosticSnapshotInput): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'unknown';
  const userAgent =
    typeof navigator !== 'undefined' && navigator.userAgent ? navigator.userAgent : 'unknown';

  return JSON.stringify(
    {
      app: 'Epistemic Atlas',
      version: APP_VERSION,
      origin,
      activeProvider: input.activeProvider,
      activeModelId: input.activeModelId,
      storageBackend: input.storageBackend,
      embedderState: input.embedderState,
      nodeCount: input.nodeCount,
      edgeCount: input.edgeCount,
      userAgent,
      timestamp: new Date().toISOString(),
    },
    null,
    2,
  );
}
