import { z } from 'zod';
import { AudienceLevelSchema, EdgeRelationSchema, RigorLevelSchema } from './graph';

export const CartridgeSizePresetSchema = z.enum(['focused', 'standard', 'deep']);
export type CartridgeSizePreset = z.infer<typeof CartridgeSizePresetSchema>;

export const CARTRIDGE_NODE_COUNT_BY_PRESET: Record<CartridgeSizePreset, number> = {
  focused: 8,
  standard: 12,
  deep: 16,
};

export const CartridgeGenerationRequestSchema = z.object({
  topic: z.string().trim().min(2).max(160),
  focusContext: z.string().trim().max(400).optional(),
  audienceLevel: AudienceLevelSchema.default('adult_general'),
  rigorLevel: RigorLevelSchema.optional(),
  nodeCount: z.number().int().min(4).max(20).default(12),
});
export type CartridgeGenerationRequest = z.infer<typeof CartridgeGenerationRequestSchema>;

/**
 * Structured LLM draft schema for on-the-fly knowledge space generation.
 * Deliberately omits `status`, `proficiency`, and `embedding` so the deterministic
 * schema builder ALWAYS initializes generated spaces strictly as naive (`UNVISITED`, 0 mastery)
 * without ever trusting an LLM for scores or coordinates (`AGENTS.md` §1.3).
 */
export const GeneratedCartridgeNodeSchema = z.object({
  id: z.string().trim().min(1).max(64),
  label: z.string().trim().min(1).max(120),
  summary: z.string().trim().min(1).max(400),
  domain: z.string().trim().min(1).max(64).optional(),
});
export type GeneratedCartridgeNode = z.infer<typeof GeneratedCartridgeNodeSchema>;

export const GeneratedCartridgeEdgeSchema = z.object({
  source: z.string().trim().min(1),
  target: z.string().trim().min(1),
  relation: EdgeRelationSchema.default('related'),
  weight: z.number().min(0.1).max(1).default(0.72),
});
export type GeneratedCartridgeEdge = z.infer<typeof GeneratedCartridgeEdgeSchema>;

export const GeneratedCartridgeDraftSchema = z.object({
  id: z.string().trim().min(1).max(64).optional(),
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).default(''),
  nodes: z.array(GeneratedCartridgeNodeSchema).min(3).max(20),
  edges: z.array(GeneratedCartridgeEdgeSchema).max(60).default([]),
});
export type GeneratedCartridgeDraft = z.infer<typeof GeneratedCartridgeDraftSchema>;
