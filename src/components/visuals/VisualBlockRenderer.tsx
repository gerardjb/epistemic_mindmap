import { Suspense, lazy } from 'react';
import { Loader2 } from 'lucide-react';
import type { VisualBlock } from '../../schema';
import { DiagramBlock } from './DiagramBlock';
import { PlotBlock } from './PlotBlock';
import { TimelineBlock } from './TimelineBlock';

const LazyMapBlock = lazy(() => import('./MapBlock'));

export type VisualBlockRendererProps = {
  block: VisualBlock;
};

export function VisualBlockRenderer({ block }: VisualBlockRendererProps) {
  switch (block.type) {
    case 'plot':
      return <PlotBlock block={block} />;
    case 'timeline':
      return <TimelineBlock block={block} />;
    case 'diagram':
      return <DiagramBlock block={block} />;
    case 'map':
      return (
        <Suspense
          fallback={
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-6 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-500" />
              <span>Loading offline vector map...</span>
            </div>
          }
        >
          <LazyMapBlock block={block} />
        </Suspense>
      );
  }
}
