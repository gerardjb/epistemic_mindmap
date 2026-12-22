import { z } from 'zod';
import { GamificationLevelSchema } from './gamification';

export const CURRENT_SCHEMA_VERSION = 1 as const;
export const MAX_CARTRIDGE_NODES = 1000 as const;
export const MAX_CARTRIDGE_EDGES = 5000 as const;

export const AudienceLevelSchema = z.enum([
  'child_elementary',
  'youth_middle_high',
  'adult_general',
  'adult_expert',
]);
export type AudienceLevel = z.infer<typeof AudienceLevelSchema>;

export const NodeStatusSchema = z.enum(['VISITED', 'UNVISITED']);
export type NodeStatus = z.infer<typeof NodeStatusSchema>;

export const ProficiencyStateSchema = z.object({
  score: z.number().min(0).max(1),
  stabilityDays: z.number().nonnegative(),
  lastReviewed: z.iso.datetime().nullable(),
  evidenceCount: z.number().int().nonnegative(),
  hasCausalExplanation: z.boolean().default(false),
});
export type ProficiencyState = z.infer<typeof ProficiencyStateSchema>;

export const KnowledgeNodeSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  summary: z.string().min(1),
  domain: z.string().min(1).optional(),
  embedding: z.array(z.number().finite()).min(1).optional(),
  status: NodeStatusSchema,
  proficiency: ProficiencyStateSchema,
  misconceptions: z.array(z.string()).default([]),
});
export type KnowledgeNode = z.infer<typeof KnowledgeNodeSchema>;

export const EdgeRelationSchema = z.enum(['prerequisite', 'analogous', 'related', 'extends']);
export type EdgeRelation = z.infer<typeof EdgeRelationSchema>;

export const KnowledgeEdgeSchema = z.object({
  source: z.string().min(1),
  target: z.string().min(1),
  relation: EdgeRelationSchema.default('related'),
  weight: z.number().min(0).max(1).default(0.5),
});
export type KnowledgeEdge = z.infer<typeof KnowledgeEdgeSchema>;

export const ProfileMetadataSchema = z.object({
  profileId: z.string().min(1),
  name: z.string().min(1),
  audienceLevel: AudienceLevelSchema,
  socraticStrict: z.boolean().default(true),
  crossSpaceAnchorsEnabled: z.boolean().default(true),
  gamificationLevel: GamificationLevelSchema.optional(),
  fogOfWarEnabled: z.boolean().default(false),
  activeGraphId: z.string().min(1),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type ProfileMetadata = z.infer<typeof ProfileMetadataSchema>;

export const GraphSchema = z
  .object({
    schemaVersion: z.number().int().positive(),
    id: z.string().min(1),
    title: z.string().min(1),
    description: z.string().default(''),
    defaultAudienceLevel: AudienceLevelSchema.default('adult_general'),
    nodes: z.array(KnowledgeNodeSchema).max(MAX_CARTRIDGE_NODES),
    edges: z.array(KnowledgeEdgeSchema).max(MAX_CARTRIDGE_EDGES),
    exportedAt: z.iso.datetime().optional(),
  })
  .superRefine((graph, ctx) => {
    const nodeIds = new Set<string>();
    for (let i = 0; i < graph.nodes.length; i += 1) {
      const node = graph.nodes[i];
      if (!node) continue;
      if (nodeIds.has(node.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['nodes', i, 'id'],
          message: `Duplicate node id "${node.id}"`,
        });
      }
      nodeIds.add(node.id);
    }

    for (let i = 0; i < graph.edges.length; i += 1) {
      const edge = graph.edges[i];
      if (!edge) continue;
      if (edge.source === edge.target) {
        ctx.addIssue({
          code: 'custom',
          path: ['edges', i, 'target'],
          message: `Self-loop edge on node "${edge.source}" is not allowed`,
        });
      }
      if (!nodeIds.has(edge.source)) {
        ctx.addIssue({
          code: 'custom',
          path: ['edges', i, 'source'],
          message: `Edge source "${edge.source}" does not match any node id`,
        });
      }
      if (!nodeIds.has(edge.target)) {
        ctx.addIssue({
          code: 'custom',
          path: ['edges', i, 'target'],
          message: `Edge target "${edge.target}" does not match any node id`,
        });
      }
    }
  });
export type KnowledgeGraph = z.infer<typeof GraphSchema>;

export const StarterCatalogSchema = z.object({
  schemaVersion: z.number().int().positive(),
  cartridges: z.array(GraphSchema).min(1),
});
export type StarterCatalog = z.infer<typeof StarterCatalogSchema>;

export function stripEmbeddingsForExport(graph: KnowledgeGraph): KnowledgeGraph {
  return {
    ...graph,
    nodes: graph.nodes.map(({ embedding: _omitted, ...nodeWithoutEmbedding }) => nodeWithoutEmbedding),
  };
}
