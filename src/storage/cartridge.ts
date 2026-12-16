import {
  deserializeCartridge,
  serializeCartridge,
  type KnowledgeGraph,
  type SerializeCartridgeOptions,
} from '../schema';

/**
 * Exports a KnowledgeGraph as a portable, human-inspectable `.json` cartridge.
 * Strips 384-dim `embedding` arrays by default and never includes BYOK API keys.
 */
export function exportCartridgeJson(
  graph: KnowledgeGraph,
  options?: SerializeCartridgeOptions,
): string {
  return serializeCartridge(graph, {
    includeEmbeddings: false,
    ...options,
  });
}

/**
 * Imports and validates a standalone `.json` cartridge string, running schema migrations
 * when loading older cartridge versions.
 */
export function importCartridgeJson(rawJson: string): KnowledgeGraph {
  return deserializeCartridge(rawJson);
}

/**
 * Triggers a browser file download of a stripped `.json` cartridge.
 */
export function downloadCartridgeFile(graph: KnowledgeGraph): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const json = exportCartridgeJson(graph);
  const safeSlug = graph.id.replace(/[^a-z0-9_-]+/gi, '_').toLowerCase() || 'atlas';
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${safeSlug}.cartridge.json`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
