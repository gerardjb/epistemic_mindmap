import { z } from 'zod';
import { GamificationLevelSchema } from './gamification';
import {
  AudienceLevelSchema,
  GraphSchema,
  stripEmbeddingsForExport,
  type KnowledgeGraph,
  type ProfileMetadata,
} from './graph';
import { migrateGraphCartridge } from './migrations';
import { NodePrimerSchema } from './primer';
import { SessionRecordSchema, type SessionRecord } from './provider';
import { SpaceLinkSchema, type SpaceLink } from './spaceLink';

export const PROFILE_BACKUP_FORMAT = 'epistemic-atlas-profile-backup' as const;
export const PROFILE_BACKUP_VERSION = 1 as const;
export const MAX_PROFILE_BACKUP_BYTES = 15 * 1024 * 1024;
export const MAX_BACKUP_GRAPHS = 50;
export const MAX_BACKUP_LINKS = 200;
export const MAX_BACKUP_SESSIONS = 1000;
export const MAX_BACKUP_PRIMERS = 500;

export const BackupPrimerEntrySchema = z.object({
  graphId: z.string().min(1),
  primer: NodePrimerSchema,
});
export type BackupPrimerEntry = z.infer<typeof BackupPrimerEntrySchema>;

export const BackupProfileHeaderSchema = z.object({
  name: z.string().trim().min(1).max(80),
  audienceLevel: AudienceLevelSchema,
  socraticStrict: z.boolean().default(true),
  crossSpaceAnchorsEnabled: z.boolean().default(true),
  gamificationLevel: GamificationLevelSchema.optional(),
  fogOfWarEnabled: z.boolean().default(false),
  activeGraphId: z.string().min(1),
});
export type BackupProfileHeader = z.infer<typeof BackupProfileHeaderSchema>;

/**
 * Portable full-profile backup bundle schema (spaces + spaceLinks + sessions + primers).
 * Embeddings are stripped on export and BYOK API keys are NEVER included (`AGENTS.md` §1.1–1.2).
 */
export const ProfileBackupBundleSchema = z.object({
  format: z.literal(PROFILE_BACKUP_FORMAT),
  backupVersion: z.literal(PROFILE_BACKUP_VERSION),
  exportedAt: z.iso.datetime(),
  profile: BackupProfileHeaderSchema,
  graphs: z.array(GraphSchema).min(1).max(MAX_BACKUP_GRAPHS),
  spaceLinks: z.array(SpaceLinkSchema).max(MAX_BACKUP_LINKS).default([]),
  sessions: z.array(SessionRecordSchema).max(MAX_BACKUP_SESSIONS).default([]),
  primers: z.array(BackupPrimerEntrySchema).max(MAX_BACKUP_PRIMERS).default([]),
});
export type ProfileBackupBundle = z.infer<typeof ProfileBackupBundleSchema>;

export function serializeProfileBackup(input: {
  profile: ProfileMetadata;
  graphs: readonly KnowledgeGraph[];
  spaceLinks: readonly SpaceLink[];
  sessions: readonly SessionRecord[];
  primers: readonly BackupPrimerEntry[];
  exportedAt?: string;
}): string {
  const strippedGraphs = input.graphs.slice(0, MAX_BACKUP_GRAPHS).map((graph) =>
    stripEmbeddingsForExport(graph),
  );
  const validGraphIds = new Set(strippedGraphs.map((g) => g.id));

  const bundle = ProfileBackupBundleSchema.parse({
    format: PROFILE_BACKUP_FORMAT,
    backupVersion: PROFILE_BACKUP_VERSION,
    exportedAt: input.exportedAt ?? new Date().toISOString(),
    profile: {
      name: input.profile.name,
      audienceLevel: input.profile.audienceLevel,
      socraticStrict: input.profile.socraticStrict,
      crossSpaceAnchorsEnabled: input.profile.crossSpaceAnchorsEnabled,
      ...(input.profile.gamificationLevel
        ? { gamificationLevel: input.profile.gamificationLevel }
        : {}),
      fogOfWarEnabled: input.profile.fogOfWarEnabled,
      activeGraphId: validGraphIds.has(input.profile.activeGraphId)
        ? input.profile.activeGraphId
        : strippedGraphs[0]!.id,
    },
    graphs: strippedGraphs,
    spaceLinks: input.spaceLinks
      .filter((l) => validGraphIds.has(l.sourceGraphId) && validGraphIds.has(l.targetGraphId))
      .slice(0, MAX_BACKUP_LINKS),
    sessions: input.sessions
      .filter((s) => validGraphIds.has(s.graphId))
      .slice(-MAX_BACKUP_SESSIONS),
    primers: input.primers
      .filter((p) => validGraphIds.has(p.graphId))
      .slice(0, MAX_BACKUP_PRIMERS),
  });

  return JSON.stringify(bundle, null, 2);
}

export function deserializeProfileBackup(rawJson: string): ProfileBackupBundle {
  const byteLength = new TextEncoder().encode(rawJson).byteLength;
  if (byteLength > MAX_PROFILE_BACKUP_BYTES) {
    throw new Error(
      `Profile backup JSON exceeds the ${Math.round(
        MAX_PROFILE_BACKUP_BYTES / (1024 * 1024),
      )} MB safety limit.`,
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (error) {
    throw new Error(
      `Invalid profile backup JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Profile backup must be a JSON object.');
  }

  const record = parsed as Record<string, unknown>;
  if (record.format !== PROFILE_BACKUP_FORMAT) {
    throw new Error(
      'Unrecognized backup format. Please select a `.profile.json` backup exported from Epistemic Atlas.',
    );
  }

  const rawGraphs = Array.isArray(record.graphs) ? record.graphs : [];
  if (rawGraphs.length > MAX_BACKUP_GRAPHS) {
    throw new Error(`Profile backup exceeds the ${MAX_BACKUP_GRAPHS}-space limit.`);
  }

  const migratedGraphs = rawGraphs.map((g) => migrateGraphCartridge(g));

  return ProfileBackupBundleSchema.parse({
    ...record,
    graphs: migratedGraphs,
  });
}
