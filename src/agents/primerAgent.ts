import { Output, generateText } from 'ai';
import {
  GeneratedPrimerPayloadSchema,
  NodePrimerSchema,
  SessionContextSchema,
  VisualBlockSchema,
  type GeneratedPrimerPayload,
  type NodePrimer,
  type ProviderId,
  type SessionContext,
  type VisualBlock,
} from '../schema';
import {
  AUDIENCE_REGISTER_GUIDANCE,
  formatAnchorNodesBlock,
  formatTargetNodeBlock,
} from './prompts';
import { createLanguageModel } from './provider';

export type GenerateNodePrimerOptions = {
  context: SessionContext;
  providerId: ProviderId;
  modelId?: string;
  apiKey?: string | null;
  signal?: AbortSignal;
  maxRetries?: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractBalancedJson(raw: string): string {
  const fenceMatch = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch?.[1] ? fenceMatch[1].trim() : raw.trim();
  const start = candidate.indexOf('{');
  if (start === -1) {
    throw new Error('No JSON object found in primer output.');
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
      if (depth === 0) return candidate.slice(start, i + 1);
    }
  }

  throw new Error('Unterminated JSON object in primer output.');
}

/**
 * Extracts and validates a `GeneratedPrimerPayload` from raw LLM text output.
 * Validates each visual block independently so a malformed visual degrades gracefully
 * without discarding the expository lesson.
 */
export function extractAndParsePrimerPayload(rawText: string): GeneratedPrimerPayload {
  const jsonSlice = extractBalancedJson(rawText);
  const parsed: unknown = JSON.parse(jsonSlice);
  if (!isRecord(parsed)) {
    throw new Error('Primer output must be a JSON object.');
  }

  const rawVisuals = Array.isArray(parsed.visuals) ? parsed.visuals : [];
  const validVisuals: VisualBlock[] = [];
  for (const item of rawVisuals) {
    const res = VisualBlockSchema.safeParse(item);
    if (res.success) {
      validVisuals.push(res.data);
    }
    if (validVisuals.length >= 2) break;
  }

  return GeneratedPrimerPayloadSchema.parse({
    ...parsed,
    visuals: validVisuals,
  });
}

function buildPrimerSystemPrompt(context: SessionContext): string {
  return [
    'You are the Epistemic Atlas Expository Primer Author.',
    'MISSION: Write a concise, crystal-clear, anchored micro-lesson that helps the learner acquire the core mental model of the target concept BEFORE entering an active Socratic challenge.',
    '',
    AUDIENCE_REGISTER_GUIDANCE[context.pedagogicalConstraints.audienceLevel],
    '',
    'PEDAGOGICAL DESIGN RULES:',
    '- Explicitly bridge from the learner’s owned anchor nodes when present so new mechanics attach to existing intuition.',
    '- Use crisp Markdown and LaTeX (`$...$` inline or `$$...$$` display math) whenever equations clarify the mechanism.',
    '- Keep sections focused and scannable (2–3 sections, ~2–4 sentences each)—never write a wall of text.',
    '- Include one concrete worked example and one sharp common pitfall/misconception.',
    '- Include 1 or 2 high-value structured `visuals` when helpful:',
    '  * Use `type: "plot"` for math, physics, probability, optimization, or ML curves. Provide valid mathematical `expression` strings using variable `x` and optional slider parameters (supported: `+ - * / ^ sin cos tan exp log ln sqrt abs tanh sigmoid relu min max pi e`) plus `xDomain: [min, max]` and optional interactive `sliders`.',
    '  * Use `type: "timeline"` for historical periods, scientific milestones, or chronological causal chains.',
    '  * Use `type: "diagram"` for architectures, pipelines, feedback loops, or conceptual flows (`layout: "horizontal" | "vertical" | "cycle"`).',
    '- End with a thought-provoking `selfCheckPrompt` that prepares the learner for the Socratic Challenge without giving away the answer.',
    '- NEVER invent numeric proficiency scores or graph coordinates.',
    '',
    formatTargetNodeBlock(context),
    '',
    formatAnchorNodesBlock(context),
  ].join('\n');
}

const RAW_PRIMER_JSON_INSTRUCTIONS = [
  'Return ONLY a single raw JSON object (no markdown fences, no commentary) matching this exact shape:',
  '{',
  '  "title": "<Concise Lesson Title>",',
  '  "bridgeFromAnchors": "<Markdown bridging from known anchor concepts>",',
  '  "sections": [{ "heading": "<Heading>", "bodyMarkdown": "<Markdown + LaTeX>" }],',
  '  "workedExample": { "title": "<Worked Example Title>", "contentMarkdown": "<Markdown + LaTeX>" },',
  '  "commonPitfall": "<Common misconception and why it fails>",',
  '  "visuals": [',
  '    { "type": "plot", "title": "...", "xLabel": "x", "yLabel": "y", "xDomain": [-5, 5], "sliders": [{ "name": "a", "label": "Slope a", "min": -3, "max": 3, "step": 0.5, "defaultValue": 1 }], "series": [{ "label": "f(x)", "expression": "a * x", "style": "line", "color": "indigo" }], "annotations": [] }',
  '    // OR { "type": "timeline", "title": "...", "events": [{ "dateLabel": "...", "title": "...", "summary": "...", "highlight": true }] }',
  '    // OR { "type": "diagram", "title": "...", "layout": "horizontal", "nodes": [{ "id": "a", "label": "...", "emphasis": "anchor" }], "edges": [{ "from": "a", "to": "b", "label": "..." }] }',
  '  ],',
  '  "selfCheckPrompt": "<1 open-ended causal question to test yourself in Challenge mode>"',
  '}',
].join('\n');

function buildMockPrimerPayload(context: SessionContext): GeneratedPrimerPayload {
  const { targetNode, anchorNodes } = context;
  const primaryAnchor = anchorNodes[0];
  const anchorBridgeLead = primaryAnchor
    ? `You already understand **${primaryAnchor.label}** (${Math.round(primaryAnchor.proficiency * 100)}%).`
    : 'Even without direct prerequisite nodes mastered yet, we can build this intuition from first principles.';

  if (targetNode.id === 'self_attention_transformers') {
    return GeneratedPrimerPayloadSchema.parse({
      title: 'How Scaled Dot-Product Self-Attention Routes Information',
      bridgeFromAnchors: `${anchorBridgeLead} Instead of multiplying vectors by fixed static weights, self-attention uses dot products between **queries** $Q$ and **keys** $K$ to decide *dynamically* which **values** $V$ to blend for every token.`,
      sections: [
        {
          heading: '1. Query-Key Alignment & Softmax Routing',
          bodyMarkdown:
            'Each token projects into a query $q_i$, key $k_j$, and value $v_j$. The raw compatibility score is the dot product $q_i \\cdot k_j$. Passing those scores through $\\text{softmax}$ produces convex attention weights that sum to $1$.',
        },
        {
          heading: '2. Why Scaling by $\\sqrt{d_k}$ Matters',
          bodyMarkdown:
            'When dimension $d_k$ grows, the variance of $q \\cdot k$ grows linearly with $d_k$. Without dividing by $\\sqrt{d_k}$, large logits saturate $\\text{softmax}$ into near-one-hot spikes where gradients vanish:\n\n$$\\text{Attention}(Q,K,V) = \\text{softmax}\\left(\\frac{QK^T}{\\sqrt{d_k}}\\right)V$$',
        },
      ],
      workedExample: {
        title: 'Two-Token Attention Weight Sensitivity',
        contentMarkdown:
          'Suppose token A has logit difference $\\Delta z = 2$ over token B. At temperature $\\tau = 1$ (properly scaled), weight on A is $\\sigma(2) \\approx 0.88$. If unscaled ($\\tau = 0.2$), $\\sigma(10) \\approx 0.99995$, leaving gradient $\\sigma(1-\\sigma) \\approx 4.5 \\times 10^{-5}$.',
      },
      commonPitfall:
        'Treating attention weights as fixed token-to-token lookup tables or forgetting that Values $V$—not Keys $K$—carry the actual content mixed into the output.',
      visuals: [
        {
          type: 'plot',
          title: 'Softmax Weight & Saturation vs. Temperature (Scaling)',
          caption: 'Drag τ smaller to simulate unscaled high-dimension dot products saturating into a sharp step.',
          xLabel: 'Logit gap Δz',
          yLabel: 'Attention weight σ(Δz / τ)',
          xDomain: [-6, 6],
          yDomain: [0, 1.05],
          sliders: [
            {
              name: 'tau',
              label: 'Temperature τ (∝ √d_k)',
              min: 0.25,
              max: 3,
              step: 0.25,
              defaultValue: 1,
            },
          ],
          series: [
            {
              label: 'Weight σ(Δz / τ)',
              expression: '1 / (1 + exp(-x / tau))',
              style: 'line',
              color: 'indigo',
            },
            {
              label: 'Gradient 4·σ(1−σ)',
              expression: '4 * (1 / (1 + exp(-x / tau))) * (1 - 1 / (1 + exp(-x / tau)))',
              style: 'area',
              color: 'emerald',
            },
          ],
          annotations: [{ x: 0, y: 0.5, label: 'Max gradient at Δz = 0' }],
        },
        {
          type: 'diagram',
          title: 'Scaled Dot-Product Attention Pipeline',
          layout: 'horizontal',
          nodes: [
            { id: 'qkv', label: 'Token Embeddings', sublabel: 'Project → Q, K, V', emphasis: 'anchor' },
            { id: 'dot', label: 'Scaled Dot Product', sublabel: 'QKᵀ / √d_k', emphasis: 'neutral' },
            { id: 'soft', label: 'Softmax Weights', sublabel: 'Row-wise probs', emphasis: 'neutral' },
            { id: 'out', label: 'Contextual Output', sublabel: 'Weighted sum of V', emphasis: 'target' },
          ],
          edges: [
            { from: 'qkv', to: 'dot', label: 'Q, K' },
            { from: 'dot', to: 'soft', label: 'logits' },
            { from: 'soft', to: 'out', label: '× V' },
          ],
        },
      ],
      selfCheckPrompt:
        'Why does removing the $1/\\sqrt{d_k}$ scaling factor hurt training most severely when embedding dimension $d_k$ is large?',
    });
  }

  if (targetNode.id === 'quadratic_equations') {
    return GeneratedPrimerPayloadSchema.parse({
      title: 'Quadratic Equations & Parabola Geometry',
      bridgeFromAnchors: `${anchorBridgeLead} Linear equations have a constant slope and make straight lines; adding an $x^2$ term bends the slope steadily, forming a symmetric **parabola**.`,
      sections: [
        {
          heading: '1. Vertex Form Reveals Shape Immediately',
          bodyMarkdown:
            'Writing a quadratic in vertex form makes every transformation obvious:\n\n$$y = a(x - h)^2 + k$$\n\nHere $(h, k)$ is the turning point (vertex), and $a$ controls whether the parabola opens upward ($a > 0$), downward ($a < 0$), wide, or narrow.',
        },
        {
          heading: '2. Roots Are Where the Curve Crosses the x-Axis',
          bodyMarkdown:
            'Setting $y = 0$ solves for the **roots** (x-intercepts). Depending on whether the vertex sits below, on, or above the x-axis, a parabola has $2$, $1$, or $0$ real roots.',
        },
      ],
      workedExample: {
        title: 'Finding Roots by Solving Vertex Form',
        contentMarkdown:
          'For $y = 1(x - 1)^2 - 4$, set $y = 0$:\n\n$$(x - 1)^2 = 4 \\implies x - 1 = \\pm 2 \\implies x = 3 \\text{ or } x = -1$$',
      },
      commonPitfall:
        'Forgetting the negative square root (writing only $x - 1 = +2$) or flipping the sign of $h$ inside $(x - h)^2$.',
      visuals: [
        {
          type: 'plot',
          title: 'Interactive Parabola Explorer: y = a(x − h)² + k',
          caption: 'Drag a, h, and k to see how the vertex and number of x-intercepts change.',
          xLabel: 'x',
          yLabel: 'y',
          xDomain: [-6, 6],
          yDomain: [-8, 8],
          sliders: [
            { name: 'a', label: 'Stretch / Flip (a)', min: -2, max: 2, step: 0.25, defaultValue: 1 },
            { name: 'h', label: 'Horizontal Shift (h)', min: -3, max: 3, step: 0.5, defaultValue: 1 },
            { name: 'k', label: 'Vertical Shift (k)', min: -5, max: 5, step: 0.5, defaultValue: -4 },
          ],
          series: [
            {
              label: 'y = a(x − h)² + k',
              expression: 'a * (x - h)^2 + k',
              style: 'line',
              color: 'indigo',
            },
            {
              label: 'x-axis (y = 0)',
              expression: '0',
              style: 'line',
              color: 'amber',
            },
          ],
          annotations: [],
        },
      ],
      selfCheckPrompt:
        'If $a > 0$ and you increase $k$ from $-4$ to $+2$, what happens to the number of real roots and *why*?',
    });
  }

  if (targetNode.id === 'silk_road_trade' || targetNode.id.includes('history') || targetNode.id.includes('roman') || targetNode.id.includes('silk')) {
    return GeneratedPrimerPayloadSchema.parse({
      title: `Historical Forces Behind ${targetNode.label}`,
      bridgeFromAnchors: `${anchorBridgeLead} History becomes much easier to reason about when you trace **incentives, geography, and institutional bottlenecks** rather than memorizing isolated dates.`,
      sections: [
        {
          heading: '1. Geography & Relay Networks',
          bodyMarkdown: `${targetNode.summary} Few travelers crossed the entire distance alone; instead, goods, technologies, and ideas moved through relay hubs where merchants specialized in regional terrain and languages.`,
        },
        {
          heading: '2. Beyond Goods: Ideas, Institutions & Fragility',
          bodyMarkdown:
            'Long-distance networks spread papermaking, mathematics, religions, and diplomatic norms—but also depended on political stability and could transmit shocks like disease or sudden route shifts.',
        },
      ],
      workedExample: {
        title: 'Relay Trade Economics',
        contentMarkdown:
          'Each oasis hub (e.g., Samarkand or Kashgar) lowered risk by supplying fresh pack animals, local guides, and credit notes—trading a small markup per hop for dramatically higher survival rates.',
      },
      commonPitfall:
        'Imagining the Silk Road as one paved highway traveled end-to-end by single caravans, rather than a shifting web of land and maritime corridors.',
      visuals: [
        {
          type: 'timeline',
          title: 'Key Inflection Points of Eurasian Overland Exchange',
          events: [
            {
              dateLabel: 'c. 130 BCE',
              title: 'Han Diplomatic Opening',
              summary: 'Zhang Qian’s missions west linked Chang’an to Central Asian oasis states.',
              highlight: true,
            },
            {
              dateLabel: '1st–3rd c. CE',
              title: 'Kushan & Roman Demand',
              summary: 'High-value silk, spices, glass, and horses flowed across interconnected empires.',
              highlight: false,
            },
            {
              dateLabel: '7th–10th c. CE',
              title: 'Tang & Abbasid Golden Age',
              summary: 'Cosmopolitan trade hubs spread papermaking, algebra, and astronomy.',
              highlight: true,
            },
            {
              dateLabel: '13th–14th c. CE',
              title: 'Pax Mongolica & Maritime Shift',
              summary: 'Unified steppe security briefly surged overland travel before maritime routes rose.',
              highlight: false,
            },
          ],
        },
        {
          type: 'diagram',
          title: 'Relay Exchange Mechanism',
          layout: 'horizontal',
          nodes: [
            { id: 'east', label: 'East Asia', sublabel: 'Silk, paper, porcelain', emphasis: 'anchor' },
            { id: 'central', label: 'Oasis Hubs', sublabel: 'Samarkand · Relay credit', emphasis: 'target' },
            { id: 'west', label: 'Mediterranean', sublabel: 'Glass, silver, wool', emphasis: 'neutral' },
          ],
          edges: [
            { from: 'east', to: 'central', label: 'caravans' },
            { from: 'central', to: 'west', label: 'maritime & land' },
          ],
        },
      ],
      selfCheckPrompt:
        'Why did political stability in intermediate steppe empires matter so much for trade volume between distant regions?',
    });
  }

  // General high-signal Primer for any ML/Math/Explored topic
  const isMathOrMl =
    /(probability|bayes|gradient|loss|entropy|regulariz|bias|variance|diffusion|calculus|algebra|linear|vector|cosine|embedding|matrix|neural|optimization|model)/i.test(
      `${targetNode.label} ${targetNode.summary}`,
    );

  const visuals: VisualBlock[] = isMathOrMl
    ? [
        {
          type: 'plot',
          title: `Parameter Sensitivity Curve for ${targetNode.label}`,
          caption: 'Explore how balancing capacity / regularization strength λ shifts the trade-off curve.',
          xLabel: 'Effective Complexity x',
          yLabel: 'Objective / Error',
          xDomain: [0.5, 6],
          yDomain: [0, 5],
          sliders: [
            {
              name: 'lam',
              label: 'Penalty / Scale (λ)',
              min: 0.2,
              max: 2,
              step: 0.2,
              defaultValue: 0.8,
            },
          ],
          series: [
            {
              label: 'Total Trade-off',
              expression: '2.2 / x + 0.22 * lam * (x - 1)^2 + 0.35',
              style: 'line',
              color: 'indigo',
            },
            {
              label: 'Approximation Term',
              expression: '2.2 / x',
              style: 'line',
              color: 'emerald',
            },
            {
              label: 'Variance / Penalty Term',
              expression: '0.22 * lam * (x - 1)^2',
              style: 'area',
              color: 'amber',
            },
          ],
          annotations: [],
        },
        {
          type: 'diagram',
          title: `Conceptual Bridge to ${targetNode.label}`,
          layout: 'horizontal',
          nodes: [
            {
              id: 'anchor',
              label: primaryAnchor?.label ?? 'Prior Intuition',
              sublabel: 'Owned mental model',
              emphasis: 'anchor',
            },
            {
              id: 'mech',
              label: 'Core Mechanism',
              sublabel: 'Causal constraint',
              emphasis: 'neutral',
            },
            {
              id: 'target',
              label: targetNode.label,
              sublabel: 'Target mastery',
              emphasis: 'target',
            },
          ],
          edges: [
            { from: 'anchor', to: 'mech', label: 'analogy' },
            { from: 'mech', to: 'target', label: 'transfer' },
          ],
        },
      ]
    : [
        {
          type: 'diagram',
          title: `Mental Model Architecture: ${targetNode.label}`,
          layout: 'horizontal',
          nodes: [
            {
              id: 'anchor',
              label: primaryAnchor?.label ?? 'Everyday Intuition',
              sublabel: 'Starting point',
              emphasis: 'anchor',
            },
            {
              id: 'driver',
              label: 'Governing Cause',
              sublabel: 'Why behavior arises',
              emphasis: 'neutral',
            },
            {
              id: 'target',
              label: targetNode.label,
              sublabel: 'Observable effect',
              emphasis: 'target',
            },
          ],
          edges: [
            { from: 'anchor', to: 'driver', label: 'bridges to' },
            { from: 'driver', to: 'target', label: 'produces' },
          ],
        },
      ];

  return GeneratedPrimerPayloadSchema.parse({
    title: `Core Mental Model: ${targetNode.label}`,
    bridgeFromAnchors: `${anchorBridgeLead} We can understand **${targetNode.label}** by seeing what problem it solves and what constraint governs its behavior.`,
    sections: [
      {
        heading: '1. Core Mechanism',
        bodyMarkdown: `${targetNode.summary}\n\nFocus on the causal link between inputs, governing constraints, and observed outcomes rather than memorizing surface labels.`,
      },
      {
        heading: '2. Trade-offs & Boundary Conditions',
        bodyMarkdown: `Every mechanism behind **${targetNode.label}** involves a balance: pushing one parameter too far creates a predictable failure mode. Identifying that boundary is the fastest route to genuine transfer mastery.`,
      },
    ],
    workedExample: {
      title: `Perturbation Check on ${targetNode.label}`,
      contentMarkdown: `Ask two concrete questions when applying **${targetNode.label}**:\n\n1. *What stays invariant* when scale or context changes?\n2. *Which assumption breaks first* under extreme conditions?`,
    },
    commonPitfall: `Confusing a surface description of ${targetNode.label} with the underlying causal reason it works—which fails as soon as a problem looks slightly unfamiliar.`,
    visuals,
    selfCheckPrompt: `In your own words, *why* does ${targetNode.label} work the way it does, and what breaks if its core assumption is violated?`,
  });
}

/**
 * Generates an anchored expository Primer (with optional interactive visual figures)
 * for a target node. Does NOT modify proficiency or retention—mastery is still earned
 * strictly via the Socratic Challenge + Cartographer loop.
 */
export async function generateNodePrimer({
  context,
  providerId,
  modelId,
  apiKey,
  signal,
  maxRetries = 2,
}: GenerateNodePrimerOptions): Promise<NodePrimer> {
  const validatedContext = SessionContextSchema.parse(context);
  const generatedAt = new Date().toISOString();

  if (providerId === 'mock') {
    const mockPayload = buildMockPrimerPayload(validatedContext);
    return NodePrimerSchema.parse({
      ...mockPayload,
      nodeId: validatedContext.targetNode.id,
      audienceLevel: validatedContext.pedagogicalConstraints.audienceLevel,
      generatedByProvider: 'mock',
      generatedAt,
    });
  }

  const model = createLanguageModel({
    providerId,
    modelId,
    apiKey,
  });

  const system = buildPrimerSystemPrompt(validatedContext);
  const totalAttempts = Math.max(1, maxRetries + 1);
  let lastError: unknown;
  let useJsonTextFallback = false;

  for (let attempt = 1; attempt <= totalAttempts; attempt += 1) {
    const retryNote =
      attempt > 1
        ? `\n\nPrevious attempt failed validation (${
            lastError instanceof Error ? lastError.message : String(lastError)
          }). Return strictly valid JSON matching the schema.`
        : '';

    try {
      let payload: GeneratedPrimerPayload;

      if (!useJsonTextFallback) {
        const result = await generateText({
          model,
          output: Output.object({ schema: GeneratedPrimerPayloadSchema }),
          system,
          prompt: `Author an anchored expository primer with 1–2 relevant visual figures for "${validatedContext.targetNode.label}".${retryNote}`,
          abortSignal: signal,
          temperature: 0.45,
        });
        payload = GeneratedPrimerPayloadSchema.parse(result.output);
      } else {
        const fallback = await generateText({
          model,
          system: `${system}\n\n${RAW_PRIMER_JSON_INSTRUCTIONS}`,
          prompt: `Author an anchored expository primer for "${validatedContext.targetNode.label}" and output ONLY valid JSON.${retryNote}`,
          abortSignal: signal,
          temperature: 0.35,
        });
        payload = extractAndParsePrimerPayload(fallback.text);
      }

      return NodePrimerSchema.parse({
        ...payload,
        nodeId: validatedContext.targetNode.id,
        audienceLevel: validatedContext.pedagogicalConstraints.audienceLevel,
        generatedByProvider: providerId,
        generatedAt,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw error;
      }
      lastError = error;
      useJsonTextFallback = true;
    }
  }

  throw new Error(
    `Failed to generate primer after ${totalAttempts} attempt(s): ${
      lastError instanceof Error ? lastError.message : String(lastError)
    }`,
  );
}
