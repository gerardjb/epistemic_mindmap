import { useMemo, useState, type MouseEvent } from 'react';
import { RotateCcw, SlidersHorizontal } from 'lucide-react';
import type { PlotVisualBlock, VisualColor } from '../../schema';
import { sampleFunctionSeries } from '../../services/usePrimer';

const COLOR_STROKE: Record<VisualColor, string> = {
  indigo: '#6366f1',
  emerald: '#10b981',
  amber: '#f59e0b',
  rose: '#f43f5e',
  sky: '#0ea5e9',
};

const COLOR_FILL: Record<VisualColor, string> = {
  indigo: 'rgba(99, 102, 241, 0.16)',
  emerald: 'rgba(16, 185, 129, 0.16)',
  amber: 'rgba(245, 158, 11, 0.16)',
  rose: 'rgba(244, 63, 94, 0.16)',
  sky: 'rgba(14, 165, 233, 0.16)',
};

const COLOR_DOT_CLASS: Record<VisualColor, string> = {
  indigo: 'bg-indigo-500',
  emerald: 'bg-emerald-500',
  amber: 'bg-amber-500',
  rose: 'bg-rose-500',
  sky: 'bg-sky-500',
};

const SVG_WIDTH = 520;
const SVG_HEIGHT = 250;
const PAD = { top: 18, right: 20, bottom: 38, left: 46 };
const PLOT_W = SVG_WIDTH - PAD.left - PAD.right;
const PLOT_H = SVG_HEIGHT - PAD.top - PAD.bottom;

function formatTick(val: number): string {
  if (Math.abs(val) < 1e-9) return '0';
  if (Math.abs(val) >= 100 || Math.abs(val) < 0.01) return val.toExponential(1);
  return Number(val.toFixed(2)).toString();
}

export type PlotBlockProps = {
  block: PlotVisualBlock;
};

export function PlotBlock({ block }: PlotBlockProps) {
  const initialSliderValues = useMemo(() => {
    const map: Record<string, number> = {};
    for (const slider of block.sliders) {
      map[slider.name] = slider.defaultValue;
    }
    return map;
  }, [block.sliders]);

  const [sliderValues, setSliderValues] = useState<Record<string, number>>(initialSliderValues);
  const [hoverX, setHoverX] = useState<number | null>(null);

  const [xMin, xMax] = block.xDomain;

  // Sample all expression and point series deterministically
  const sampledSeries = useMemo(() => {
    return block.series.map((series) => {
      if (series.expression) {
        const samples = sampleFunctionSeries(series.expression, block.xDomain, sliderValues, 150);
        return { series, samples };
      }
      const pts: Array<[number, number] | null> = (series.points ?? []).map((p) => [p[0], p[1]]);
      return { series, samples: pts };
    });
  }, [block.series, block.xDomain, sliderValues]);

  // Compute yDomain (explicit or auto-fitted from sampled points with 10% breathing room)
  const [yMin, yMax] = useMemo<[number, number]>(() => {
    if (block.yDomain && block.yDomain[1] > block.yDomain[0]) {
      return block.yDomain;
    }
    let minVal = Number.POSITIVE_INFINITY;
    let maxVal = Number.NEGATIVE_INFINITY;
    for (const { samples } of sampledSeries) {
      for (const pt of samples) {
        if (!pt) continue;
        if (pt[1] < minVal) minVal = pt[1];
        if (pt[1] > maxVal) maxVal = pt[1];
      }
    }
    if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) {
      return [-1, 1];
    }
    if (Math.abs(maxVal - minVal) < 1e-6) {
      return [minVal - 1, maxVal + 1];
    }
    const pad = (maxVal - minVal) * 0.12;
    return [minVal - pad, maxVal + pad];
  }, [block.yDomain, sampledSeries]);

  const toSvgX = (x: number) => PAD.left + ((x - xMin) / Math.max(1e-9, xMax - xMin)) * PLOT_W;
  const toSvgY = (y: number) => PAD.top + PLOT_H - ((y - yMin) / Math.max(1e-9, yMax - yMin)) * PLOT_H;

  const xTicks = useMemo(() => {
    const count = 5;
    return Array.from({ length: count }, (_, i) => xMin + ((xMax - xMin) * i) / (count - 1));
  }, [xMin, xMax]);

  const yTicks = useMemo(() => {
    const count = 5;
    return Array.from({ length: count }, (_, i) => yMin + ((yMax - yMin) * i) / (count - 1));
  }, [yMin, yMax]);

  const zeroY = yMin <= 0 && yMax >= 0 ? toSvgY(0) : null;
  const zeroX = xMin <= 0 && xMax >= 0 ? toSvgX(0) : null;
  const baselineY = zeroY ?? PAD.top + PLOT_H;

  const buildPathSegments = (samples: Array<[number, number] | null>) => {
    const segments: string[] = [];
    const areaSegments: string[] = [];
    let currentLine: string[] = [];
    let currentFirstX: number | null = null;
    let currentLastX: number | null = null;

    const flush = () => {
      if (currentLine.length >= 2) {
        const linePath = `M ${currentLine.join(' L ')}`;
        segments.push(linePath);
        if (currentFirstX !== null && currentLastX !== null) {
          areaSegments.push(
            `${linePath} L ${currentLastX.toFixed(1)} ${baselineY.toFixed(1)} L ${currentFirstX.toFixed(1)} ${baselineY.toFixed(1)} Z`,
          );
        }
      }
      currentLine = [];
      currentFirstX = null;
      currentLastX = null;
    };

    for (const pt of samples) {
      if (!pt) {
        flush();
        continue;
      }
      const [x, y] = pt;
      if (y < yMin - (yMax - yMin) * 2 || y > yMax + (yMax - yMin) * 2) {
        flush();
        continue;
      }
      const sx = toSvgX(x);
      const sy = Math.max(PAD.top - 4, Math.min(PAD.top + PLOT_H + 4, toSvgY(y)));
      if (currentFirstX === null) currentFirstX = sx;
      currentLastX = sx;
      currentLine.push(`${sx.toFixed(1)} ${sy.toFixed(1)}`);
    }
    flush();

    return { segments, areaSegments };
  };

  const handleMouseMove = (event: MouseEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const relX = ((event.clientX - rect.left) / rect.width) * SVG_WIDTH;
    if (relX < PAD.left || relX > PAD.left + PLOT_W) {
      setHoverX(null);
      return;
    }
    const domainX = xMin + ((relX - PAD.left) / PLOT_W) * (xMax - xMin);
    setHoverX(domainX);
  };

  const hoverReadouts = useMemo(() => {
    if (hoverX === null) return [];
    return sampledSeries
      .map(({ series, samples }) => {
        let bestPt: [number, number] | null = null;
        let bestDist = Number.POSITIVE_INFINITY;
        for (const pt of samples) {
          if (!pt) continue;
          const dist = Math.abs(pt[0] - hoverX);
          if (dist < bestDist) {
            bestDist = dist;
            bestPt = pt;
          }
        }
        return bestPt ? { series, point: bestPt } : null;
      })
      .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
  }, [hoverX, sampledSeries]);

  return (
    <figure className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-950/70">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <figcaption className="text-xs font-semibold text-slate-900 dark:text-slate-100">
          {block.title}
        </figcaption>
        <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-slate-600 dark:text-slate-300">
          {block.series.map((s) => (
            <span key={s.label} className="inline-flex items-center gap-1">
              <span className={`h-2 w-2 rounded-full ${COLOR_DOT_CLASS[s.color]}`} />
              <span>{s.label}</span>
            </span>
          ))}
        </div>
      </div>

      {/* Responsive SVG Plot */}
      <div className="relative overflow-hidden rounded-lg border border-slate-200/80 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900/60">
        <svg
          viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
          className="h-auto w-full select-none"
          role="img"
          aria-label={block.title}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverX(null)}
        >
          <defs>
            <clipPath id={`plot-clip-${block.title.replace(/[^a-z0-9]/gi, '')}`}>
              <rect x={PAD.left} y={PAD.top} width={PLOT_W} height={PLOT_H} />
            </clipPath>
          </defs>

          {/* Gridlines */}
          {xTicks.map((tick, idx) => {
            const sx = toSvgX(tick);
            return (
              <g key={`xt-${idx}`}>
                <line
                  x1={sx}
                  y1={PAD.top}
                  x2={sx}
                  y2={PAD.top + PLOT_H}
                  stroke="currentColor"
                  strokeOpacity={0.09}
                  strokeDasharray="3 3"
                />
                <text
                  x={sx}
                  y={PAD.top + PLOT_H + 15}
                  textAnchor="middle"
                  className="fill-slate-500 text-[10px] font-mono dark:fill-slate-400"
                >
                  {formatTick(tick)}
                </text>
              </g>
            );
          })}

          {yTicks.map((tick, idx) => {
            const sy = toSvgY(tick);
            return (
              <g key={`yt-${idx}`}>
                <line
                  x1={PAD.left}
                  y1={sy}
                  x2={PAD.left + PLOT_W}
                  y2={sy}
                  stroke="currentColor"
                  strokeOpacity={0.09}
                  strokeDasharray="3 3"
                />
                <text
                  x={PAD.left - 8}
                  y={sy + 3.5}
                  textAnchor="end"
                  className="fill-slate-500 text-[10px] font-mono dark:fill-slate-400"
                >
                  {formatTick(tick)}
                </text>
              </g>
            );
          })}

          {/* Axes at 0 if inside domain */}
          {zeroX !== null && (
            <line
              x1={zeroX}
              y1={PAD.top}
              x2={zeroX}
              y2={PAD.top + PLOT_H}
              stroke="currentColor"
              strokeOpacity={0.28}
              strokeWidth={1.2}
            />
          )}
          {zeroY !== null && (
            <line
              x1={PAD.left}
              y1={zeroY}
              x2={PAD.left + PLOT_W}
              y2={zeroY}
              stroke="currentColor"
              strokeOpacity={0.28}
              strokeWidth={1.2}
            />
          )}

          {/* Plot Border */}
          <rect
            x={PAD.left}
            y={PAD.top}
            width={PLOT_W}
            height={PLOT_H}
            fill="none"
            stroke="currentColor"
            strokeOpacity={0.18}
          />

          {/* Data Series */}
          <g clipPath={`url(#plot-clip-${block.title.replace(/[^a-z0-9]/gi, '')})`}>
            {sampledSeries.map(({ series, samples }, sIdx) => {
              const stroke = COLOR_STROKE[series.color];
              const fill = COLOR_FILL[series.color];
              if (series.style === 'scatter') {
                return (
                  <g key={`s-${sIdx}`}>
                    {samples.map((pt, pIdx) =>
                      pt ? (
                        <circle
                          key={`pt-${pIdx}`}
                          cx={toSvgX(pt[0])}
                          cy={toSvgY(pt[1])}
                          r={3.5}
                          fill={stroke}
                        />
                      ) : null,
                    )}
                  </g>
                );
              }

              const { segments, areaSegments } = buildPathSegments(samples);
              return (
                <g key={`s-${sIdx}`}>
                  {series.style === 'area' &&
                    areaSegments.map((d, aIdx) => <path key={`a-${aIdx}`} d={d} fill={fill} />)}
                  {segments.map((d, lIdx) => (
                    <path
                      key={`l-${lIdx}`}
                      d={d}
                      fill="none"
                      stroke={stroke}
                      strokeWidth={2.2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ))}
                </g>
              );
            })}

            {/* Annotations */}
            {block.annotations.map((ann, idx) => {
              const ax = toSvgX(ann.x);
              const ay = toSvgY(ann.y);
              return (
                <g key={`ann-${idx}`}>
                  <circle cx={ax} cy={ay} r={4} fill="#f59e0b" stroke="#ffffff" strokeWidth={1.5} />
                  <text
                    x={ax + 7}
                    y={ay - 6}
                    className="fill-slate-700 text-[10px] font-medium dark:fill-slate-200"
                  >
                    {ann.label}
                  </text>
                </g>
              );
            })}

            {/* Hover Crosshair */}
            {hoverX !== null && (
              <g>
                <line
                  x1={toSvgX(hoverX)}
                  y1={PAD.top}
                  x2={toSvgX(hoverX)}
                  y2={PAD.top + PLOT_H}
                  stroke="#6366f1"
                  strokeOpacity={0.5}
                  strokeDasharray="3 3"
                />
                {hoverReadouts.map(({ series, point }, idx) => (
                  <circle
                    key={`hr-${idx}`}
                    cx={toSvgX(point[0])}
                    cy={toSvgY(point[1])}
                    r={4}
                    fill={COLOR_STROKE[series.color]}
                    stroke="#ffffff"
                    strokeWidth={1.5}
                  />
                ))}
              </g>
            )}
          </g>

          {/* Axis Labels */}
          <text
            x={PAD.left + PLOT_W / 2}
            y={SVG_HEIGHT - 6}
            textAnchor="middle"
            className="fill-slate-600 text-[10.5px] font-medium dark:fill-slate-400"
          >
            {block.xLabel}
          </text>
          <text
            x={13}
            y={PAD.top + PLOT_H / 2}
            textAnchor="middle"
            transform={`rotate(-90 13 ${PAD.top + PLOT_H / 2})`}
            className="fill-slate-600 text-[10.5px] font-medium dark:fill-slate-400"
          >
            {block.yLabel}
          </text>
        </svg>

        {hoverX !== null && hoverReadouts.length > 0 && (
          <div className="pointer-events-none absolute top-2 right-2 rounded-md border border-slate-200/90 bg-white/92 px-2 py-1 font-mono text-[10px] text-slate-700 shadow-xs backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-200">
            <div>x = {formatTick(hoverX)}</div>
            {hoverReadouts.map(({ series, point }) => (
              <div key={series.label} className="flex items-center gap-1.5">
                <span className={`h-1.5 w-1.5 rounded-full ${COLOR_DOT_CLASS[series.color]}`} />
                <span>{formatTick(point[1])}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Interactive Parameter Sliders */}
      {block.sliders.length > 0 && (
        <div className="space-y-2 rounded-lg border border-indigo-200/70 bg-indigo-50/45 p-2.5 dark:border-indigo-500/25 dark:bg-indigo-950/20">
          <div className="flex items-center justify-between text-[11px] font-semibold text-indigo-800 dark:text-indigo-200">
            <span className="inline-flex items-center gap-1">
              <SlidersHorizontal className="h-3 w-3" />
              Interactive Parameters
            </span>
            <button
              type="button"
              onClick={() => setSliderValues(initialSliderValues)}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 transition hover:bg-indigo-100 dark:text-indigo-300 dark:hover:bg-indigo-500/20"
            >
              <RotateCcw className="h-2.5 w-2.5" />
              Reset
            </button>
          </div>
          <div className="space-y-1.5">
            {block.sliders.map((slider) => {
              const currentVal = sliderValues[slider.name] ?? slider.defaultValue;
              return (
                <label key={slider.name} className="block text-[11px]">
                  <div className="flex items-center justify-between text-slate-700 dark:text-slate-300">
                    <span>{slider.label}</span>
                    <span className="font-mono font-semibold text-indigo-700 dark:text-indigo-300">
                      {formatTick(currentVal)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={slider.min}
                    max={slider.max}
                    step={slider.step}
                    value={currentVal}
                    aria-label={slider.label}
                    onChange={(event) =>
                      setSliderValues((prev) => ({
                        ...prev,
                        [slider.name]: Number(event.target.value),
                      }))
                    }
                    className="mt-0.5 h-1.5 w-full cursor-pointer accent-indigo-600 dark:accent-indigo-400"
                  />
                </label>
              );
            })}
          </div>
        </div>
      )}

      {block.caption && (
        <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
          {block.caption}
        </p>
      )}
    </figure>
  );
}
