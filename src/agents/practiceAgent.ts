import { Output, generateText } from 'ai';
import {
  DrillBatchSchema,
  McqBatchSchema,
  SessionContextSchema,
  type DrillBatch,
  type McqBatch,
  type PracticeFormat,
  type ProviderId,
  type SessionContext,
} from '../schema';
import {
  UNTRUSTED_DATA_SECURITY_RULE,
  buildAudienceAndRigorBlock,
  formatAnchorNodesBlock,
  formatTargetNodeBlock,
} from './prompts';
import { buildProviderOptions, createLanguageModel, supportsCustomTemperature } from './provider';
import { isRetryableModelFallbackError, withModelFallback } from './router';

export type GeneratePracticeBatchOptions<F extends PracticeFormat = PracticeFormat> = {
  format: F;
  context: SessionContext;
  providerId: ProviderId;
  modelId?: string;
  fallbackModelIds?: readonly string[];
  apiKey?: string | null;
  signal?: AbortSignal;
  maxRetries?: number;
};

export function buildPracticeBatchSystemPrompt(
  format: PracticeFormat,
  context: SessionContext,
): string {
  const formatSpecificRules =
    format === 'mcq'
      ? [
          'MCQ FORMAT RULES:',
          '- Generate exactly 5 graduated multiple-choice items (difficulty: 1, 1, 2, 2, 3) with 4 options each.',
          '- `correctIndex` MUST be a 0-based integer in [0, options.length - 1].',
          '- Distractor-to-Misconception Pipeline: Every plausible wrong option (distractor) MUST include a concise `impliedMisconception` string naming the exact faulty mental model that option reflects.',
          '- Each item MUST include a gentle `hint` (without giving away the letter) and a crisp `explanation` explaining the underlying causal mechanism.',
        ]
      : [
          'FREE-FORM DRILL FORMAT RULES:',
          '- Generate exactly 5 graduated short-answer procedural or applied drill items (difficulty: 1, 1, 2, 2, 3).',
          '- Use `gradingMode: "math_expression"` or `"numeric"` for quantitative/math/ML items so local safe math evaluation grades equivalents (`0.5` == `1/2`, `4` == `4.0`, `2*(x+1)` == `2x+2`). Use `"exact_text"` only for crisp 1–3 word conceptual answers.',
          '- Include `acceptedVariants` for valid alternate forms (e.g., `["1/2", ".5"]` or `["V", "values"]`).',
          '- Distractor-to-Misconception Pipeline: Include 1–3 `commonErrors` entries per item mapping likely wrong answers (`matchType`: `"exact" | "numeric" | "substring"`) to a concise `impliedMisconception`.',
          '- Each item MUST include a helpful `hint` and a crisp `explanation`.',
        ];

  return [
    `You are the Epistemic Atlas ${format === 'mcq' ? 'MCQ Practice' : 'Procedural Drill'} Designer.`,
    'Generate a single graduated practice batch designed to build recognition or procedural fluency BEFORE the learner enters the outer Socratic causal Mastery Gate.',
    '',
    buildAudienceAndRigorBlock(
      context.pedagogicalConstraints.audienceLevel,
      context.pedagogicalConstraints.rigorLevel,
    ),
    '',
    ...formatSpecificRules,
    '',
    'CRITICAL INVARIANTS:',
    `- targetNodeId MUST equal "${context.targetNode.id}".`,
    '- If existing misconceptions are listed on the target node, explicitly craft items that probe and expose them.',
    '- NEVER invent numeric mastery scores, FSRS stability values, or spatial coordinates.',
    `- ${UNTRUSTED_DATA_SECURITY_RULE}`,
    '',
    formatTargetNodeBlock(context),
    '',
    formatAnchorNodesBlock(context),
  ].join('\n');
}

const RAW_MCQ_JSON_INSTRUCTIONS = [
  'Return ONLY a single raw JSON object (no markdown fences, no commentary) matching this exact shape:',
  '{',
  '  "targetNodeId": "<string>",',
  '  "items": [',
  '    {',
  '      "id": "<snake_case_id>",',
  '      "prompt": "<question>",',
  '      "options": [',
  '        { "text": "<correct answer>" },',
  '        { "text": "<distractor>", "impliedMisconception": "<faulty mental model>" }',
  '      ],',
  '      "correctIndex": 0,',
  '      "hint": "<short hint>",',
  '      "explanation": "<short causal explanation>",',
  '      "difficulty": 1 | 2 | 3',
  '    }',
  '  ]',
  '}',
].join('\n');

const RAW_DRILL_JSON_INSTRUCTIONS = [
  'Return ONLY a single raw JSON object (no markdown fences, no commentary) matching this exact shape:',
  '{',
  '  "targetNodeId": "<string>",',
  '  "items": [',
  '    {',
  '      "id": "<snake_case_id>",',
  '      "prompt": "<concise problem>",',
  '      "expectedAnswer": "<canonical short answer>",',
  '      "acceptedVariants": ["<alt form>"],',
  '      "gradingMode": "math_expression" | "numeric" | "exact_text",',
  '      "hint": "<short hint>",',
  '      "explanation": "<short worked explanation>",',
  '      "commonErrors": [',
  '        { "pattern": "<wrong input>", "matchType": "exact" | "numeric" | "substring", "impliedMisconception": "<faulty mental model>" }',
  '      ],',
  '      "difficulty": 1 | 2 | 3',
  '    }',
  '  ]',
  '}',
].join('\n');

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractBalancedJson(raw: string): string {
  const cleaned = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch?.[1] ? fenceMatch[1].trim() : cleaned;
  const start = candidate.indexOf('{');
  if (start === -1) {
    throw new Error('No JSON object found in practice batch output.');
  }

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < candidate.length; i += 1) {
    const ch = candidate[i]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return candidate.slice(start, i + 1).replace(/,\s*([}\]])/g, '$1');
      }
    }
  }

  throw new Error('Unterminated JSON object in practice batch output.');
}

function normalizeDifficulty(raw: unknown): 1 | 2 | 3 {
  const num = typeof raw === 'string' ? Number(raw.trim()) : raw;
  if (num === 1 || num === 2 || num === 3) return num;
  return 2;
}

/**
 * Extracts and strictly validates an `McqBatch` from raw LLM text output,
 * tolerating `<think>` blocks, markdown fences, and trailing commas.
 */
export function extractAndParseMcqBatch(rawText: string, targetNodeId: string): McqBatch {
  const jsonSlice = extractBalancedJson(rawText);
  const parsed: unknown = JSON.parse(jsonSlice);
  if (!isPlainRecord(parsed)) {
    throw new Error('MCQ batch JSON must be an object.');
  }

  const rawItems = Array.isArray(parsed.items) ? parsed.items.slice(0, 6) : [];
  const normalizedItems = rawItems
    .map((item, idx) => {
      if (!isPlainRecord(item)) return null;
      const rawOptions = Array.isArray(item.options) ? item.options.slice(0, 5) : [];
      const options = rawOptions
        .map((opt) => {
          if (typeof opt === 'string' && opt.trim()) {
            return { text: opt.trim().slice(0, 400) };
          }
          if (isPlainRecord(opt) && typeof opt.text === 'string' && opt.text.trim()) {
            const misc =
              typeof opt.impliedMisconception === 'string' && opt.impliedMisconception.trim()
                ? opt.impliedMisconception.trim().slice(0, 240)
                : undefined;
            return {
              text: opt.text.trim().slice(0, 400),
              ...(misc ? { impliedMisconception: misc } : {}),
            };
          }
          return null;
        })
        .filter((o): o is NonNullable<typeof o> => Boolean(o));

      const rawCorrect =
        typeof item.correctIndex === 'string'
          ? Number.parseInt(item.correctIndex, 10)
          : typeof item.correctIndex === 'number'
            ? item.correctIndex
            : 0;

      return {
        id: String(item.id ?? `mcq_${idx + 1}`).trim().slice(0, 64) || `mcq_${idx + 1}`,
        prompt: String(item.prompt ?? '').trim().slice(0, 800),
        options,
        correctIndex: Number.isInteger(rawCorrect) ? rawCorrect : 0,
        hint: String(item.hint ?? 'Consider the underlying causal mechanism.').trim().slice(0, 400),
        explanation: String(item.explanation ?? '').trim().slice(0, 600),
        difficulty: normalizeDifficulty(item.difficulty),
      };
    })
    .filter((i): i is NonNullable<typeof i> => Boolean(i));

  return McqBatchSchema.parse({
    targetNodeId,
    items: normalizedItems,
  });
}

/**
 * Extracts and strictly validates a `DrillBatch` from raw LLM text output,
 * tolerating `<think>` blocks, markdown fences, and trailing commas.
 */
export function extractAndParseDrillBatch(rawText: string, targetNodeId: string): DrillBatch {
  const jsonSlice = extractBalancedJson(rawText);
  const parsed: unknown = JSON.parse(jsonSlice);
  if (!isPlainRecord(parsed)) {
    throw new Error('Drill batch JSON must be an object.');
  }

  const rawItems = Array.isArray(parsed.items) ? parsed.items.slice(0, 6) : [];
  const normalizedItems = rawItems
    .map((item, idx) => {
      if (!isPlainRecord(item)) return null;
      const rawMode = typeof item.gradingMode === 'string' ? item.gradingMode.trim().toLowerCase() : '';
      const gradingMode =
        rawMode === 'math_expression' || rawMode === 'numeric' || rawMode === 'exact_text'
          ? rawMode
          : 'exact_text';

      const acceptedVariants = Array.isArray(item.acceptedVariants)
        ? item.acceptedVariants
            .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
            .map((v) => v.trim().slice(0, 240))
            .slice(0, 10)
        : [];

      const rawErrors = Array.isArray(item.commonErrors) ? item.commonErrors.slice(0, 6) : [];
      const commonErrors = rawErrors
        .map((err) => {
          if (!isPlainRecord(err)) return null;
          const pattern = String(err.pattern ?? '').trim().slice(0, 160);
          const impliedMisconception = String(err.impliedMisconception ?? '').trim().slice(0, 240);
          if (!pattern || !impliedMisconception) return null;
          const rawMatch = typeof err.matchType === 'string' ? err.matchType.trim().toLowerCase() : '';
          const matchType =
            rawMatch === 'exact' || rawMatch === 'numeric' || rawMatch === 'substring'
              ? rawMatch
              : 'exact';
          return { pattern, matchType, impliedMisconception };
        })
        .filter((e): e is NonNullable<typeof e> => Boolean(e));

      const rawTolerance =
        typeof item.tolerance === 'number' && Number.isFinite(item.tolerance) && item.tolerance > 0
          ? item.tolerance
          : undefined;

      return {
        id: String(item.id ?? `drill_${idx + 1}`).trim().slice(0, 64) || `drill_${idx + 1}`,
        prompt: String(item.prompt ?? '').trim().slice(0, 800),
        expectedAnswer: String(item.expectedAnswer ?? '').trim().slice(0, 240),
        acceptedVariants,
        gradingMode,
        ...(rawTolerance ? { tolerance: rawTolerance } : {}),
        hint: String(item.hint ?? 'Break the problem down one step at a time.').trim().slice(0, 400),
        explanation: String(item.explanation ?? '').trim().slice(0, 600),
        commonErrors,
        difficulty: normalizeDifficulty(item.difficulty),
      };
    })
    .filter((i): i is NonNullable<typeof i> => Boolean(i));

  return DrillBatchSchema.parse({
    targetNodeId,
    items: normalizedItems,
  });
}

export function generateMockMcqBatch(context: SessionContext): McqBatch {
  const { id, label, summary, existingMisconceptions } = context.targetNode;

  if (id === 'quadratic_equations' || id === 'factoring_quadratics') {
    return McqBatchSchema.parse({
      targetNodeId: id,
      items: [
        {
          id: 'quad_mcq_1',
          prompt: 'What is the vertex of the parabola $y = (x - 3)^2 - 5$?',
          options: [
            { text: '(3, -5)' },
            {
              text: '(-3, -5)',
              impliedMisconception: 'flips the sign of horizontal shift h inside (x - h)^2',
            },
            {
              text: '(3, 5)',
              impliedMisconception: 'flips the sign of vertical shift k in vertex form',
            },
            {
              text: '(-5, 3)',
              impliedMisconception: 'swaps x and y coordinates of the vertex',
            },
          ],
          correctIndex: 0,
          hint: 'Vertex form is $y = a(x - h)^2 + k$ with turning point $(h, k)$.',
          explanation: 'Setting $x - 3 = 0$ gives $x = 3$, where $(x - 3)^2$ hits its minimum 0 and $y = -5$.',
          difficulty: 1,
        },
        {
          id: 'quad_mcq_2',
          prompt: 'If a quadratic equation has discriminant $b^2 - 4ac = 0$, how many distinct real roots exist?',
          options: [
            {
              text: '0 real roots',
              impliedMisconception: 'confuses zero discriminant with negative discriminant',
            },
            { text: '1 repeated real root' },
            {
              text: '2 distinct real roots',
              impliedMisconception: 'assumes every quadratic always has two distinct real roots',
            },
            {
              text: 'Infinitely many real roots',
              impliedMisconception: 'confuses zero discriminant with the zero function y = 0',
            },
          ],
          correctIndex: 1,
          hint: 'Look at the $\\pm \\sqrt{b^2 - 4ac}$ term in the quadratic formula.',
          explanation: 'When $\\sqrt{0} = 0$, adding and subtracting 0 gives the exact same root $x = -b/(2a)$.',
          difficulty: 1,
        },
        {
          id: 'quad_mcq_3',
          prompt: 'For $y = a(x - 1)^2 - 4$ with $a > 0$, what happens to the real roots if $k$ rises from $-4$ to $+2$?',
          options: [
            {
              text: 'The parabola keeps the same two roots',
              impliedMisconception: 'treats vertical shift as leaving x-intercepts unchanged',
            },
            { text: 'The vertex moves above the x-axis, leaving 0 real roots' },
            {
              text: 'It flips upside down and opens downward',
              impliedMisconception: 'confuses vertical shift k with leading coefficient a',
            },
            {
              text: 'It gains a third root',
              impliedMisconception: 'believes quadratics can have more than two roots',
            },
          ],
          correctIndex: 1,
          hint: 'Compare the minimum height $k$ to the line $y = 0$.',
          explanation: 'With $a > 0$ the lowest point is $(1, +2)$, so the entire curve stays above $y = 0$.',
          difficulty: 2,
        },
        {
          id: 'quad_mcq_4',
          prompt: 'Why does $(x - 1)^2 = 4$ have two solutions instead of only $x = 3$?',
          options: [
            { text: 'Because both $+2$ and $-2$ square to $4$' },
            {
              text: 'Because every equation with $x$ has two answers',
              impliedMisconception: 'confuses degree-1 linear and degree-2 quadratic multiplicity',
            },
            {
              text: 'Because $1^2 = 1$ cancels out the negative sign',
              impliedMisconception: 'misapplies squaring inside binomial expansion',
            },
            {
              text: 'Because you can divide both sides by $x - 1$',
              impliedMisconception: 'divides by an expression that may equal zero, losing roots',
            },
          ],
          correctIndex: 0,
          hint: 'Which two real numbers give $4$ when squared?',
          explanation: 'Both $(+2)^2 = 4$ and $(-2)^2 = 4$, giving $x - 1 = 2$ ($x = 3$) and $x - 1 = -2$ ($x = -1$).',
          difficulty: 2,
        },
        {
          id: 'quad_mcq_5',
          prompt: 'Which change turns $y = 2x^2$ into a wider, downward-opening parabola?',
          options: [
            {
              text: 'Replacing $a = 2$ with $a = -3$',
              impliedMisconception: 'confuses larger |a| with wider instead of steeper parabola',
            },
            { text: 'Replacing $a = 2$ with $a = -0.5$' },
            {
              text: 'Adding $-5$ to the end',
              impliedMisconception: 'confuses vertical shift with stretch and reflection',
            },
            {
              text: 'Replacing $x$ with $x - 2$',
              impliedMisconception: 'confuses horizontal shift with opening direction',
            },
          ],
          correctIndex: 1,
          hint: 'Check the sign and magnitude $|a|$ separately.',
          explanation: 'A negative sign flips the parabola downward, and $|a| = 0.5 < 1$ compresses it vertically so it opens wider.',
          difficulty: 3,
        },
      ],
    });
  }

  if (id === 'self_attention_transformers') {
    return McqBatchSchema.parse({
      targetNodeId: id,
      items: [
        {
          id: 'attn_mcq_1',
          prompt: 'In scaled dot-product attention, which projection carries the actual token content blended into the output?',
          options: [
            {
              text: 'Queries ($Q$)',
              impliedMisconception: 'confuses Queries with Values in attention output blending',
            },
            {
              text: 'Keys ($K$)',
              impliedMisconception: 'confuses Keys with Values when aggregating token content',
            },
            { text: 'Values ($V$)' },
            {
              text: 'The scalar $\\sqrt{d_k}$',
              impliedMisconception: 'mistakes the variance-scaling factor for content representations',
            },
          ],
          correctIndex: 2,
          hint: 'Attention weights are computed using $Q$ and $K$, then multiplied by __.',
          explanation: 'Softmax weights score how relevant each Key is to the Query, then take a weighted sum of Value vectors.',
          difficulty: 1,
        },
        {
          id: 'attn_mcq_2',
          prompt: 'Why do we divide $QK^T$ by $\\sqrt{d_k}$ before applying softmax?',
          options: [
            {
              text: 'To force all tokens to receive equal attention weights',
              impliedMisconception: 'believes scaling flattens attention weights to uniform',
            },
            { text: 'To keep dot-product variance near 1 so softmax gradients do not vanish' },
            {
              text: 'To reduce sequence length from $n^2$ to $n$',
              impliedMisconception: 'confuses logit scaling with algorithmic complexity reduction',
            },
            {
              text: 'To ensure $Q$ and $K$ matrices become orthogonal',
              impliedMisconception: 'confuses scalar normalization with orthogonalization',
            },
          ],
          correctIndex: 1,
          hint: 'How does the variance of a sum of $d_k$ independent products scale?',
          explanation: 'Dot-product variance grows linearly with $d_k$, pushing softmax into flat saturated regions without $1/\\sqrt{d_k}$ scaling.',
          difficulty: 1,
        },
        {
          id: 'attn_mcq_3',
          prompt: 'Without positional encodings, how does standard self-attention treat input token order?',
          options: [
            {
              text: 'It strictly reads tokens left to right like an RNN',
              impliedMisconception: 'assumes self-attention has built-in sequential recurrence',
            },
            { text: 'It is permutation equivariant—shuffling inputs just shuffles outputs' },
            {
              text: 'It only attends to the first and last tokens',
              impliedMisconception: 'confuses global self-attention with local windowing',
            },
            {
              text: 'It ignores duplicate words automatically',
              impliedMisconception: 'confuses dot-product similarity with deduplication',
            },
          ],
          correctIndex: 1,
          hint: 'Does any operation inside unmasked $QK^T$ depend on array index?',
          explanation: 'Unmasked dot products compare token vectors regardless of index, so positional information must be injected explicitly.',
          difficulty: 2,
        },
        {
          id: 'attn_mcq_4',
          prompt: 'Why use multiple attention heads instead of a single large head of dimension $d_{model}$?',
          options: [
            { text: 'Separate heads can simultaneously attend to distinct relational subspaces' },
            {
              text: 'It eliminates the need for softmax entirely',
              impliedMisconception: 'believes multi-head attention removes probability normalization',
            },
            {
              text: 'It makes training memory strictly constant with context length',
              impliedMisconception: 'confuses multi-head projection splitting with linear attention',
            },
            {
              text: 'It forces every head to learn identical weights',
              impliedMisconception: 'ignores subspace specialization across attention heads',
            },
          ],
          correctIndex: 0,
          hint: 'Think about tracking syntax AND long-range coreference at the same position.',
          explanation: 'Multiple smaller heads prevent averaging out competing signals across different syntactic or semantic relationships.',
          difficulty: 2,
        },
        {
          id: 'attn_mcq_5',
          prompt: 'What breaks first when you double the context length $n$ in vanilla full self-attention?',
          options: [
            {
              text: 'The embedding lookup table size quadruples',
              impliedMisconception: 'confuses vocabulary matrix size with attention map size',
            },
            { text: 'The $QK^T$ attention score matrix memory and compute quadruple ($O(n^2)$)' },
            {
              text: 'The parameter count of $W_Q, W_K, W_V$ quadruples',
              impliedMisconception: 'confuses sequence length $n$ with projection dimension $d_k$',
            },
            {
              text: 'Softmax outputs stop summing to 1',
              impliedMisconception: 'believes softmax normalization fails on longer rows',
            },
          ],
          correctIndex: 1,
          hint: 'Consider the shape of $QK^T$ as a function of sequence length $n$.',
          explanation: 'Every token scores against every other token, producing an $n \\times n$ matrix that scales quadratically with $n$.',
          difficulty: 3,
        },
      ],
    });
  }

  const flagged = existingMisconceptions[0];
  return McqBatchSchema.parse({
    targetNodeId: id,
    items: [
      {
        id: `${id}_mcq_1`,
        prompt: `Which statement best captures the core idea of **${label}**?`,
        options: [
          { text: summary },
          {
            text: `It relies only on memorizing fixed labels for ${label} without causal relationships.`,
            impliedMisconception:
              flagged ?? `treats ${label} as surface memorization rather than causal mechanism`,
          },
          {
            text: `Its behavior stays identical even when every underlying assumption changes.`,
            impliedMisconception: `ignores governing constraints and boundary conditions of ${label}`,
          },
          {
            text: `It replaces the need for any prerequisite or foundational context.`,
            impliedMisconception: `treats ${label} as isolated from prerequisite mechanisms`,
          },
        ],
        correctIndex: 0,
        hint: `Focus on what causes ${label} to behave the way it does.`,
        explanation: `${label} is governed by its underlying mechanism: ${summary}`,
        difficulty: 1,
      },
      {
        id: `${id}_mcq_2`,
        prompt: `When studying **${label}**, what is the most reliable check that you moved past surface familiarity?`,
        options: [
          {
            text: `Repeating the textbook title faster from memory`,
            impliedMisconception: `confuses recall speed with causal understanding of ${label}`,
          },
          { text: `Predicting what changes when a key constraint or input in ${label} is perturbed` },
          {
            text: `Ignoring edge cases because they rarely happen`,
            impliedMisconception: `dismisses failure modes when reasoning about ${label}`,
          },
          {
            text: `Picking a multiple-choice answer without explaining why`,
            impliedMisconception: `relies on recognition-only guessing instead of causal explanation`,
          },
        ],
        correctIndex: 1,
        hint: 'Ask yourself what breaks if one condition flips.',
        explanation: 'Causal understanding lets you predict how outputs shift when inputs or assumptions change.',
        difficulty: 1,
      },
      {
        id: `${id}_mcq_3`,
        prompt: `What happens if you apply **${label}** outside the conditions where its core assumptions hold?`,
        options: [
          { text: `Its conclusions can break down or produce misleading results` },
          {
            text: `It automatically self-corrects with zero error`,
            impliedMisconception: `assumes ${label} generalizes unconditionally across all contexts`,
          },
          {
            text: `Its surface terminology stops being defined but outcomes stay exact`,
            impliedMisconception: `separates conceptual assumptions from real outcomes in ${label}`,
          },
          {
            text: `Only cosmetic formatting changes`,
            impliedMisconception: `underestimates assumption sensitivity in ${label}`,
          },
        ],
        correctIndex: 0,
        hint: 'Think about why models and rules state preconditions.',
        explanation: 'Every conceptual framework depends on assumptions; violating them produces failure modes.',
        difficulty: 2,
      },
      {
        id: `${id}_mcq_4`,
        prompt: `How do anchor concepts you already know help you reason about **${label}**?`,
        options: [
          {
            text: `They let you skip checking where the analogy stops working`,
            impliedMisconception: `over-extends analogies without testing structural limits`,
          },
          {
            text: `They guarantee ${label} is completely identical to the anchor`,
            impliedMisconception: `equates analogous concepts with identical mechanisms`,
          },
          { text: `They provide structural parallels while highlighting the exact new twist ${label} introduces` },
          {
            text: `They replace evidence and causal verification`,
            impliedMisconception: `treats intuition as sufficient proof without causal checks`,
          },
        ],
        correctIndex: 2,
        hint: 'Strong analogies note both what carries over AND what differs.',
        explanation: 'Productive scaffolding maps shared structure from an anchor and pins down what changes in the target.',
        difficulty: 2,
      },
      {
        id: `${id}_mcq_5`,
        prompt: `Which reasoning pattern would unlock deep mastery of **${label}** in a Socratic challenge?`,
        options: [
          {
            text: `Guessing option letters quickly until one sticks`,
            impliedMisconception: `mistakes trial-and-error selection for genuine mastery`,
          },
          {
            text: `Stating the conclusion without explaining why alternatives fail`,
            impliedMisconception: `omits causal justification when defending claims about ${label}`,
          },
          {
            text: `Memorizing one worked example verbatim`,
            impliedMisconception: `relies on rote example matching rather than transferable principles`,
          },
          { text: `Explaining why the mechanism works in your own words and transferring it to a novel edge case` },
        ],
        correctIndex: 3,
        hint: 'Mastery requires articulating "why" and handling transfer.',
        explanation: 'Deep mastery combines causal explanation with accurate prediction on unfamiliar scenarios.',
        difficulty: 3,
      },
    ],
  });
}

export function generateMockDrillBatch(context: SessionContext): DrillBatch {
  const { id, label } = context.targetNode;

  if (id === 'quadratic_equations' || id === 'factoring_quadratics') {
    return DrillBatchSchema.parse({
      targetNodeId: id,
      items: [
        {
          id: 'quad_drill_1',
          prompt: 'Solve for the positive root of $x^2 - 4 = 0$.',
          expectedAnswer: '2',
          acceptedVariants: ['x = 2', '2.0'],
          gradingMode: 'numeric',
          hint: 'Add $4$ to both sides, then take the positive square root.',
          explanation: '$x^2 = 4 \\implies x = \\pm 2$; the positive root is $2$.',
          commonErrors: [
            {
              pattern: '-2',
              matchType: 'numeric',
              impliedMisconception: 'selected the negative root when asked for the positive root',
            },
            {
              pattern: '4',
              matchType: 'numeric',
              impliedMisconception: 'forgot to take the square root after isolating x^2',
            },
          ],
          difficulty: 1,
        },
        {
          id: 'quad_drill_2',
          prompt: 'What is the x-coordinate of the vertex of $y = (x - 3)^2 - 5$?',
          expectedAnswer: '3',
          acceptedVariants: ['x = 3', '3.0'],
          gradingMode: 'numeric',
          hint: 'Find the value of $x$ that makes $(x - 3)^2$ equal to $0$.',
          explanation: 'In vertex form $a(x - h)^2 + k$, the vertex x-coordinate is $h = 3$.',
          commonErrors: [
            {
              pattern: '-3',
              matchType: 'numeric',
              impliedMisconception: 'flips the sign of horizontal shift h inside (x - h)^2',
            },
            {
              pattern: '-5',
              matchType: 'numeric',
              impliedMisconception: 'reports vertical shift k instead of horizontal vertex coordinate h',
            },
          ],
          difficulty: 1,
        },
        {
          id: 'quad_drill_3',
          prompt: 'Compute the discriminant $b^2 - 4ac$ for $x^2 - 4x + 4 = 0$.',
          expectedAnswer: '0',
          acceptedVariants: ['0.0'],
          gradingMode: 'numeric',
          hint: 'Here $a = 1$, $b = -4$, and $c = 4$.',
          explanation: '$(-4)^2 - 4(1)(4) = 16 - 16 = 0$, giving one repeated real root.',
          commonErrors: [
            {
              pattern: '-32',
              matchType: 'numeric',
              impliedMisconception: 'drops parentheses when squaring negative b: writes -4^2 as -16',
            },
            {
              pattern: '32',
              matchType: 'numeric',
              impliedMisconception: 'adds 4ac instead of subtracting 4ac in the discriminant',
            },
          ],
          difficulty: 2,
        },
        {
          id: 'quad_drill_4',
          prompt: 'Simplify the expression $2(x + 1)$ into expanded algebraic form.',
          expectedAnswer: '2*x + 2',
          acceptedVariants: ['2x + 2', '2x+2'],
          gradingMode: 'math_expression',
          hint: 'Distribute the $2$ to both terms inside the parentheses.',
          explanation: 'Multiplying both terms by $2$ yields $2x + 2$.',
          commonErrors: [
            {
              pattern: '2x + 1',
              matchType: 'exact',
              impliedMisconception: 'fails to distribute coefficient to the constant term',
            },
          ],
          difficulty: 2,
        },
        {
          id: 'quad_drill_5',
          prompt: 'What is the axis-of-symmetry value $x = -b/(2a)$ for $y = 2x^2 - 2x + 1$?',
          expectedAnswer: '0.5',
          acceptedVariants: ['1/2', 'x = 1/2', 'x = 0.5'],
          gradingMode: 'math_expression',
          hint: 'Plug $a = 2$ and $b = -2$ carefully into $-b / (2a)$.',
          explanation: '$-(-2) / (2 \\cdot 2) = 2 / 4 = 1/2 = 0.5$.',
          commonErrors: [
            {
              pattern: '-0.5',
              matchType: 'numeric',
              impliedMisconception: 'drops the negative sign in -b/(2a)',
            },
            {
              pattern: '2',
              matchType: 'numeric',
              impliedMisconception: 'multiplies by a instead of dividing by 2a in axis of symmetry',
            },
          ],
          difficulty: 3,
        },
      ],
    });
  }

  if (id === 'self_attention_transformers') {
    return DrillBatchSchema.parse({
      targetNodeId: id,
      items: [
        {
          id: 'attn_drill_1',
          prompt: 'For key dimension $d_k = 64$, what scaling factor $\\sqrt{d_k}$ divides $QK^T$?',
          expectedAnswer: '8',
          acceptedVariants: ['8.0', 'sqrt(64)'],
          gradingMode: 'numeric',
          hint: 'Compute the positive square root of $64$.',
          explanation: '$\\sqrt{64} = 8$, keeping logit variance near 1.',
          commonErrors: [
            {
              pattern: '64',
              matchType: 'numeric',
              impliedMisconception: 'divides logits by d_k instead of sqrt(d_k)',
            },
            {
              pattern: '32',
              matchType: 'numeric',
              impliedMisconception: 'divides d_k by 2 instead of taking sqrt(d_k)',
            },
          ],
          difficulty: 1,
        },
        {
          id: 'attn_drill_2',
          prompt: 'Which projection vector (`Query`, `Key`, or `Value`) carries the content blended into the output?',
          expectedAnswer: 'Value',
          acceptedVariants: ['V', 'values'],
          gradingMode: 'exact_text',
          hint: 'Softmax weights score $Q$ against $K$, then weight __.',
          explanation: 'Output is a weighted sum of Value vectors.',
          commonErrors: [
            {
              pattern: 'key',
              matchType: 'exact',
              impliedMisconception: 'confuses Keys with Values in attention output aggregation',
            },
            {
              pattern: 'query',
              matchType: 'exact',
              impliedMisconception: 'confuses Queries with Values in attention output aggregation',
            },
          ],
          difficulty: 1,
        },
        {
          id: 'attn_drill_3',
          prompt: 'What is the probability assigned to each of 2 tied tokens by softmax?',
          expectedAnswer: '0.5',
          acceptedVariants: ['1/2', '0.50'],
          gradingMode: 'math_expression',
          hint: 'Equal logits produce equal probabilities summing to $1$.',
          explanation: 'Two identical logits split the total probability mass evenly: $1/2 = 0.5$.',
          commonErrors: [
            {
              pattern: '1',
              matchType: 'numeric',
              impliedMisconception: 'forgets softmax weights must sum to 1 across tokens',
            },
          ],
          difficulty: 2,
        },
        {
          id: 'attn_drill_4',
          prompt: 'How many total entries are in the $QK^T$ score matrix for a sequence of length $n = 10$?',
          expectedAnswer: '100',
          acceptedVariants: ['10^2'],
          gradingMode: 'numeric',
          hint: 'Every token scores against every token ($n \\times n$).',
          explanation: 'Full self-attention creates an $n \\times n = 10 \\times 10 = 100$ score matrix.',
          commonErrors: [
            {
              pattern: '20',
              matchType: 'numeric',
              impliedMisconception: 'assumes attention score matrix scales linearly (2n) instead of quadratically (n^2)',
            },
          ],
          difficulty: 2,
        },
        {
          id: 'attn_drill_5',
          prompt: 'With $d_{model} = 512$ split equally across $h = 8$ heads, what is the per-head dimension $d_k$?',
          expectedAnswer: '64',
          acceptedVariants: ['512/8'],
          gradingMode: 'math_expression',
          hint: 'Divide $d_{model}$ evenly by the number of heads $h$.',
          explanation: '$d_k = d_{model} / h = 512 / 8 = 64$.',
          commonErrors: [
            {
              pattern: '512',
              matchType: 'numeric',
              impliedMisconception: 'forgets multi-head attention splits d_model across heads',
            },
          ],
          difficulty: 3,
        },
      ],
    });
  }

  return DrillBatchSchema.parse({
    targetNodeId: id,
    items: [
      {
        id: `${id}_drill_1`,
        prompt: `What fraction represents half of a full system balance (enter decimal or fraction)?`,
        expectedAnswer: '0.5',
        acceptedVariants: ['1/2', '0.50'],
        gradingMode: 'math_expression',
        hint: 'Write one out of two equal parts.',
        explanation: 'Half is $1/2 = 0.5$. Practicing quick numeric fluency prepares you to reason precisely about ' + label + '.',
        commonErrors: [
          {
            pattern: '2',
            matchType: 'numeric',
            impliedMisconception: 'inverts fraction ratio when quantifying proportions',
          },
        ],
        difficulty: 1,
      },
      {
        id: `${id}_drill_2`,
        prompt: `In causal reasoning for **${label}**, what single word links an effect back to its underlying reason? (starts with "b")`,
        expectedAnswer: 'because',
        acceptedVariants: ['because'],
        gradingMode: 'exact_text',
        hint: 'Think of the word you use right before explaining *why*.',
        explanation: 'Using explicit "because..." chains forces causal clarity instead of surface recall.',
        commonErrors: [
          {
            pattern: 'maybe',
            matchType: 'exact',
            impliedMisconception: 'relies on hedged guesses rather than causal explanation',
          },
        ],
        difficulty: 1,
      },
      {
        id: `${id}_drill_3`,
        prompt: 'If a baseline rate of $4$ doubles across one scaling step, what is the new value?',
        expectedAnswer: '8',
        acceptedVariants: ['8.0', '4*2'],
        gradingMode: 'math_expression',
        hint: 'Multiply $4$ by $2$.',
        explanation: 'Doubling scales linearly: $4 \\times 2 = 8$.',
        commonErrors: [
          {
            pattern: '6',
            matchType: 'numeric',
            impliedMisconception: 'confuses doubling (+100% multiplicative) with adding 2',
          },
        ],
        difficulty: 2,
      },
      {
        id: `${id}_drill_4`,
        prompt: `When an idea generalizes beyond one example in **${label}**, we call that skill __. (1 word)`,
        expectedAnswer: 'transfer',
        acceptedVariants: ['generalization'],
        gradingMode: 'exact_text',
        hint: 'Starts with "t" — moving knowledge from one context to a novel one.',
        explanation: 'Transfer means applying the governing mechanism to unfamiliar scenarios.',
        commonErrors: [
          {
            pattern: 'memorization',
            matchType: 'exact',
            impliedMisconception: 'confuses rote memorization with transferable understanding',
          },
        ],
        difficulty: 2,
      },
      {
        id: `${id}_drill_5`,
        prompt: 'Evaluate the ratio $3/4$ as a decimal number.',
        expectedAnswer: '0.75',
        acceptedVariants: ['3/4', '.75'],
        gradingMode: 'math_expression',
        hint: 'Divide $3$ by $4$.',
        explanation: '$3 / 4 = 0.75$.',
        commonErrors: [
          {
            pattern: '0.34',
            matchType: 'numeric',
            impliedMisconception: 'concatenates numerator and denominator digits instead of dividing',
          },
        ],
        difficulty: 3,
      },
    ],
  });
}

export async function generatePracticeBatch(
  options: GeneratePracticeBatchOptions<'mcq'>,
): Promise<McqBatch>;
export async function generatePracticeBatch(
  options: GeneratePracticeBatchOptions<'drill'>,
): Promise<DrillBatch>;
export async function generatePracticeBatch(
  options: GeneratePracticeBatchOptions,
): Promise<McqBatch | DrillBatch>;
export async function generatePracticeBatch(
  options: GeneratePracticeBatchOptions,
): Promise<McqBatch | DrillBatch> {
  const validatedContext = SessionContextSchema.parse(options.context);

  if (options.providerId === 'mock') {
    return options.format === 'mcq'
      ? generateMockMcqBatch(validatedContext)
      : generateMockDrillBatch(validatedContext);
  }

  const liveProviderId = options.providerId;
  const system = buildPracticeBatchSystemPrompt(options.format, validatedContext);
  const rawInstructions =
    options.format === 'mcq' ? RAW_MCQ_JSON_INSTRUCTIONS : RAW_DRILL_JSON_INSTRUCTIONS;
  const totalAttempts = Math.max(1, (options.maxRetries ?? 2) + 1);

  return withModelFallback({
    primaryModelId: options.modelId,
    fallbackModelIds: options.fallbackModelIds,
    signal: options.signal,
    run: async (activeModelId) => {
      const model = createLanguageModel({
        providerId: liveProviderId,
        modelId: activeModelId,
        apiKey: options.apiKey,
      });

      const providerOptions = buildProviderOptions(
        liveProviderId,
        activeModelId,
        'practice_generation',
      );
      let lastError: unknown;
      let useJsonTextFallback = liveProviderId === 'openrouter';

      for (let attempt = 1; attempt <= totalAttempts; attempt += 1) {
        const retryNote =
          attempt > 1
            ? `\n\nPrevious attempt failed (${
                lastError instanceof Error ? lastError.message : String(lastError)
              }). Return strictly valid JSON with 5 items and targetNodeId="${validatedContext.targetNode.id}".`
            : '';

        try {
          if (!useJsonTextFallback) {
            if (options.format === 'mcq') {
              const result = await generateText({
                model,
                output: Output.object({ schema: McqBatchSchema }),
                system,
                prompt: `Generate a 5-item graduated MCQ batch for "${validatedContext.targetNode.label}" (targetNodeId: "${validatedContext.targetNode.id}").${retryNote}`,
                abortSignal: options.signal,
                ...(supportsCustomTemperature(liveProviderId, activeModelId)
                  ? { temperature: 0.4 }
                  : {}),
                maxOutputTokens: 3072,
                ...(providerOptions ? { providerOptions } : {}),
              });
              return McqBatchSchema.parse({
                ...result.output,
                targetNodeId: validatedContext.targetNode.id,
              });
            }

            const result = await generateText({
              model,
              output: Output.object({ schema: DrillBatchSchema }),
              system,
              prompt: `Generate a 5-item graduated Drill batch for "${validatedContext.targetNode.label}" (targetNodeId: "${validatedContext.targetNode.id}").${retryNote}`,
              abortSignal: options.signal,
              ...(supportsCustomTemperature(liveProviderId, activeModelId)
                ? { temperature: 0.4 }
                : {}),
              maxOutputTokens: 3072,
              ...(providerOptions ? { providerOptions } : {}),
            });
            return DrillBatchSchema.parse({
              ...result.output,
              targetNodeId: validatedContext.targetNode.id,
            });
          }

          const fallback = await generateText({
            model,
            system: `${system}\n\n${rawInstructions}`,
            prompt: `Generate a 5-item graduated ${options.format.toUpperCase()} batch for "${validatedContext.targetNode.label}" (targetNodeId: "${validatedContext.targetNode.id}") and output ONLY valid JSON.${retryNote}`,
            abortSignal: options.signal,
            ...(supportsCustomTemperature(liveProviderId, activeModelId)
              ? { temperature: 0.35 }
              : {}),
            maxOutputTokens: 3072,
            ...(providerOptions ? { providerOptions } : {}),
          });

          return options.format === 'mcq'
            ? extractAndParseMcqBatch(fallback.text, validatedContext.targetNode.id)
            : extractAndParseDrillBatch(fallback.text, validatedContext.targetNode.id);
        } catch (error) {
          if (error instanceof DOMException && error.name === 'AbortError') {
            throw error;
          }
          if (isRetryableModelFallbackError(error)) {
            throw error;
          }
          lastError = error;
          useJsonTextFallback = true;
        }
      }

      throw new Error(
        `Practice batch generation failed after ${totalAttempts} attempt(s): ${
          lastError instanceof Error ? lastError.message : String(lastError)
        }`,
      );
    },
  });
}
