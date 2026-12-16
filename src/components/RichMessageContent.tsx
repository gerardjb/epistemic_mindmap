import { memo, useMemo } from 'react';
import { Loader2 } from 'lucide-react';
import ReactMarkdown, { type Components } from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { parseVisualBlockLenient, type VisualBlock } from '../schema';
import { VisualBlockRenderer } from './visuals/VisualBlockRenderer';

export type RichSegment =
  | { kind: 'markdown'; content: string }
  | { kind: 'visual_pending' }
  | { kind: 'visual_block'; block: VisualBlock };

/**
 * Strips `<think>...</think>` reasoning blocks (including unclosed in-progress `<think>` blocks
 * during live streaming) emitted by reasoning models like Nemotron or DeepSeek on OpenRouter.
 */
export function stripThinkBlocks(raw: string): string {
  // Remove complete <think>...</think> blocks
  let cleaned = raw.replace(/<think>[\s\S]*?<\/think>/gi, '');
  // If a <think> tag is currently streaming and not yet closed, hide its partial interior
  const openIdx = cleaned.search(/<think>/i);
  if (openIdx !== -1) {
    cleaned = cleaned.slice(0, openIdx);
  }
  return cleaned.trimStart();
}

/**
 * Splits Markdown content into prose chunks and inline fenced `epistemic-visual` blocks.
 * - Closed `epistemic-visual` fences are parsed and strictly validated with `VisualBlockSchema`.
 * - Malformed visual blocks degrade gracefully (omitted) so prose always renders cleanly.
 * - An unclosed `epistemic-visual` fence during live streaming renders a compact loading skeleton.
 */
export function splitRichSegments(rawMarkdown: string): RichSegment[] {
  const cleaned = stripThinkBlocks(rawMarkdown);
  const segments: RichSegment[] = [];
  const fenceStartRe = /```[ \t]*epistemic-visual[ \t]*\r?\n/gi;

  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = fenceStartRe.exec(cleaned)) !== null) {
    const startIdx = match.index;
    const contentStart = startIdx + match[0].length;

    if (startIdx > cursor) {
      const before = cleaned.slice(cursor, startIdx).trim();
      if (before.length > 0) {
        segments.push({ kind: 'markdown', content: before });
      }
    }

    const closingIdx = cleaned.indexOf('```', contentStart);
    if (closingIdx === -1) {
      // Visual block is currently mid-stream
      segments.push({ kind: 'visual_pending' });
      cursor = cleaned.length;
      break;
    }

    const rawJson = cleaned.slice(contentStart, closingIdx).trim();
    const block = parseVisualBlockLenient(rawJson);
    if (block) {
      segments.push({ kind: 'visual_block', block });
    }

    cursor = closingIdx + 3;
    fenceStartRe.lastIndex = cursor;
  }

  if (cursor < cleaned.length) {
    const tail = cleaned.slice(cursor).trim();
    if (tail.length > 0) {
      segments.push({ kind: 'markdown', content: tail });
    }
  }

  return segments;
}

/**
 * Normalizes LaTeX delimiters (`\(...\)` -> `$...$`, `\[...\]` -> `$$...$$`, and
 * standalone single-line `$$...$$` -> multiline `$$\n...\n$$`) outside of code blocks
 * and inline code spans so outputs from OpenAI, OpenRouter, Anthropic, and Gemini all
 * render cleanly through `remark-math` + KaTeX.
 */
export function normalizeMathDelimiters(markdown: string): string {
  const segments = markdown.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return segments
    .map((segment, index) => {
      if (index % 2 === 1) return segment;

      // Display math: \[ ... \] -> \n$$\n...\n$$\n
      let normalized = segment.replace(/\\\[([\s\S]*?)\\\]/g, (_match, expr: string) => {
        const trimmed = expr.trim();
        return `\n$$\n${trimmed}\n$$\n`;
      });

      // Single-line display math: standalone `$$expr$$` on its own line -> multiline `$$\nexpr\n$$`
      normalized = normalized.replace(
        /^[ \t]*\$\$([^\n$]+?)\$\$[ \t]*$/gm,
        (_match, expr: string) => `$$\n${expr.trim()}\n$$`,
      );

      // Inline math: \( ... \) -> $...$
      normalized = normalized.replace(/\\\(([\s\S]*?)\\\)/g, (_match, expr: string) => {
        return `$${expr.trim()}$`;
      });

      return normalized;
    })
    .join('');
}

const REMARK_PLUGINS = [remarkGfm, remarkMath];
const REHYPE_PLUGINS = [[rehypeKatex, { throwOnError: false, strict: false }]] as const;

function buildMarkdownComponents(variant: 'assistant' | 'user'): Components {
  const isUser = variant === 'user';

  return {
    p: ({ children }) => <p className="mb-2.5 last:mb-0">{children}</p>,
    h1: ({ children }) => (
      <h1 className="mt-4 mb-2 text-base font-bold tracking-tight first:mt-0">{children}</h1>
    ),
    h2: ({ children }) => (
      <h2 className="mt-4 mb-1.5 text-sm font-bold tracking-tight text-slate-900 first:mt-0 dark:text-slate-100">
        {children}
      </h2>
    ),
    h3: ({ children }) => (
      <h3 className="mt-3 mb-1 text-sm font-semibold first:mt-0">{children}</h3>
    ),
    ul: ({ children }) => <ul className="mb-2.5 list-disc space-y-1 pl-5 last:mb-0">{children}</ul>,
    ol: ({ children }) => (
      <ol className="mb-2.5 list-decimal space-y-1 pl-5 last:mb-0">{children}</ol>
    ),
    li: ({ children }) => <li className="leading-relaxed">{children}</li>,
    strong: ({ children }) => (
      <strong
        className={`font-semibold ${
          isUser ? 'text-white' : 'text-slate-900 dark:text-slate-50'
        }`}
      >
        {children}
      </strong>
    ),
    blockquote: ({ children }) => (
      <blockquote
        className={`my-2.5 rounded-r-lg border-l-2 py-1 pr-2 pl-3 italic ${
          isUser
            ? 'border-indigo-200/70 text-indigo-100'
            : 'border-indigo-400/70 bg-slate-50/70 text-slate-600 dark:border-indigo-400/60 dark:bg-slate-900/50 dark:text-slate-300'
        }`}
      >
        {children}
      </blockquote>
    ),
    code: ({ className, children, ...props }) => {
      const isBlock = Boolean(className && className.includes('language-'));
      if (isBlock) {
        return (
          <code className={`font-mono text-xs ${className ?? ''}`} {...props}>
            {children}
          </code>
        );
      }
      return (
        <code
          className={`rounded px-1.5 py-0.5 font-mono text-[0.85em] ${
            isUser
              ? 'bg-indigo-700/60 text-indigo-50'
              : 'bg-slate-200/80 text-slate-900 dark:bg-slate-800 dark:text-slate-100'
          }`}
          {...props}
        >
          {children}
        </code>
      );
    },
    pre: ({ children }) => (
      <pre
        className={`my-2.5 overflow-x-auto rounded-lg p-3 font-mono text-xs leading-relaxed ${
          isUser
            ? 'bg-indigo-950/60 text-indigo-50'
            : 'border border-slate-200 bg-slate-900 text-slate-100 dark:border-slate-700 dark:bg-slate-950'
        }`}
      >
        {children}
      </pre>
    ),
    table: ({ children }) => (
      <div className="my-2.5 overflow-x-auto">
        <table className="min-w-full border-collapse text-xs">{children}</table>
      </div>
    ),
    th: ({ children }) => (
      <th
        className={`border px-2 py-1 text-left font-semibold ${
          isUser
            ? 'border-indigo-400/40 bg-indigo-700/40'
            : 'border-slate-300 bg-slate-100 dark:border-slate-700 dark:bg-slate-800'
        }`}
      >
        {children}
      </th>
    ),
    td: ({ children }) => (
      <td
        className={`border px-2 py-1 ${
          isUser ? 'border-indigo-400/40' : 'border-slate-200 dark:border-slate-800'
        }`}
      >
        {children}
      </td>
    ),
    a: ({ href, children }) => (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={`underline underline-offset-2 ${
          isUser
            ? 'text-indigo-100 hover:text-white'
            : 'text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 dark:hover:text-indigo-300'
        }`}
      >
        {children}
      </a>
    ),
    // Block remote Markdown image loads (`![](https://...)`) to prevent indirect
    // prompt-injection beacon exfiltration; all Atlas figures render locally as SVG/KaTeX.
    img: ({ alt }) => (
      <span
        className={`inline-block rounded border px-1.5 py-0.5 text-[11px] italic ${
          isUser
            ? 'border-indigo-300/40 text-indigo-100'
            : 'border-slate-300 bg-slate-100 text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400'
        }`}
      >
        {alt ? `[External image blocked: ${alt}]` : '[External image blocked]'}
      </span>
    ),
    hr: () => (
      <hr
        className={`my-3 ${
          isUser ? 'border-indigo-300/40' : 'border-slate-200 dark:border-slate-800'
        }`}
      />
    ),
  };
}

const ASSISTANT_COMPONENTS = buildMarkdownComponents('assistant');
const USER_COMPONENTS = buildMarkdownComponents('user');

export type RichMessageContentProps = {
  content: string;
  variant?: 'assistant' | 'user';
};

export const RichMessageContent = memo(function RichMessageContent({
  content,
  variant = 'assistant',
}: RichMessageContentProps) {
  const segments = useMemo(() => splitRichSegments(content), [content]);
  const components = variant === 'user' ? USER_COMPONENTS : ASSISTANT_COMPONENTS;

  return (
    <div className="rich-message-content space-y-3 break-words">
      {segments.map((segment, idx) => {
        if (segment.kind === 'visual_pending') {
          return (
            <div
              key={`vp-${idx}`}
              className="flex items-center gap-2 rounded-xl border border-indigo-200/80 bg-indigo-50/60 px-3.5 py-3 text-xs font-medium text-indigo-700 dark:border-indigo-500/30 dark:bg-indigo-950/30 dark:text-indigo-300"
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Building interactive figure...</span>
            </div>
          );
        }

        if (segment.kind === 'visual_block') {
          return <VisualBlockRenderer key={`vb-${idx}`} block={segment.block} />;
        }

        const normalized = normalizeMathDelimiters(segment.content);
        return (
          <div key={`md-${idx}`}>
            <ReactMarkdown
              remarkPlugins={REMARK_PLUGINS}
              rehypePlugins={REHYPE_PLUGINS as never}
              components={components}
            >
              {normalized}
            </ReactMarkdown>
          </div>
        );
      })}
    </div>
  );
});
