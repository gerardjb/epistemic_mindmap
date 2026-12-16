import type { VisualBlock } from '../../schema';
import { DiagramBlock } from './DiagramBlock';
import { PlotBlock } from './PlotBlock';
import { TimelineBlock } from './TimelineBlock';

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
  }
}
