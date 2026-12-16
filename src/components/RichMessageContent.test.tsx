import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RichMessageContent, normalizeMathDelimiters } from './RichMessageContent';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('normalizeMathDelimiters', () => {
  it('converts \\(...\\) and \\[...\\] to $...$ and $$...$$ while leaving code blocks untouched', () => {
    const input = [
      'Inline math \\(\\theta_{t+1} = \\theta_t - \\eta \\nabla L\\) and display:',
      '\\[ P(H \\mid E) = \\frac{P(E \\mid H) P(H)}{P(E)} \\]',
      'Inline code `\\(not_math\\)` stays literal.',
      '```ts',
      'const literal = "\\[not_display_math\\]";',
      '```',
    ].join('\n');

    const normalized = normalizeMathDelimiters(input);
    expect(normalized).toContain('$\\theta_{t+1} = \\theta_t - \\eta \\nabla L$');
    expect(normalized).toContain('$$\nP(H \\mid E) = \\frac{P(E \\mid H) P(H)}{P(E)}\n$$');
    expect(normalized).toContain('`\\(not_math\\)`');
    expect(normalized).toContain('const literal = "\\[not_display_math\\]";');
  });
});

describe('RichMessageContent Markdown + KaTeX rendering', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('renders Markdown formatting (headings, lists, code) and KaTeX math (.katex) cleanly', async () => {
    const content = [
      '### Scaled Dot-Product Attention',
      '',
      'Consider **query** $Q$ and *key* \\(K\\):',
      '',
      '$$\\text{Attention}(Q, K, V) = \\text{softmax}\\left(\\frac{QK^T}{\\sqrt{d_k}}\\right) V$$',
      '',
      '- Scales dot products by `sqrt(d_k)`',
      '- Prevents softmax saturation',
    ].join('\n');

    await act(async () => {
      root.render(<RichMessageContent content={content} variant="assistant" />);
    });

    expect(container.querySelector('h3')?.textContent).toContain('Scaled Dot-Product Attention');
    expect(container.querySelector('strong')?.textContent).toBe('query');
    expect(container.querySelector('em')?.textContent).toBe('key');
    expect(container.querySelectorAll('li')).toHaveLength(2);
    expect(container.querySelector('code')?.textContent).toBe('sqrt(d_k)');
    expect(container.querySelectorAll('.katex').length).toBeGreaterThanOrEqual(3);
    expect(container.querySelector('.katex-display')).not.toBeNull();
  });
});
