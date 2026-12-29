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

export const RigorLevelSchema = z.enum([
  'foundations',
  'developing',
  'proficient',
  'advanced',
  'specialist',
]);
export type RigorLevel = z.infer<typeof RigorLevelSchema>;

export const RIGOR_LEVELS: readonly RigorLevel[] = [
  'foundations',
  'developing',
  'proficient',
  'advanced',
  'specialist',
] as const;

export function defaultRigorForAudience(level: AudienceLevel): RigorLevel {
  switch (level) {
    case 'child_elementary':
      return 'foundations';
    case 'youth_middle_high':
      return 'developing';
    case 'adult_general':
      return 'proficient';
    case 'adult_expert':
      return 'advanced';
  }
}

export const NodeStatusSchema = z.enum(['VISITED', 'UNVISITED']);
export type NodeStatus = z.infer<typeof NodeStatusSchema>;

export const PracticeFluencySchema = z.object({
  mcqPassed: z.boolean().default(false),
  drillPassed: z.boolean().default(false),
  bestStreak: z.number().int().nonnegative().default(0),
  lastPracticedAt: z.iso.datetime().nullable().default(null),
});
export type PracticeFluency = z.infer<typeof PracticeFluencySchema>;

export const ProficiencyStateSchema = z.object({
  score: z.number().min(0).max(1),
  stabilityDays: z.number().nonnegative(),
  lastReviewed: z.iso.datetime().nullable(),
  evidenceCount: z.number().int().nonnegative(),
  hasCausalExplanation: z.boolean().default(false),
  practiceFluency: PracticeFluencySchema.optional(),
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
    rigorLevel: RigorLevelSchema.optional(),
    adaptiveRigor: z.boolean().optional(),
    rigorUpdatedAt: z.iso.datetime().optional(),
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

export type SanitizePrerequisiteEdgesResult = {
  edges: KnowledgeEdge[];
  downgradedCount: number;
};

/**
 * Pure DFS cycle sanitizer over directed `"prerequisite"` edges (`source -> target`).
 * Preserves edge order; if a `"prerequisite"` edge would close a directed cycle
 * (including a 2-cycle `A -> B` and `B -> A`), downgrades its `relation` to `"related"`
 * rather than deleting the edge so graph connectivity is preserved and the prerequisite
 * subgraph is guaranteed to be a strict DAG.
 */
export function sanitizePrerequisiteEdges(
  edges: readonly KnowledgeEdge[],
): SanitizePrerequisiteEdgesResult {
  const prereqAdj = new Map<string, string[]>();
  const sanitized: KnowledgeEdge[] = [];
  let downgradedCount = 0;

  const canReach = (start: string, target: string): boolean => {
    if (start === target) return true;
    const visited = new Set<string>([start]);
    const stack: string[] = [start];
    while (stack.length > 0) {
      const curr = stack.pop()!;
      const nexts = prereqAdj.get(curr);
      if (!nexts) continue;
      for (const next of nexts) {
        if (next === target) return true;
        if (!visited.has(next)) {
          visited.add(next);
          stack.push(next);
        }
      }
    }
    return false;
  };

  for (const edge of edges) {
    if (edge.relation !== 'prerequisite') {
      sanitized.push(edge);
      continue;
    }

    if (edge.source === edge.target || canReach(edge.target, edge.source)) {
      sanitized.push({
        ...edge,
        relation: 'related',
      });
      downgradedCount += 1;
    } else {
      sanitized.push(edge);
      const list = prereqAdj.get(edge.source);
      if (list) {
        list.push(edge.target);
      } else {
        prereqAdj.set(edge.source, [edge.target]);
      }
    }
  }

  return { edges: sanitized, downgradedCount };
}

/**
 * Returns all nodes in the graph with zero incoming `"prerequisite"` edges
 * ("Start Here" entry roots). Guaranteed non-empty on any non-empty DAG.
 */
export function findPrerequisiteRoots(graph: KnowledgeGraph): KnowledgeNode[] {
  const hasIncomingPrereq = new Set<string>();
  for (const edge of graph.edges) {
    if (edge.relation === 'prerequisite') {
      hasIncomingPrereq.add(edge.target);
    }
  }
  return graph.nodes.filter((node) => !hasIncomingPrereq.has(node.id));
}
