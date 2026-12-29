import { z } from 'zod';
import { AudienceLevelSchema, RigorLevelSchema } from './graph';
import { ProviderIdSchema } from './provider';
import { ChatMessageSchema } from './session';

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
    points: z.array(z.tuple([z.number().finite(), z.number().finite()])).min(1).max(500).optional(),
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
  edges: z.array(DiagramEdgeSchema).max(24).default([]),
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
    .min(2)
    .max(200),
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

export const VisualBlockTypeSchema = z.enum(['plot', 'timeline', 'diagram', 'map']);
export type VisualBlockType = z.infer<typeof VisualBlockTypeSchema>;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toFiniteNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value.trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function normalizeColor(value: unknown, fallback: VisualColor = 'indigo'): VisualColor {
  if (typeof value !== 'string') return fallback;
  const v = value.trim().toLowerCase();
  if (v === 'indigo' || v === 'emerald' || v === 'amber' || v === 'rose' || v === 'sky') {
    return v;
  }
  if (/(purple|violet|indigo|lavender)/.test(v)) return 'indigo';
  if (/(green|emerald|teal|mint|lime)/.test(v)) return 'emerald';
  if (/(amber|orange|yellow|gold|brown)/.test(v)) return 'amber';
  if (/(red|rose|pink|crimson|coral|magenta)/.test(v)) return 'rose';
  if (/(blue|sky|cyan|aqua|azure)/.test(v)) return 'sky';
  return fallback;
}

function normalizeRegion(value: unknown): MapRegion {
  if (typeof value !== 'string') return 'custom';
  const v = value.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (v === 'global' || v === 'world' || v === 'earth') return 'world';
  if (
    v === 'eurasia' ||
    v === 'mediterranean' ||
    v === 'europe' ||
    v === 'asia' ||
    v === 'middle_east' ||
    v === 'africa' ||
    v === 'americas' ||
    v === 'custom'
  ) {
    return v;
  }
  if (v.includes('america') || v === 'us' || v === 'usa') return 'americas';
  if (v.includes('mediter')) return 'mediterranean';
  if (v.includes('middle') || v.includes('levant') || v.includes('persia')) return 'middle_east';
  if (v.includes('eurasia')) return 'eurasia';
  if (v.includes('euro')) return 'europe';
  if (v.includes('asia') || v.includes('china') || v.includes('india')) return 'asia';
  if (v.includes('africa')) return 'africa';
  return 'custom';
}

function cleanRawJsonText(rawJson: string): string {
  // Strip single-line `//` comments outside quoted strings and trailing commas before `}` or `]`
  const withoutComments = rawJson.replace(/^[ \t]*\/\/.*$/gm, '');
  return withoutComments.replace(/,\s*([}\]])/g, '$1').trim();
}

function normalizeVisualCandidate(raw: Record<string, unknown>): Record<string, unknown> {
  const rawType = typeof raw.type === 'string' ? raw.type.trim().toLowerCase() : '';
  const caption =
    typeof raw.caption === 'string' && raw.caption.trim().length > 0
      ? raw.caption.trim()
      : undefined;

  if (rawType === 'map') {
    const rawMarkers = Array.isArray(raw.markers)
      ? raw.markers
      : Array.isArray(raw.points)
        ? raw.points
        : Array.isArray(raw.locations)
          ? raw.locations
          : [];

    const markers = rawMarkers
      .map((item) => {
        if (!isPlainRecord(item)) return null;
        const label = String(item.label ?? item.name ?? item.title ?? '').trim();
        const lon = toFiniteNumber(item.lon ?? item.lng ?? item.longitude);
        const lat = toFiniteNumber(item.lat ?? item.latitude);
        if (!label || lon === undefined || lat === undefined) return null;
        if (lon < -180 || lon > 180 || lat < -90 || lat > 90) return null;
        const note =
          typeof (item.note ?? item.description ?? item.summary) === 'string'
            ? String(item.note ?? item.description ?? item.summary).trim() || undefined
            : undefined;
        const rawEmph = typeof item.emphasis === 'string' ? item.emphasis.toLowerCase() : '';
        const emphasis = rawEmph === 'secondary' || rawEmph === 'minor' ? 'secondary' : 'primary';
        return { label, lon, lat, ...(note ? { note } : {}), emphasis };
      })
      .filter((m): m is NonNullable<typeof m> => Boolean(m))
      .slice(0, 12);

    const rawRoutes = Array.isArray(raw.routes) ? raw.routes : [];
    const routes = rawRoutes
      .map((item, idx) => {
        if (!isPlainRecord(item)) return null;
        const rawCoords = Array.isArray(item.coordinates)
          ? item.coordinates
          : Array.isArray(item.path)
            ? item.path
            : [];
        const coordinates: Array<[number, number]> = [];
        for (const pair of rawCoords) {
          if (Array.isArray(pair) && pair.length >= 2) {
            const lon = toFiniteNumber(pair[0]);
            const lat = toFiniteNumber(pair[1]);
            if (lon !== undefined && lat !== undefined && lon >= -180 && lon <= 180 && lat >= -90 && lat <= 90) {
              coordinates.push([lon, lat]);
            }
          } else if (isPlainRecord(pair)) {
            const lon = toFiniteNumber(pair.lon ?? pair.lng ?? pair.longitude);
            const lat = toFiniteNumber(pair.lat ?? pair.latitude);
            if (lon !== undefined && lat !== undefined && lon >= -180 && lon <= 180 && lat >= -90 && lat <= 90) {
              coordinates.push([lon, lat]);
            }
          }
        }
        if (coordinates.length < 2) return null;
        const label = String(item.label ?? item.name ?? `Route ${idx + 1}`).trim() || `Route ${idx + 1}`;
        return {
          label,
          coordinates: coordinates.slice(0, 200),
          dashed: Boolean(item.dashed),
          color: normalizeColor(item.color, 'amber'),
        };
      })
      .filter((r): r is NonNullable<typeof r> => Boolean(r))
      .slice(0, 5);

    let bounds: { lon: [number, number]; lat: [number, number] } | undefined;
    if (isPlainRecord(raw.bounds) && Array.isArray(raw.bounds.lon) && Array.isArray(raw.bounds.lat)) {
      const loLon = toFiniteNumber(raw.bounds.lon[0]);
      const hiLon = toFiniteNumber(raw.bounds.lon[1]);
      const loLat = toFiniteNumber(raw.bounds.lat[0]);
      const hiLat = toFiniteNumber(raw.bounds.lat[1]);
      if (loLon !== undefined && hiLon !== undefined && loLat !== undefined && hiLat !== undefined) {
        bounds = {
          lon: [Math.min(loLon, hiLon), Math.max(loLon, hiLon)],
          lat: [Math.min(loLat, hiLat), Math.max(loLat, hiLat)],
        };
      }
    }

    return {
      type: 'map',
      title: String(raw.title ?? 'Geographic Map').trim() || 'Geographic Map',
      ...(caption ? { caption } : {}),
      region: normalizeRegion(raw.region),
      ...(bounds ? { bounds } : {}),
      markers,
      routes,
    };
  }

  if (rawType === 'plot') {
    const rawXDomain = Array.isArray(raw.xDomain) ? raw.xDomain : [-5, 5];
    const x0 = toFiniteNumber(rawXDomain[0]) ?? -5;
    const x1 = toFiniteNumber(rawXDomain[1]) ?? 5;
    const xDomain: [number, number] = x0 < x1 ? [x0, x1] : [x0, x0 + 10];

    let yDomain: [number, number] | undefined;
    if (Array.isArray(raw.yDomain) && raw.yDomain.length >= 2) {
      const y0 = toFiniteNumber(raw.yDomain[0]);
      const y1 = toFiniteNumber(raw.yDomain[1]);
      if (y0 !== undefined && y1 !== undefined && y1 > y0) {
        yDomain = [y0, y1];
      }
    }

    const rawSliders = Array.isArray(raw.sliders) ? raw.sliders : [];
    const sliders = rawSliders
      .map((item) => {
        if (!isPlainRecord(item)) return null;
        const name = String(item.name ?? '').trim();
        const min = toFiniteNumber(item.min);
        const max = toFiniteNumber(item.max);
        const defaultValue = toFiniteNumber(item.defaultValue ?? item.default ?? item.value);
        const step = toFiniteNumber(item.step) ?? 0.1;
        if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name) || min === undefined || max === undefined) {
          return null;
        }
        const safeDef = defaultValue ?? (min + max) / 2;
        return {
          name,
          label: String(item.label ?? name).trim() || name,
          min,
          max,
          step: step > 0 ? step : 0.1,
          defaultValue: safeDef,
        };
      })
      .filter((s): s is NonNullable<typeof s> => Boolean(s))
      .slice(0, 3);

    const rawSeries = Array.isArray(raw.series) ? raw.series : [];
    const series = rawSeries
      .map((item, idx) => {
        if (!isPlainRecord(item)) return null;
        const expression =
          typeof (item.expression ?? item.fn ?? item.formula) === 'string'
            ? String(item.expression ?? item.fn ?? item.formula).trim() || undefined
            : undefined;
        const rawPoints = Array.isArray(item.points) ? item.points : [];
        const points: Array<[number, number]> = [];
        for (const p of rawPoints) {
          if (Array.isArray(p) && p.length >= 2) {
            const px = toFiniteNumber(p[0]);
            const py = toFiniteNumber(p[1]);
            if (px !== undefined && py !== undefined) points.push([px, py]);
          }
        }
        if (!expression && points.length === 0) return null;
        const rawStyle = typeof item.style === 'string' ? item.style.toLowerCase() : 'line';
        const style =
          rawStyle === 'scatter' || rawStyle === 'area' || rawStyle === 'line' ? rawStyle : 'line';
        return {
          label: String(item.label ?? item.name ?? `Series ${idx + 1}`).trim() || `Series ${idx + 1}`,
          ...(expression ? { expression } : {}),
          ...(points.length > 0 ? { points: points.slice(0, 500) } : {}),
          style,
          color: normalizeColor(item.color, idx === 0 ? 'indigo' : idx === 1 ? 'emerald' : 'amber'),
        };
      })
      .filter((s): s is NonNullable<typeof s> => Boolean(s))
      .slice(0, 4);

    const rawAnnotations = Array.isArray(raw.annotations) ? raw.annotations : [];
    const annotations = rawAnnotations
      .map((item) => {
        if (!isPlainRecord(item)) return null;
        const ax = toFiniteNumber(item.x);
        const ay = toFiniteNumber(item.y);
        const label = String(item.label ?? '').trim();
        if (ax === undefined || ay === undefined || !label) return null;
        return { x: ax, y: ay, label };
      })
      .filter((a): a is NonNullable<typeof a> => Boolean(a))
      .slice(0, 6);

    return {
      type: 'plot',
      title: String(raw.title ?? 'Interactive Plot').trim() || 'Interactive Plot',
      ...(caption ? { caption } : {}),
      xLabel: typeof raw.xLabel === 'string' && raw.xLabel.trim() ? raw.xLabel.trim() : 'x',
      yLabel: typeof raw.yLabel === 'string' && raw.yLabel.trim() ? raw.yLabel.trim() : 'y',
      xDomain,
      ...(yDomain ? { yDomain } : {}),
      sliders,
      series,
      annotations,
    };
  }

  if (rawType === 'diagram') {
    const rawLayout = typeof raw.layout === 'string' ? raw.layout.toLowerCase() : 'horizontal';
    const layout =
      rawLayout.includes('vert') || rawLayout.includes('top') || rawLayout === 'td'
        ? 'vertical'
        : rawLayout.includes('cyc') || rawLayout.includes('loop')
          ? 'cycle'
          : 'horizontal';

    const rawNodes = Array.isArray(raw.nodes) ? raw.nodes : [];
    const nodes = rawNodes
      .map((item, idx) => {
        if (!isPlainRecord(item)) return null;
        const id = String(item.id ?? `n${idx + 1}`).trim();
        const label = String(item.label ?? item.title ?? id).trim();
        if (!id || !label) return null;
        const sublabel =
          typeof (item.sublabel ?? item.subtitle ?? item.detail) === 'string'
            ? String(item.sublabel ?? item.subtitle ?? item.detail).trim() || undefined
            : undefined;
        const rawEmph = typeof item.emphasis === 'string' ? item.emphasis.toLowerCase() : '';
        const emphasis =
          rawEmph === 'anchor' || rawEmph === 'target' || rawEmph === 'neutral'
            ? rawEmph
            : 'neutral';
        return { id, label, ...(sublabel ? { sublabel } : {}), emphasis };
      })
      .filter((n): n is NonNullable<typeof n> => Boolean(n))
      .slice(0, 8);

    const rawEdges = Array.isArray(raw.edges) ? raw.edges : [];
    const edges = rawEdges
      .map((item) => {
        if (!isPlainRecord(item)) return null;
        const from = String(item.from ?? item.source ?? '').trim();
        const to = String(item.to ?? item.target ?? '').trim();
        if (!from || !to) return null;
        const label =
          typeof item.label === 'string' && item.label.trim() ? item.label.trim() : undefined;
        return { from, to, ...(label ? { label } : {}) };
      })
      .filter((e): e is NonNullable<typeof e> => Boolean(e))
      .slice(0, 24);

    return {
      type: 'diagram',
      title: String(raw.title ?? 'Concept Diagram').trim() || 'Concept Diagram',
      ...(caption ? { caption } : {}),
      layout,
      nodes,
      edges,
    };
  }

  if (rawType === 'timeline') {
    const rawEvents = Array.isArray(raw.events) ? raw.events : [];
    const events = rawEvents
      .map((item) => {
        if (!isPlainRecord(item)) return null;
        const dateLabel = String(item.dateLabel ?? item.date ?? item.year ?? '').trim();
        const title = String(item.title ?? item.label ?? '').trim();
        const summary = String(item.summary ?? item.description ?? '').trim();
        if (!dateLabel || !title || !summary) return null;
        return { dateLabel, title, summary, highlight: Boolean(item.highlight) };
      })
      .filter((e): e is NonNullable<typeof e> => Boolean(e))
      .slice(0, 8);

    return {
      type: 'timeline',
      title: String(raw.title ?? 'Timeline').trim() || 'Timeline',
      ...(caption ? { caption } : {}),
      events,
    };
  }

  return raw;
}

/**
 * Parses and strictly validates an inline `epistemic-visual` JSON payload emitted by
 * any LLM (including free/non-strict models), tolerating trailing commas, comments,
 * common color/region/layout synonyms, nullish optional fields, and coordinate aliases.
 */
export function parseVisualBlockLenient(rawJson: string): VisualBlock | null {
  try {
    const cleaned = cleanRawJsonText(rawJson);
    const parsed: unknown = JSON.parse(cleaned);
    if (!isPlainRecord(parsed)) return null;

    const direct = VisualBlockSchema.safeParse(parsed);
    if (direct.success) return direct.data;

    const normalized = normalizeVisualCandidate(parsed);
    const retry = VisualBlockSchema.safeParse(normalized);
    return retry.success ? retry.data : null;
  } catch {
    return null;
  }
}

/**
 * Persisted local-first Primer cached per `[profileId+graphId+nodeId]` in IndexedDB.
 * Stores streamed Markdown + LaTeX + inline `epistemic-visual` fenced blocks plus any
 * interactive learner-steered follow-up turns (`followUps`).
 * Viewing or steering a primer never modifies node proficiency or mastery gating.
 */
export const NodePrimerSchema = z.object({
  nodeId: z.string().min(1),
  audienceLevel: AudienceLevelSchema,
  rigorLevel: RigorLevelSchema.optional(),
  title: z.string().min(1),
  markdownBody: z.string().min(1),
  followUps: z.array(ChatMessageSchema).default([]),
  generatedByProvider: ProviderIdSchema,
  generatedAt: z.iso.datetime(),
});
export type NodePrimer = z.infer<typeof NodePrimerSchema>;
