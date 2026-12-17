/**
 * Pure deterministic Markdown + LaTeX -> spoken English formatter and sentence chunker
 * for browser Web Speech API synthesis (`window.speechSynthesis`).
 * Strips fenced `epistemic-visual` JSON blocks and converts math notation cleanly.
 */

const GREEK_AND_SYMBOL_MAP: ReadonlyArray<readonly [RegExp, string]> = [
  [/\\alpha\b/g, 'alpha'],
  [/\\beta\b/g, 'beta'],
  [/\\gamma\b/g, 'gamma'],
  [/\\delta\b/g, 'delta'],
  [/\\Delta\b/g, 'delta'],
  [/\\epsilon\b/g, 'epsilon'],
  [/\\varepsilon\b/g, 'epsilon'],
  [/\\eta\b/g, 'eta'],
  [/\\theta\b/g, 'theta'],
  [/\\lambda\b/g, 'lambda'],
  [/\\mu\b/g, 'mu'],
  [/\\pi\b/g, 'pi'],
  [/\\sigma\b/g, 'sigma'],
  [/\\Sigma\b/g, 'sum'],
  [/\\tau\b/g, 'tau'],
  [/\\omega\b/g, 'omega'],
  [/\\Omega\b/g, 'omega'],
  [/\\nabla\b/g, 'gradient of'],
  [/\\partial\b/g, 'partial'],
  [/\\infty\b/g, 'infinity'],
  [/\\approx\b/g, 'approximately equals'],
  [/\\neq\b/g, 'not equal to'],
  [/\\leq?\b/g, 'less than or equal to'],
  [/\\geq?\b/g, 'greater than or equal to'],
  [/\\implies\b/g, 'implies'],
  [/\\rightarrow\b/g, 'to'],
  [/\\to\b/g, 'to'],
  [/\\pm\b/g, 'plus or minus'],
  [/\\times\b/g, 'times'],
  [/\\cdot\b/g, 'dot'],
  [/\\sum\b/g, 'sum'],
  [/\\prod\b/g, 'product'],
  [/\\int\b/g, 'integral'],
  [/\\mid\b/g, 'given'],
  [/\\left|\\right/g, ''],
];

function verbalizeLatexExpression(rawExpr: string): string {
  let expr = rawExpr.trim();
  if (!expr) return '';

  // Unwrap \text{...}, \mathrm{...}, \mathbf{...}, \operatorname{...}
  expr = expr.replace(/\\(?:text|mathrm|mathbf|mathit|operatorname)\s*\{([^{}]*)\}/g, ' $1 ');

  // Convert simple fractions \frac{a}{b} -> a over b (iterate twice for mild nesting)
  for (let pass = 0; pass < 2; pass += 1) {
    expr = expr.replace(/\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, ' $1 over $2 ');
    expr = expr.replace(/\\sqrt\s*\{([^{}]+)\}/g, ' square root of $1 ');
  }

  for (const [pattern, replacement] of GREEK_AND_SYMBOL_MAP) {
    expr = expr.replace(pattern, ` ${replacement} `);
  }

  // Spoken powers and subscripts
  expr = expr.replace(/\^\{2\}|\^2\b/g, ' squared ');
  expr = expr.replace(/\^\{3\}|\^3\b/g, ' cubed ');
  expr = expr.replace(/\^T\b|\^\{T\}/g, ' transpose ');
  expr = expr.replace(/\^\{([^{}]+)\}/g, ' to the power of $1 ');
  expr = expr.replace(/_\{([^{}]+)\}/g, ' $1 ');
  expr = expr.replace(/_([a-zA-Z0-9])/g, ' $1 ');

  // Clean remaining TeX commands/braces
  expr = expr.replace(/\\([a-zA-Z]+)/g, ' $1 ');
  expr = expr.replace(/[{}]/g, ' ');
  expr = expr.replace(/\s+/g, ' ').trim();

  return expr;
}

/**
 * Converts Markdown + LaTeX + inline `epistemic-visual` assistant prose into natural,
 * concise plain text suitable for `SpeechSynthesisUtterance`.
 */
export function formatTextForSpeech(rawMarkdown: string): string {
  if (!rawMarkdown || !rawMarkdown.trim()) return '';

  // 1. Strip hidden reasoning <think>...</think> blocks (closed and unclosed)
  let text = rawMarkdown.replace(/<think>[\s\S]*?<\/think>/gi, '');
  const unclosedThink = text.search(/<think>/i);
  if (unclosedThink !== -1) {
    text = text.slice(0, unclosedThink);
  }

  // 2. Replace fenced epistemic-visual JSON blocks with a natural spoken cue
  text = text.replace(
    /```[ \t]*epistemic-visual[ \t]*\r?\n[\s\S]*?```/gi,
    '\nSee the interactive figure on screen.\n',
  );
  // Strip any unclosed trailing epistemic-visual fence
  text = text.replace(/```[ \t]*epistemic-visual[\s\S]*$/gi, '');

  // 3. Replace generic fenced code blocks with a brief spoken note
  text = text.replace(/```[\s\S]*?```/g, '\nSee the code example on screen.\n');

  // 4. Verbalize LaTeX display & inline math blocks before stripping Markdown symbols
  text = text.replace(/\$\$([\s\S]*?)\$\$/g, (_m, expr: string) => ` ${verbalizeLatexExpression(expr)}. `);
  text = text.replace(/\\\[([\s\S]*?)\\\]/g, (_m, expr: string) => ` ${verbalizeLatexExpression(expr)}. `);
  text = text.replace(/\\\(([\s\S]*?)\\\)/g, (_m, expr: string) => ` ${verbalizeLatexExpression(expr)} `);
  text = text.replace(/\$([^$\n]+?)\$/g, (_m, expr: string) => ` ${verbalizeLatexExpression(expr)} `);

  // 5. Strip Markdown structural syntax while preserving natural pauses
  // Images -> omit alt/url
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, '');
  // Links -> keep visible label only
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  // Headings -> end with a period pause
  text = text.replace(/^[ \t]*#{1,6}[ \t]+(.+)$/gm, '$1.');
  // Blockquotes & list bullets
  text = text.replace(/^[ \t]*>[ \t]?/gm, '');
  text = text.replace(/^[ \t]*(?:[-*+]|\d+\.)[ \t]+/gm, '');
  // Markdown tables: drop separator rows and turn pipes into pauses
  text = text.replace(/^[ \t]*\|?[-:\s|]+\|?[ \t]*$/gm, '');
  text = text.replace(/\|/g, ', ');
  // Inline code, bold, italic, strikethrough
  text = text.replace(/`([^`]+)`/g, '$1');
  text = text.replace(/\*\*([^*]+)\*\*/g, '$1');
  text = text.replace(/__([^_]+)__/g, '$1');
  text = text.replace(/\*([^*\n]+)\*/g, '$1');
  text = text.replace(/~~([^~]+)~~/g, '$1');
  // Horizontal rules
  text = text.replace(/^[ \t]*[-*_]{3,}[ \t]*$/gm, '');

  // Normalize punctuation and whitespace
  text = text.replace(/\r?\n+/g, '. ');
  text = text.replace(/\s+([.,!?;:])/g, '$1');
  text = text.replace(/([.!?])\s*\./g, '$1');
  text = text.replace(/\s+/g, ' ').trim();

  return text;
}

/**
 * Splits spoken prose into short sentence/clause chunks (<= `maxChunkLength`) so
 * Chrome/Android `speechSynthesis` never silently stalls on long utterances.
 */
export function splitSpeechIntoChunks(text: string, maxChunkLength = 180): string[] {
  const cleaned = text.trim();
  if (!cleaned) return [];

  const limit = Math.max(40, maxChunkLength);
  // Split into sentence-like segments keeping terminal punctuation
  const sentences = cleaned
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  const chunks: string[] = [];

  for (const sentence of sentences) {
    if (sentence.length <= limit) {
      chunks.push(sentence);
      continue;
    }

    // Break overly long sentences along clause punctuation or word boundaries
    const clauses = sentence.split(/(?<=[,;:])\s+/);
    let current = '';

    const pushWordSplit = (segment: string) => {
      const words = segment.split(/\s+/);
      let buf = '';
      for (const word of words) {
        if (!buf) {
          buf = word;
        } else if (buf.length + 1 + word.length <= limit) {
          buf = `${buf} ${word}`;
        } else {
          chunks.push(buf);
          buf = word;
        }
      }
      if (buf) chunks.push(buf);
    };

    for (const clause of clauses) {
      if (clause.length > limit) {
        if (current) {
          chunks.push(current);
          current = '';
        }
        pushWordSplit(clause);
        continue;
      }

      if (!current) {
        current = clause;
      } else if (current.length + 1 + clause.length <= limit) {
        current = `${current} ${clause}`;
      } else {
        chunks.push(current);
        current = clause;
      }
    }

    if (current) {
      chunks.push(current);
    }
  }

  return chunks;
}
