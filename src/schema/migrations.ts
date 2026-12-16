import { z } from 'zod';
import {
  CURRENT_SCHEMA_VERSION,
  GraphSchema,
  stripEmbeddingsForExport,
  type KnowledgeGraph,
} from './graph';

export class UnsupportedCartridgeVersionError extends Error {
  readonly foundVersion: number;
  readonly maxSupportedVersion: number;

  constructor(foundVersion: number, maxSupportedVersion = CURRENT_SCHEMA_VERSION) {
    super(
      `Unsupported cartridge schemaVersion ${foundVersion}. This version of Epistemic Atlas supports up to schemaVersion ${maxSupportedVersion}.`,
    );
    this.name = 'UnsupportedCartridgeVersionError';
    this.foundVersion = foundVersion;
    this.maxSupportedVersion = maxSupportedVersion;
  }
}

const LegacyProficiencyV0Schema = z.object({
  score: z.number().min(0).max(1),
  stability_days: z.number().nonnegative().optional(),
  stabilityDays: z.number().nonnegative().optional(),
  last_reviewed: z.iso.datetime().nullable().optional(),
  lastReviewed: z.iso.datetime().nullable().optional(),
  evidence_count: z.number().int().nonnegative().optional(),
  evidenceCount: z.number().int().nonnegative().optional(),
  has_causal_explanation: z.boolean().optional(),
  hasCausalExplanation: z.boolean().optional(),
});

const LegacyNodeV0Schema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  summary: z.string().min(1),
  domain: z.string().min(1).optional(),
  embedding: z.array(z.number().finite()).min(1).optional(),
  status: z.enum(['VISITED', 'UNVISITED']),
  proficiency: LegacyProficiencyV0Schema,
  misconceptions: z.array(z.string()).optional(),
});

const LegacyEdgeV0Schema = z.object({
  source: z.string().min(1),
  target: z.string().min(1),
  relation: z.enum(['prerequisite', 'analogous', 'related', 'extends']).optional(),
  weight: z.number().min(0).max(1).optional(),
});

const LegacyGraphV0Schema = z.object({
  schemaVersion: z.literal(0).optional(),
  id: z.string().min(1).default('migrated_cartridge'),
  title: z.string().min(1).default('Migrated Knowledge Atlas'),
  description: z.string().default(''),
  defaultAudienceLevel: z
    .enum(['child_elementary', 'youth_middle_high', 'adult_general', 'adult_expert'])
    .default('adult_general'),
  nodes: z.array(LegacyNodeV0Schema),
  edges: z.array(LegacyEdgeV0Schema).default([]),
  exportedAt: z.iso.datetime().optional(),
});

function migrateV0ToV1(raw: unknown): KnowledgeGraph {
  const legacy = LegacyGraphV0Schema.parse(raw);

  return GraphSchema.parse({
    schemaVersion: CURRENT_SCHEMA_VERSION,
    id: legacy.id,
    title: legacy.title,
    description: legacy.description,
    defaultAudienceLevel: legacy.defaultAudienceLevel,
    exportedAt: legacy.exportedAt,
    nodes: legacy.nodes.map((node) => ({
      id: node.id,
      label: node.label,
      summary: node.summary,
      ...(node.domain ? { domain: node.domain } : {}),
      ...(node.embedding ? { embedding: node.embedding } : {}),
      status: node.status,
      proficiency: {
        score: node.proficiency.score,
        stabilityDays: node.proficiency.stabilityDays ?? node.proficiency.stability_days ?? 0,
        lastReviewed: node.proficiency.lastReviewed ?? node.proficiency.last_reviewed ?? null,
        evidenceCount: node.proficiency.evidenceCount ?? node.proficiency.evidence_count ?? 0,
        hasCausalExplanation:
          node.proficiency.hasCausalExplanation ??
          node.proficiency.has_causal_explanation ??
          node.proficiency.score >= 0.8,
      },
      misconceptions: node.misconceptions ?? [],
    })),
    edges: legacy.edges.map((edge) => ({
      source: edge.source,
      target: edge.target,
      relation: edge.relation ?? 'related',
      weight: edge.weight ?? 0.5,
    })),
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validates and migrates any supported cartridge payload to `CURRENT_SCHEMA_VERSION`.
 * Rejects cartridges from newer unsupported versions rather than silently dropping fields.
 */
export function migrateGraphCartridge(raw: unknown): KnowledgeGraph {
  if (!isRecord(raw)) {
    throw new Error('Cartridge payload must be a JSON object.');
  }

  const rawVersion = raw.schemaVersion;

  if (rawVersion === undefined || rawVersion === 0) {
    return migrateV0ToV1(raw);
  }

  if (typeof rawVersion !== 'number' || !Number.isInteger(rawVersion) || rawVersion < 0) {
    throw new Error(`Invalid cartridge schemaVersion: ${String(rawVersion)}`);
  }

  if (rawVersion > CURRENT_SCHEMA_VERSION) {
    throw new UnsupportedCartridgeVersionError(rawVersion, CURRENT_SCHEMA_VERSION);
  }

  return GraphSchema.parse(raw);
}

export const SerializeCartridgeOptionsSchema = z.object({
  includeEmbeddings: z.boolean().default(false),
  exportedAt: z.iso.datetime().optional(),
});
export type SerializeCartridgeOptions = z.input<typeof SerializeCartridgeOptionsSchema>;

/**
 * Serializes a validated cartridge to formatted JSON.
 * Strips 384-dim `embedding` vectors by default per AGENTS.md so cartridges stay
 * small, human-inspectable, and embedding-model-agnostic.
 */
export function serializeCartridge(
  graph: KnowledgeGraph,
  options?: SerializeCartridgeOptions,
): string {
  const parsedGraph = GraphSchema.parse(graph);
  const parsedOptions = SerializeCartridgeOptionsSchema.parse(options ?? {});

  const prepared: KnowledgeGraph = {
    ...(parsedOptions.includeEmbeddings ? parsedGraph : stripEmbeddingsForExport(parsedGraph)),
    exportedAt: parsedOptions.exportedAt ?? new Date().toISOString(),
  };

  return JSON.stringify(prepared, null, 2);
}

export const MAX_CARTRIDGE_JSON_BYTES = 5 * 1024 * 1024; // 5 MiB safety ceiling

export function deserializeCartridge(json: string): KnowledgeGraph {
  const byteSize = new TextEncoder().encode(json).byteLength;
  if (byteSize > MAX_CARTRIDGE_JSON_BYTES) {
    throw new Error(
      `Cartridge file exceeds the ${Math.round(MAX_CARTRIDGE_JSON_BYTES / (1024 * 1024))} MB safety limit.`,
    );
  }
  const parsed: unknown = JSON.parse(json);
  return migrateGraphCartridge(parsed);
}
