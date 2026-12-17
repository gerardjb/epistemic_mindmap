import { describe, expect, it } from 'vitest';
import { formatTextForSpeech, splitSpeechIntoChunks } from './speech';

describe('formatTextForSpeech', () => {
  it('strips <think> blocks, epistemic-visual JSON fences, Markdown syntax, and remote images', () => {
    const raw = [
      '<think>internal chain of thought</think>',
      '## Core Mechanism',
      'Consider **scaled dot-product** [attention](https://example.com) ![img](https://evil.example/x).',
      '```epistemic-visual',
      '{"type":"plot","title":"Softmax","xDomain":[-5,5],"series":[{"label":"f","expression":"x"}]}',
      '```',
      '> Why does scaling prevent vanishing gradients?',
    ].join('\n');

    const spoken = formatTextForSpeech(raw);
    expect(spoken).not.toContain('internal chain of thought');
    expect(spoken).not.toContain('"type":"plot"');
    expect(spoken).not.toContain('https://example.com');
    expect(spoken).not.toContain('evil.example');
    expect(spoken).not.toContain('**');
    expect(spoken).toContain('Core Mechanism.');
    expect(spoken).toContain('scaled dot-product attention');
    expect(spoken).toContain('See the interactive figure on screen.');
    expect(spoken).toContain('Why does scaling prevent vanishing gradients?');
  });

  it('verbalizes common LaTeX fractions, roots, Greek symbols, and powers naturally', () => {
    const raw =
      'We compute $$\\text{Attention}(Q,K,V) = \\frac{QK^T}{\\sqrt{d_k}}$$ with learning rate $\\eta$ and $x^2 \\approx \\pi$.';
    const spoken = formatTextForSpeech(raw);

    expect(spoken).toContain('Attention');
    expect(spoken).toContain('transpose');
    expect(spoken).toContain('over square root of d k');
    expect(spoken).toContain('eta');
    expect(spoken).toContain('x squared approximately equals pi');
    expect(spoken).not.toContain('\\frac');
    expect(spoken).not.toContain('\\sqrt');
  });
});

describe('splitSpeechIntoChunks', () => {
  it('splits multi-sentence and overly long text into bounded utterances for mobile TTS stability', () => {
    const longText =
      'First concise sentence. Second concise sentence! ' +
      'This is a deliberately very long third sentence with multiple clauses, ' +
      'including an explanation of how variance scales linearly with embedding dimension, ' +
      'so dividing by the square root keeps softmax logits well-behaved across layers.';

    const chunks = splitSpeechIntoChunks(longText, 90);
    expect(chunks.length).toBeGreaterThanOrEqual(4);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(90);
    }
    expect(chunks.join(' ')).toContain('First concise sentence.');
    expect(chunks.join(' ')).toContain('well-behaved across layers.');
  });
});
