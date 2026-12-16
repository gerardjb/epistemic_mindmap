import { useMemo, useState } from 'react';
import { geoGraticule10, geoMercator, geoNaturalEarth1, geoPath, type GeoPermissibleObjects } from 'd3-geo';
import { Globe2 } from 'lucide-react';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import rawWorldAtlas from 'world-atlas/countries-110m.json';
import type { MapRegion, MapVisualBlock, VisualColor } from '../../schema';

const ROUTE_STROKE: Record<VisualColor, string> = {
  indigo: '#6366f1',
  emerald: '#10b981',
  amber: '#f59e0b',
  rose: '#f43f5e',
  sky: '#0ea5e9',
};

const ROUTE_DOT_CLASS: Record<VisualColor, string> = {
  indigo: 'bg-indigo-500',
  emerald: 'bg-emerald-500',
  amber: 'bg-amber-500',
  rose: 'bg-rose-500',
  sky: 'bg-sky-500',
};

const REGION_BOUNDS: Record<Exclude<MapRegion, 'custom' | 'world'>, { lon: [number, number]; lat: [number, number] }> = {
  eurasia: { lon: [-10, 125], lat: [5, 58] },
  mediterranean: { lon: [-8, 42], lat: [28, 48] },
  europe: { lon: [-12, 42], lat: [35, 65] },
  asia: { lon: [55, 145], lat: [0, 55] },
  middle_east: { lon: [25, 70], lat: [12, 44] },
  africa: { lon: [-20, 55], lat: [-36, 38] },
  americas: { lon: [-135, -32], lat: [-56, 65] },
};

const SVG_WIDTH = 560;
const SVG_HEIGHT = 300;

// Decode the bundled 110m Natural Earth world TopoJSON once at module load (100% offline).
const WORLD_TOPOLOGY = rawWorldAtlas as unknown as Topology<{
  countries: GeometryCollection;
}>;
const COUNTRIES_GEO = feature(WORLD_TOPOLOGY, WORLD_TOPOLOGY.objects.countries);
const GRATICULE = geoGraticule10();

function buildFitFeature(block: MapVisualBlock): GeoPermissibleObjects | null {
  if (block.region === 'world' && !block.bounds) {
    return null;
  }

  let minLon: number;
  let maxLon: number;
  let minLat: number;
  let maxLat: number;

  if (block.bounds) {
    [minLon, maxLon] = block.bounds.lon;
    [minLat, maxLat] = block.bounds.lat;
  } else if (block.region !== 'custom' && block.region !== 'world') {
    const preset = REGION_BOUNDS[block.region];
    [minLon, maxLon] = preset.lon;
    [minLat, maxLat] = preset.lat;
  } else {
    const allCoords: Array<[number, number]> = [
      ...block.markers.map((m): [number, number] => [m.lon, m.lat]),
      ...block.routes.flatMap((r) => r.coordinates),
    ];
    minLon = Math.min(...allCoords.map((c) => c[0]));
    maxLon = Math.max(...allCoords.map((c) => c[0]));
    minLat = Math.min(...allCoords.map((c) => c[1]));
    maxLat = Math.max(...allCoords.map((c) => c[1]));
  }

  // Ensure every marker/route point is included inside the fitted bounding box with breathing room
  const allPoints: Array<[number, number]> = [
    ...block.markers.map((m): [number, number] => [m.lon, m.lat]),
    ...block.routes.flatMap((r) => r.coordinates),
  ];
  for (const [lon, lat] of allPoints) {
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }

  const lonPad = Math.max(6, (maxLon - minLon) * 0.12);
  const latPad = Math.max(5, (maxLat - minLat) * 0.14);

  const clampedMinLon = Math.max(-179, minLon - lonPad);
  const clampedMaxLon = Math.min(179, maxLon + lonPad);
  const clampedMinLat = Math.max(-75, minLat - latPad);
  const clampedMaxLat = Math.min(78, maxLat + latPad);

  return {
    type: 'MultiPoint',
    coordinates: [
      [clampedMinLon, clampedMinLat],
      [clampedMaxLon, clampedMaxLat],
      [clampedMinLon, clampedMaxLat],
      [clampedMaxLon, clampedMinLat],
    ],
  };
}

export type MapBlockProps = {
  block: MapVisualBlock;
};

export function MapBlock({ block }: MapBlockProps) {
  const [activeMarkerIdx, setActiveMarkerIdx] = useState<number | null>(null);

  const { pathGenerator, projection } = useMemo(() => {
    const fitObj = buildFitFeature(block);
    const proj =
      fitObj === null
        ? geoNaturalEarth1().fitExtent(
            [
              [10, 10],
              [SVG_WIDTH - 10, SVG_HEIGHT - 10],
            ],
            COUNTRIES_GEO as unknown as GeoPermissibleObjects,
          )
        : geoMercator().fitExtent(
            [
              [22, 22],
              [SVG_WIDTH - 22, SVG_HEIGHT - 22],
            ],
            fitObj,
          );
    return {
      projection: proj,
      pathGenerator: geoPath(proj),
    };
  }, [block]);

  const graticulePath = useMemo(() => pathGenerator(GRATICULE) ?? '', [pathGenerator]);
  const landPath = useMemo(
    () => pathGenerator(COUNTRIES_GEO as unknown as GeoPermissibleObjects) ?? '',
    [pathGenerator],
  );

  const routePaths = useMemo(
    () =>
      block.routes.map((route) => ({
        route,
        d:
          pathGenerator({
            type: 'LineString',
            coordinates: route.coordinates,
          }) ?? '',
      })),
    [block.routes, pathGenerator],
  );

  const projectedMarkers = useMemo(
    () =>
      block.markers
        .map((marker, idx) => {
          const coords = projection([marker.lon, marker.lat]);
          if (!coords) return null;
          return { marker, idx, x: coords[0], y: coords[1] };
        })
        .filter((item): item is NonNullable<typeof item> => Boolean(item)),
    [block.markers, projection],
  );

  const activeMarker =
    activeMarkerIdx !== null ? block.markers[activeMarkerIdx] ?? null : null;

  return (
    <figure className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-950/70">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <figcaption className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
          <Globe2 className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
          <span>{block.title}</span>
        </figcaption>

        {block.routes.length > 0 && (
          <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-slate-600 dark:text-slate-300">
            {block.routes.map((r) => (
              <span key={r.label} className="inline-flex items-center gap-1">
                <span className={`h-2 w-2 rounded-full ${ROUTE_DOT_CLASS[r.color]}`} />
                <span>{r.label}</span>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Offline Natural Earth 110m Vector Map */}
      <div className="relative overflow-hidden rounded-lg border border-slate-200/90 bg-sky-50/75 dark:border-slate-800 dark:bg-slate-900">
        <svg
          viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
          className="h-auto w-full select-none"
          role="img"
          aria-label={block.title}
        >
          {/* Subtle graticule */}
          <path
            d={graticulePath}
            fill="none"
            className="stroke-sky-300/45 dark:stroke-slate-700/50"
            strokeWidth={0.6}
          />

          {/* Landmasses */}
          <path
            d={landPath}
            className="fill-slate-200/90 stroke-slate-300 dark:fill-slate-800 dark:stroke-slate-700"
            strokeWidth={0.7}
          />

          {/* Geodesic routes */}
          {routePaths.map(({ route, d }, idx) => (
            <path
              key={`route-${idx}`}
              d={d}
              fill="none"
              stroke={ROUTE_STROKE[route.color]}
              strokeWidth={2.2}
              strokeDasharray={route.dashed ? '5 4' : undefined}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={0.9}
            />
          ))}

          {/* Interactive city/site markers */}
          {projectedMarkers.map(({ marker, idx, x, y }) => {
            const isPrimary = marker.emphasis === 'primary';
            const isActive = activeMarkerIdx === idx;
            return (
              <g
                key={`marker-${idx}`}
                className="cursor-pointer"
                onMouseEnter={() => setActiveMarkerIdx(idx)}
                onMouseLeave={() => setActiveMarkerIdx((prev) => (prev === idx ? null : prev))}
                onClick={() => setActiveMarkerIdx((prev) => (prev === idx ? null : idx))}
              >
                {isActive && (
                  <circle
                    cx={x}
                    cy={y}
                    r={isPrimary ? 10 : 8}
                    className="fill-indigo-500/25 dark:fill-indigo-400/30"
                  />
                )}
                <circle
                  cx={x}
                  cy={y}
                  r={isPrimary ? 4.5 : 3.4}
                  className={
                    isPrimary
                      ? 'fill-indigo-600 stroke-white dark:fill-indigo-400 dark:stroke-slate-950'
                      : 'fill-sky-600 stroke-white dark:fill-sky-400 dark:stroke-slate-950'
                  }
                  strokeWidth={1.5}
                />
                <text
                  x={x}
                  y={y - 7.5}
                  textAnchor="middle"
                  className="fill-slate-900 text-[9.5px] font-semibold paint-order-stroke stroke-white/90 stroke-[2.5px] dark:fill-slate-100 dark:stroke-slate-950/90"
                  style={{ paintOrder: 'stroke' }}
                >
                  {marker.label}
                </text>
              </g>
            );
          })}
        </svg>

        {activeMarker && (
          <div className="pointer-events-none absolute bottom-2 left-2 max-w-[75%] rounded-lg border border-slate-200/90 bg-white/94 px-2.5 py-1.5 text-[11px] shadow-sm backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/92">
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              {activeMarker.label}{' '}
              <span className="font-mono text-[10px] font-normal text-slate-500 dark:text-slate-400">
                ({activeMarker.lat.toFixed(1)}°, {activeMarker.lon.toFixed(1)}°)
              </span>
            </div>
            {activeMarker.note && (
              <p className="mt-0.5 text-[10.5px] text-slate-600 dark:text-slate-300">
                {activeMarker.note}
              </p>
            )}
          </div>
        )}
      </div>

      {block.caption && (
        <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
          {block.caption}
        </p>
      )}
    </figure>
  );
}

export default MapBlock;
