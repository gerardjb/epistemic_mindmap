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

export const MapRegionSchema = z.enum([
  'world',
  'eurasia',
  'mediterranean',
  'europe',
  'asia',
  'middle_east',
  'africa',
  'americas',
  'custom',
]);
export type MapRegion = z.infer<typeof MapRegionSchema>;

export const MapMarkerSchema = z.object({
  label: z.string().min(1),
  lon: z.number().min(-180).max(180),
  lat: z.number().min(-90).max(90),
  note: z.string().optional(),
  emphasis: z.enum(['primary', 'secondary']).default('primary'),
});
export type MapMarker = z.infer<typeof MapMarkerSchema>;

export const MapRouteSchema = z.object({
  label: z.string().min(1),
  coordinates: z
    .array(z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]))
    .min(2),
  dashed: z.boolean().default(false),
  color: VisualColorSchema.default('amber'),
});
export type MapRoute = z.infer<typeof MapRouteSchema>;

export const MapVisualBlockSchema = z.object({
  type: z.literal('map'),
  title: z.string().min(1),
  caption: z.string().optional(),
  region: MapRegionSchema.default('world'),
  bounds: z
    .object({
      lon: z.tuple([z.number().min(-180).max(180), z.number().min(-180).max(180)]),
      lat: z.tuple([z.number().min(-90).max(90), z.number().min(-90).max(90)]),
    })
    .optional(),
  markers: z.array(MapMarkerSchema).min(1).max(12),
  routes: z.array(MapRouteSchema).max(5).default([]),
});
export type MapVisualBlock = z.infer<typeof MapVisualBlockSchema>;

export const VisualBlockSchema = z.discriminatedUnion('type', [
  PlotVisualBlockSchema,
  TimelineVisualBlockSchema,
  DiagramVisualBlockSchema,
  MapVisualBlockSchema,
]);
export type VisualBlock = z.infer<typeof VisualBlockSchema>;

/**
 * Persisted local-first Primer cached per `[profileId+graphId+nodeId]` in IndexedDB.
 * Stores streamed Markdown + LaTeX + inline `epistemic-visual` fenced blocks so
 * learners start reading on token 1 without waiting for a monolithic JSON payload.
 * Viewing a primer never modifies node proficiency or mastery gating.
 */
export const NodePrimerSchema = z.object({
  nodeId: z.string().min(1),
  audienceLevel: AudienceLevelSchema,
  title: z.string().min(1),
  markdownBody: z.string().min(1),
  generatedByProvider: ProviderIdSchema,
  generatedAt: z.iso.datetime(),
});
export type NodePrimer = z.infer<typeof NodePrimerSchema>;
