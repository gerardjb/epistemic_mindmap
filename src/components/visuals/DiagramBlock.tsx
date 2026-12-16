import { useId } from 'react';
import { GitFork } from 'lucide-react';
import type { DiagramEdge, DiagramNode, DiagramVisualBlock } from '../../schema';

export type DiagramBlockProps = {
  block: DiagramVisualBlock;
};

type PositionedNode = {
  node: DiagramNode;
  cx: number;
  cy: number;
  w: number;
  h: number;
};

function truncateLabel(text: string, maxLen: number): string {
  return text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text;
}

export function DiagramBlock({ block }: DiagramBlockProps) {
  const arrowId = useId();
  const count = block.nodes.length;

  let svgW = 540;
  let svgH = 140;
  const positioned: PositionedNode[] = [];

  if (block.layout === 'vertical') {
    const nodeW = 240;
    const nodeH = 48;
    const gapY = 36;
    svgW = 360;
    svgH = Math.max(120, count * nodeH + Math.max(0, count - 1) * gapY + 28);
    block.nodes.forEach((node, idx) => {
      positioned.push({
        node,
        cx: svgW / 2,
        cy: 14 + nodeH / 2 + idx * (nodeH + gapY),
        w: nodeW,
        h: nodeH,
      });
    });
  } else if (block.layout === 'cycle') {
    const nodeW = 136;
    const nodeH = 46;
    const radius = Math.max(76, Math.min(108, count * 22));
    svgW = radius * 2 + nodeW + 32;
    svgH = radius * 2 + nodeH + 32;
    const centerX = svgW / 2;
    const centerY = svgH / 2;
    block.nodes.forEach((node, idx) => {
      const angle = -Math.PI / 2 + (Math.PI * 2 * idx) / count;
      positioned.push({
        node,
        cx: centerX + Math.cos(angle) * radius,
        cy: centerY + Math.sin(angle) * radius,
        w: nodeW,
        h: nodeH,
      });
    });
  } else {
    // Horizontal flow (wraps cleanly to 2 rows if > 4 nodes)
    const cols = Math.min(4, count);
    const rows = Math.ceil(count / cols);
    const nodeW = count <= 3 ? 148 : 124;
    const nodeH = 52;
    const gapX = count <= 3 ? 52 : 42;
    const gapY = 48;
    svgW = cols * nodeW + Math.max(0, cols - 1) * gapX + 24;
    svgH = rows * nodeH + Math.max(0, rows - 1) * gapY + 34;

    block.nodes.forEach((node, idx) => {
      const row = Math.floor(idx / cols);
      const col = idx % cols;
      positioned.push({
        node,
        cx: 12 + nodeW / 2 + col * (nodeW + gapX),
        cy: 18 + nodeH / 2 + row * (nodeH + gapY),
        w: nodeW,
        h: nodeH,
      });
    });
  }

  const posById = new Map(positioned.map((p) => [p.node.id, p]));

  // Fallback linear edges if LLM omitted edges
  const edges: DiagramEdge[] =
    block.edges.length > 0
      ? block.edges
      : block.nodes.slice(0, -1).map((n, i) => ({
          from: n.id,
          to: block.nodes[i + 1]!.id,
        }));

  const emphasisClasses: Record<DiagramNode['emphasis'], { fill: string; stroke: string }> = {
    anchor: {
      fill: 'fill-emerald-50 dark:fill-emerald-950/50',
      stroke: 'stroke-emerald-500 dark:stroke-emerald-400',
    },
    target: {
      fill: 'fill-indigo-50 dark:fill-indigo-950/60',
      stroke: 'stroke-indigo-500 dark:stroke-indigo-400',
    },
    neutral: {
      fill: 'fill-slate-50 dark:fill-slate-900',
      stroke: 'stroke-slate-300 dark:stroke-slate-700',
    },
  };

  return (
    <figure className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-950/70">
      <figcaption className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
        <GitFork className="h-3.5 w-3.5 text-indigo-500" />
        <span>{block.title}</span>
      </figcaption>

      <div className="overflow-x-auto rounded-lg border border-slate-200/80 bg-slate-50/70 p-2 dark:border-slate-800 dark:bg-slate-900/50">
        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="mx-auto h-auto max-h-72 w-full"
          role="img"
          aria-label={block.title}
        >
          <defs>
            <marker
              id={arrowId}
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" className="fill-slate-400 dark:fill-slate-500" />
            </marker>
          </defs>

          {/* Edges */}
          {edges.map((edge, idx) => {
            const from = posById.get(edge.from);
            const to = posById.get(edge.to);
            if (!from || !to) return null;

            const dx = to.cx - from.cx;
            const dy = to.cy - from.cy;
            const dist = Math.hypot(dx, dy) || 1;
            const ux = dx / dist;
            const uy = dy / dist;

            // Trim start/end to node rectangle boundary cleanly
            const trimFrom = Math.min(from.w / 2, from.h / 2) + 4;
            const trimTo = Math.min(to.w / 2, to.h / 2) + 8;
            const x1 = from.cx + ux * (Math.abs(ux) > Math.abs(uy) ? from.w / 2 : trimFrom);
            const y1 = from.cy + uy * (Math.abs(uy) >= Math.abs(ux) ? from.h / 2 : trimFrom);
            const x2 = to.cx - ux * (Math.abs(ux) > Math.abs(uy) ? to.w / 2 + 4 : trimTo);
            const y2 = to.cy - uy * (Math.abs(uy) >= Math.abs(ux) ? to.h / 2 + 4 : trimTo);

            const mx = (x1 + x2) / 2;
            const my = (y1 + y2) / 2;

            return (
              <g key={`e-${idx}`}>
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  className="stroke-slate-400 dark:stroke-slate-500"
                  strokeWidth={1.6}
                  markerEnd={`url(#${arrowId})`}
                />
                {edge.label && (
                  <g>
                    <rect
                      x={mx - Math.min(44, edge.label.length * 3.4 + 6)}
                      y={my - 9}
                      width={Math.min(88, edge.label.length * 6.8 + 12)}
                      height={15}
                      rx={4}
                      className="fill-white/90 dark:fill-slate-900/90"
                    />
                    <text
                      x={mx}
                      y={my + 1.5}
                      textAnchor="middle"
                      className="fill-slate-600 text-[9.5px] font-medium dark:fill-slate-300"
                    >
                      {truncateLabel(edge.label, 14)}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* Nodes */}
          {positioned.map(({ node, cx, cy, w, h }) => {
            const style = emphasisClasses[node.emphasis];
            return (
              <g key={node.id}>
                <rect
                  x={cx - w / 2}
                  y={cy - h / 2}
                  width={w}
                  height={h}
                  rx={10}
                  strokeWidth={1.6}
                  className={`${style.fill} ${style.stroke}`}
                />
                <text
                  x={cx}
                  y={node.sublabel ? cy - 4 : cy + 3.5}
                  textAnchor="middle"
                  className="fill-slate-900 text-[11px] font-semibold dark:fill-slate-100"
                >
                  {truncateLabel(node.label, Math.floor(w / 6.5))}
                </text>
                {node.sublabel && (
                  <text
                    x={cx}
                    y={cy + 11}
                    textAnchor="middle"
                    className="fill-slate-500 text-[9.5px] dark:fill-slate-400"
                  >
                    {truncateLabel(node.sublabel, Math.floor(w / 5.5))}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {block.caption && (
        <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
          {block.caption}
        </p>
      )}
    </figure>
  );
}
