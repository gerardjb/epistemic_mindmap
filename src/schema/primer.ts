import { z } from 'zod';
import { AudienceLevelSchema } from './graph';
import { ProviderIdSchema } from './provider';

export const VisualColorSchema = z.enum(['indigo', 'emerald', 'amber', 'rose', 'sky']);
export type VisualColor = z.infer<typeof VisualColorSchema>;

export const PlotSliderSchema = z.object({
  name: z
    .string()
    .min(1)
    .max(16)
    .regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/, 'Slider parameter name must be a valid identifier'),
  label: z.string().min(1),
  min: z.number().finite(),
  max: z.number().finite(),
  step: z.number().positive().finite().default(0.1),
  defaultValue: z.number().finite(),
});
export type PlotSlider = z.infer<typeof PlotSliderSchema>;

export const PlotSeriesSchema = z
  .object({
    label: z.string().min(1),
    expression: z.string().min(1).optional(),
    points: z.array(z.tuple([z.number().finite(), z.number().finite()])).min(1).optional(),
    style: z.enum(['line', 'scatter', 'area']).default('line'),
    color: VisualColorSchema.default('indigo'),
  })
  .refine((series) => Boolean(series.expression) || Boolean(series.points?.length), {
    message: 'Plot series must provide either an expression or explicit points.',
  });
export type PlotSeries = z.infer<typeof PlotSeriesSchema>;

export const PlotAnnotationSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  label: z.string().min(1),
});
export type PlotAnnotation = z.infer<typeof PlotAnnotationSchema>;

export const PlotVisualBlockSchema = z.object({
  type: z.literal('plot'),
  title: z.string().min(1),
  caption: z.string().optional(),
  xLabel: z.string().default('x'),
  yLabel: z.string().default('y'),
  xDomain: z.tuple([z.number().finite(), z.number().finite()]),
  yDomain: z.tuple([z.number().finite(), z.number().finite()]).optional(),
  sliders: z.array(PlotSliderSchema).max(3).default([]),
  series: z.array(PlotSeriesSchema).min(1).max(4),
  annotations: z.array(PlotAnnotationSchema).max(6).default([]),
});
export type PlotVisualBlock = z.infer<typeof PlotVisualBlockSchema>;

export const TimelineEventSchema = z.object({
  dateLabel: z.string().min(1),
  title: z.string().min(1),
  summary: z.string().min(1),
  highlight: z.boolean().default(false),
});
export type TimelineEvent = z.infer<typeof TimelineEventSchema>;

export const TimelineVisualBlockSchema = z.object({
  type: z.literal('timeline'),
  title: z.string().min(1),
  caption: z.string().optional(),
  events: z.array(TimelineEventSchema).min(2).max(8),
});
export type TimelineVisualBlock = z.infer<typeof TimelineVisualBlockSchema>;

export const DiagramNodeSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  sublabel: z.string().optional(),
  emphasis: z.enum(['anchor', 'target', 'neutral']).default('neutral'),
});
export type DiagramNode = z.infer<typeof DiagramNodeSchema>;

export const DiagramEdgeSchema = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
  label: z.string().optional(),
});
export type DiagramEdge = z.infer<typeof DiagramEdgeSchema>;

export const DiagramVisualBlockSchema = z.object({
  type: z.literal('diagram'),
  title: z.string().min(1),
  caption: z.string().optional(),
  layout: z.enum(['horizontal', 'vertical', 'cycle']).default('horizontal'),
  nodes: z.array(DiagramNodeSchema).min(2).max(8),
  edges: z.array(DiagramEdgeSchema).default([]),
});
export type DiagramVisualBlock = z.infer<typeof DiagramVisualBlockSchema>;

export const VisualBlockSchema = z.discriminatedUnion('type', [
  PlotVisualBlockSchema,
  TimelineVisualBlockSchema,
  DiagramVisualBlockSchema,
]);
export type VisualBlock = z.infer<typeof VisualBlockSchema>;

export const PrimerSectionSchema = z.object({
  heading: z.string().min(1),
  bodyMarkdown: z.string().min(1),
});
export type PrimerSection = z.infer<typeof PrimerSectionSchema>;

export const PrimerWorkedExampleSchema = z.object({
  title: z.string().min(1),
  contentMarkdown: z.string().min(1),
});
export type PrimerWorkedExample = z.infer<typeof PrimerWorkedExampleSchema>;

/**
 * Structured expository primer emitted by `primerAgent` before metadata stamping.
 */
export const GeneratedPrimerPayloadSchema = z.object({
  title: z.string().min(1),
  bridgeFromAnchors: z.string().min(1),
  sections: z.array(PrimerSectionSchema).min(1).max(4),
  workedExample: PrimerWorkedExampleSchema,
  commonPitfall: z.string().min(1),
  visuals: z.array(VisualBlockSchema).max(2).default([]),
  selfCheckPrompt: z.string().min(1),
});
export type GeneratedPrimerPayload = z.infer<typeof GeneratedPrimerPayloadSchema>;

/**
 * Persisted local-first Primer cached per `[profileId+graphId+nodeId]` in IndexedDB.
 * Viewing a primer never modifies node proficiency or mastery gating.
 */
export const NodePrimerSchema = GeneratedPrimerPayloadSchema.extend({
  nodeId: z.string().min(1),
  audienceLevel: AudienceLevelSchema,
  generatedByProvider: ProviderIdSchema,
  generatedAt: z.iso.datetime(),
});
export type NodePrimer = z.infer<typeof NodePrimerSchema>;
