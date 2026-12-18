import {
  deserializeCartridge,
  deserializeProfileBackup,
  serializeCartridge,
  serializeProfileBackup,
  type BackupPrimerEntry,
  type KnowledgeGraph,
  type ProfileBackupBundle,
  type ProfileMetadata,
  type SerializeCartridgeOptions,
  type SessionRecord,
  type SpaceLink,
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

/**
 * Exports an entire profile (all spaces, spaceLinks, session history, cached primers)
 * with all embeddings stripped and zero BYOK API keys included.
 */
export function exportProfileBackupJson(input: {
  profile: ProfileMetadata;
  graphs: readonly KnowledgeGraph[];
  spaceLinks: readonly SpaceLink[];
  sessions: readonly SessionRecord[];
  primers: readonly BackupPrimerEntry[];
  exportedAt?: string;
}): string {
  return serializeProfileBackup(input);
}

/**
 * Validates and migrates a `.profile.json` backup bundle string.
 */
export function parseProfileBackupJson(rawJson: string): ProfileBackupBundle {
  return deserializeProfileBackup(rawJson);
}

/**
 * Triggers a browser download of a portable `.profile.json` full-profile backup bundle.
 */
export function downloadProfileBackupFile(profileName: string, backupJson: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const safeSlug =
    profileName.replace(/[^a-z0-9_-]+/gi, '_').replace(/^_+|_+$/g, '').toLowerCase() || 'profile';
  const blob = new Blob([backupJson], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${safeSlug}.profile.json`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
