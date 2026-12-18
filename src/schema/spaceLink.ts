import { z } from 'zod';

export const SpaceLinkRelationSchema = z.enum(['remediates', 'prerequisite', 'related']);
export type SpaceLinkRelation = z.infer<typeof SpaceLinkRelationSchema>;

/**
 * Profile-scoped directional portal linking two Knowledge Spaces.
 *
 * Direction convention (matching intra-graph prerequisite edges):
 * - `remediates`: `sourceGraphId` (foundations space) remediates `targetGraphId`
 *   (optionally anchored to a specific `targetNodeId` / `targetNodeLabel`).
 * - `prerequisite`: `sourceGraphId` serves as a prerequisite space for `targetGraphId`.
 * - `related`: general manual or branched linkage between `sourceGraphId` and `targetGraphId`.
 *
 * Persisted per-profile in IndexedDB rather than inside exported `.json` cartridges
 * so shared cartridges stay self-contained and never carry dangling private references.
 */
export const SpaceLinkSchema = z
  .object({
    id: z.string().trim().min(1),
    profileId: z.string().trim().min(1),
    sourceGraphId: z.string().trim().min(1),
    targetGraphId: z.string().trim().min(1),
    targetNodeId: z.string().trim().min(1).optional(),
    targetNodeLabel: z.string().trim().min(1).max(160).optional(),
    relation: SpaceLinkRelationSchema.default('related'),
    note: z.string().trim().max(280).optional(),
    createdAt: z.iso.datetime(),
  })
  .superRefine((link, ctx) => {
    if (link.sourceGraphId === link.targetGraphId) {
      ctx.addIssue({
        code: 'custom',
        path: ['targetGraphId'],
        message: 'A Knowledge Space cannot link to itself.',
      });
    }
  });
export type SpaceLink = z.infer<typeof SpaceLinkSchema>;
