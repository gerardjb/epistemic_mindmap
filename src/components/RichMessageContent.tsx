import { memo, useMemo } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';

/**
 * Normalizes LaTeX delimiters (`\(...\)` -> `$...$` and `\[...\]` -> `$$...$$`)
 * outside of fenced code blocks and inline code spans so outputs from OpenAI,
 * OpenRouter, Anthropic, and Gemini all render cleanly through `remark-math` + KaTeX.
 */
export function normalizeMathDelimiters(markdown: string): string {
  // Split out fenced code blocks (```...```) and inline code spans (`...`) so code is untouched.
  const segments = markdown.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return segments
    .map((segment, index) => {
      // Odd indices are matched code segments
      if (index % 2 === 1) return segment;

      // Display math: \[ ... \] -> \n$$\n...\n$$\n
      let normalized = segment.replace(/\\\[([\s\S]*?)\\\]/g, (_match, expr: string) => {
        const trimmed = expr.trim();
        return `\n$$\n${trimmed}\n$$\n`;
      });

      // Single-line display math: standalone `$$expr$$` on its own line -> multiline `$$\nexpr\n$$`
      // so remark-math v6 renders it as block display math (`.katex-display`).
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
    p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
    h1: ({ children }) => (
      <h1 className="mt-3 mb-1.5 text-base font-bold first:mt-0">{children}</h1>
    ),
    h2: ({ children }) => (
      <h2 className="mt-2.5 mb-1.5 text-sm font-bold first:mt-0">{children}</h2>
    ),
    h3: ({ children }) => (
      <h3 className="mt-2 mb-1 text-sm font-semibold first:mt-0">{children}</h3>
    ),
    ul: ({ children }) => <ul className="mb-2 list-disc space-y-1 pl-5 last:mb-0">{children}</ul>,
    ol: ({ children }) => (
      <ol className="mb-2 list-decimal space-y-1 pl-5 last:mb-0">{children}</ol>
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
        className={`my-2 border-l-2 pl-3 italic ${
          isUser
            ? 'border-indigo-200/70 text-indigo-100'
            : 'border-indigo-400/70 text-slate-600 dark:border-indigo-400/60 dark:text-slate-300'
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
        className={`my-2 overflow-x-auto rounded-lg p-3 font-mono text-xs leading-relaxed ${
          isUser
            ? 'bg-indigo-950/60 text-indigo-50'
            : 'border border-slate-200 bg-slate-900 text-slate-100 dark:border-slate-700 dark:bg-slate-950'
        }`}
      >
        {children}
      </pre>
    ),
    table: ({ children }) => (
      <div className="my-2 overflow-x-auto">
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
  const normalized = useMemo(() => normalizeMathDelimiters(content), [content]);

  return (
    <div className="rich-message-content break-words">
      <ReactMarkdown
        remarkPlugins={REMARK_PLUGINS}
        rehypePlugins={REHYPE_PLUGINS as never}
        components={variant === 'user' ? USER_COMPONENTS : ASSISTANT_COMPONENTS}
      >
        {normalized}
      </ReactMarkdown>
    </div>
  );
});
