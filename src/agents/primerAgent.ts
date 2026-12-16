import { streamText } from 'ai';
import {
  NodePrimerSchema,
  SessionContextSchema,
  type NodePrimer,
  type ProviderId,
  type SessionContext,
} from '../schema';
import { streamMockText } from './mockAgent';
import {
  AUDIENCE_REGISTER_GUIDANCE,
  formatAnchorNodesBlock,
  formatTargetNodeBlock,
} from './prompts';
import { createLanguageModel } from './provider';

export type StreamNodePrimerOptions = {
  context: SessionContext;
  providerId: ProviderId;
  modelId?: string;
  apiKey?: string | null;
  signal?: AbortSignal;
  onToken?: (chunk: string) => void;
  mockChunkDelayMs?: number;
};

/**
 * Builds the concise streaming Markdown + inline `epistemic-visual` prompt.
 * Using single-pass `streamText` eliminates multi-attempt `json_schema` retries
 * and delivers readable prose on token 1 (even on free/reasoning OpenRouter models).
 */
export function buildStreamingPrimerSystemPrompt(context: SessionContext): string {
  return [
    'You are the Epistemic Atlas Expository Primer Author.',
    'MISSION: Stream a concise, anchored micro-lesson in crisp Markdown + LaTeX so the learner acquires the core mental model BEFORE entering an active Socratic challenge.',
    '',
    AUDIENCE_REGISTER_GUIDANCE[context.pedagogicalConstraints.audienceLevel],
    '',
    'REQUIRED STRUCTURE (keep the entire lesson concise, ~280–420 words total):',
    '## Bridge From What You Know',
    '- Connect the target concept directly to the learner’s owned anchor nodes (if present).',
    '## Core Mechanism',
    '- Explain the governing cause/mechanism clearly using Markdown and LaTeX (`$...$` inline or `$$...$$` display math).',
    '- Embed ONE compact interactive figure using a fenced ```epistemic-visual JSON block right after explaining the mechanism:',
    '  * For math, physics, ML, or probability: `{"type":"plot","title":"...","xLabel":"x","yLabel":"y","xDomain":[-5,5],"sliders":[{"name":"a","label":"Parameter a","min":-2,"max":2,"step":0.5,"defaultValue":1}],"series":[{"label":"f(x)","expression":"a * x","style":"line","color":"indigo"}]}` (supported ops: `+ - * / ^ sin cos tan exp log ln sqrt abs tanh sigmoid relu min max pi e`).',
    '  * For history or scientific evolution: `{"type":"timeline","title":"...","events":[{"dateLabel":"...","title":"...","summary":"...","highlight":true}]}`.',
    '  * For geography, empires, migrations, or trade routes: `{"type":"map","title":"...","region":"eurasia","markers":[{"label":"Samarkand","lon":66.96,"lat":39.65,"note":"Central Asian oasis hub","emphasis":"primary"}],"routes":[{"label":"Overland Route","coordinates":[[108.94,34.26],[66.96,39.65],[44.37,33.31]],"dashed":false,"color":"amber"}]}` (`region`: `"world"|"eurasia"|"mediterranean"|"europe"|"asia"|"middle_east"|"africa"|"americas"|"custom"`).',
    '  * For pipelines, architectures, or cause-effect flows: `{"type":"diagram","title":"...","layout":"horizontal","nodes":[{"id":"a","label":"...","sublabel":"...","emphasis":"anchor"}],"edges":[{"from":"a","to":"b","label":"..."}]}`.',
    '## Worked Example',
    '- One concrete worked example or perturbation check.',
    '## Common Pitfall',
    '- One sharp misconception and why it fails.',
    '## Ready to Test Yourself?',
    '- End with 1 open-ended causal question (no answer) preparing the learner for the Socratic Challenge.',
    '',
    'RULES:',
    '- Output directly without preambles or meta-commentary.',
    '- Valid JSON only inside ```epistemic-visual fences (no comments or trailing commas).',
    '- NEVER invent numeric proficiency scores or spatial coordinates.',
    '',
    formatTargetNodeBlock(context),
    '',
    formatAnchorNodesBlock(context),
  ].join('\n');
}

function buildMockPrimerMarkdown(context: SessionContext): { title: string; markdownBody: string } {
  const { targetNode, anchorNodes } = context;
  const primaryAnchor = anchorNodes[0];
  const anchorLead = primaryAnchor
    ? `You already understand **${primaryAnchor.label}** (${Math.round(primaryAnchor.proficiency * 100)}%).`
    : 'Even without mastered prerequisite anchors yet, we can build this mental model from first principles.';

  if (targetNode.id === 'self_attention_transformers') {
    const plotJson = JSON.stringify({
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
    });

    const diagramJson = JSON.stringify({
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
    });

    return {
      title: 'How Scaled Dot-Product Self-Attention Routes Information',
      markdownBody: [
        '## Bridge From What You Know',
        `${anchorLead} Instead of multiplying vectors by static weights, self-attention uses dot products between **queries** $Q$ and **keys** $K$ to decide *dynamically* which **values** $V$ to blend for every token.`,
        '',
        '## Core Mechanism: Why Scaling by $\\sqrt{d_k}$ Matters',
        'Each token projects into a query $q_i$, key $k_j$, and value $v_j$. As dimension $d_k$ grows, the variance of $q \\cdot k$ grows linearly with $d_k$. Dividing by $\\sqrt{d_k}$ keeps logits in a well-behaved regime so $\\text{softmax}$ gradients do not vanish:',
        '',
        '$$\\text{Attention}(Q,K,V) = \\text{softmax}\\left(\\frac{QK^T}{\\sqrt{d_k}}\\right)V$$',
        '',
        '```epistemic-visual',
        plotJson,
        '```',
        '',
        '```epistemic-visual',
        diagramJson,
        '```',
        '',
        '## Worked Example',
        'Suppose token A has logit difference $\\Delta z = 2$ over token B. At temperature $\\tau = 1$ (properly scaled), weight on A is $\\sigma(2) \\approx 0.88$. If unscaled ($\\tau = 0.2$), $\\sigma(10) \\approx 0.99995$, leaving gradient $\\sigma(1-\\sigma) \\approx 4.5 \\times 10^{-5}$.',
        '',
        '## Common Pitfall',
        'Treating attention weights as fixed lookup tables or forgetting that **Values** $V$—not Keys $K$—carry the actual content mixed into the output.',
        '',
        '## Ready to Test Yourself?',
        '> Why does removing the $1/\\sqrt{d_k}$ scaling factor hurt training most severely when embedding dimension $d_k$ is large?',
      ].join('\n'),
    };
  }

  if (targetNode.id === 'quadratic_equations') {
    const plotJson = JSON.stringify({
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
        { label: 'y = a(x − h)² + k', expression: 'a * (x - h)^2 + k', style: 'line', color: 'indigo' },
        { label: 'x-axis (y = 0)', expression: '0', style: 'line', color: 'amber' },
      ],
      annotations: [],
    });

    return {
      title: 'Quadratic Equations & Parabola Geometry',
      markdownBody: [
        '## Bridge From What You Know',
        `${anchorLead} Linear equations have a constant slope and make straight lines; adding an $x^2$ term bends the slope steadily, forming a symmetric **parabola**.`,
        '',
        '## Core Mechanism: Vertex Form & Roots',
        'Writing a quadratic in vertex form makes every geometric transformation transparent:',
        '',
        '$$y = a(x - h)^2 + k$$',
        '',
        'Here $(h, k)$ is the turning point (vertex), and $a$ controls whether the parabola opens upward ($a > 0$) or downward ($a < 0$).',
        '',
        '```epistemic-visual',
        plotJson,
        '```',
        '',
        '## Worked Example',
        'For $y = 1(x - 1)^2 - 4$, set $y = 0$:\n\n$$(x - 1)^2 = 4 \\implies x - 1 = \\pm 2 \\implies x = 3 \\text{ or } x = -1$$',
        '',
        '## Common Pitfall',
        'Forgetting the negative square root (writing only $x - 1 = +2$) or flipping the sign of $h$ inside $(x - h)^2$.',
        '',
        '## Ready to Test Yourself?',
        '> If $a > 0$ and you increase $k$ from $-4$ to $+2$, what happens to the number of real roots and *why*?',
      ].join('\n'),
    };
  }

  if (
    targetNode.id === 'silk_road_trade' ||
    /(history|roman|silk|mesopotamia|egypt|greece|renaissance|industrial)/i.test(
      `${targetNode.id} ${targetNode.label}`,
    )
  ) {
    const mapJson = JSON.stringify({
      type: 'map',
      title: 'Silk Road Overland & Maritime Corridors',
      caption: 'Hover or click any city pin to inspect its role in the relay network (100% offline vector map).',
      region: 'eurasia',
      markers: [
        { label: "Chang'an", lon: 108.94, lat: 34.26, note: 'Eastern Han & Tang imperial capital; silk & paper origin.', emphasis: 'primary' },
        { label: 'Dunhuang', lon: 94.66, lat: 40.14, note: 'Gateway oasis splitting northern and southern Taklamakan rims.', emphasis: 'secondary' },
        { label: 'Kashgar', lon: 75.99, lat: 39.47, note: 'Pamir mountain junction linking China, India, and Central Asia.', emphasis: 'secondary' },
        { label: 'Samarkand', lon: 66.96, lat: 39.65, note: 'Sogdian merchant hub bridging East Asia, Persia, and the steppe.', emphasis: 'primary' },
        { label: 'Baghdad', lon: 44.37, lat: 33.31, note: 'Abbasid House of Wisdom; major scholarly and commercial nexus.', emphasis: 'primary' },
        { label: 'Constantinople', lon: 28.98, lat: 41.01, note: 'Byzantine gateway linking Eurasian caravans to Mediterranean ports.', emphasis: 'primary' },
        { label: 'Venice', lon: 12.32, lat: 45.44, note: 'Mediterranean maritime republic distributing eastern spices and silk.', emphasis: 'secondary' },
      ],
      routes: [
        {
          label: 'Overland Caravan Route',
          coordinates: [
            [108.94, 34.26],
            [94.66, 40.14],
            [75.99, 39.47],
            [66.96, 39.65],
            [44.37, 33.31],
            [28.98, 41.01],
            [12.32, 45.44],
          ],
          dashed: false,
          color: 'amber',
        },
        {
          label: 'Maritime Indian Ocean Branch',
          coordinates: [
            [113.26, 23.13],
            [103.82, 1.35],
            [76.27, 9.93],
            [45.03, 12.78],
            [31.24, 30.04],
            [12.32, 45.44],
          ],
          dashed: true,
          color: 'sky',
        },
      ],
    });

    const timelineJson = JSON.stringify({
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
    });

    return {
      title: `Historical Forces Behind ${targetNode.label}`,
      markdownBody: [
        '## Bridge From What You Know',
        `${anchorLead} History becomes much easier to reason about when you trace **incentives, geography, and institutional bottlenecks** rather than memorizing isolated dates.`,
        '',
        '## Core Mechanism: Relay Networks & Institutional Security',
        `${targetNode.summary} Goods, technologies, and ideas moved through specialized regional hubs rather than end-to-end individual journeys.`,
        '',
        '```epistemic-visual',
        mapJson,
        '```',
        '',
        '```epistemic-visual',
        timelineJson,
        '```',
        '',
        '## Worked Example',
        'Each oasis hub (such as Samarkand or Kashgar) lowered expedition risk by supplying fresh pack animals, local guides, and credit notes—trading a small markup per hop for dramatically higher survival rates.',
        '',
        '## Common Pitfall',
        'Imagining overland trade networks as a single paved highway rather than a shifting web of overland and maritime corridors.',
        '',
        '## Ready to Test Yourself?',
        '> Why did political stability in intermediate regions matter so much for long-distance trade volume between distant empires?',
      ].join('\n'),
    };
  }

  const isMathOrMl =
    /(probability|bayes|gradient|loss|entropy|regulariz|bias|variance|diffusion|calculus|algebra|linear|vector|cosine|embedding|matrix|neural|optimization|model)/i.test(
      `${targetNode.label} ${targetNode.summary}`,
    );

  const visualJson = isMathOrMl
    ? JSON.stringify({
        type: 'plot',
        title: `Parameter Sensitivity Curve for ${targetNode.label}`,
        caption: 'Explore how balancing capacity / penalty strength λ shifts the trade-off curve.',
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
            label: 'Penalty Term',
            expression: '0.22 * lam * (x - 1)^2',
            style: 'area',
            color: 'amber',
          },
        ],
        annotations: [],
      })
    : JSON.stringify({
        type: 'diagram',
        title: `Mental Model Architecture: ${targetNode.label}`,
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
            label: 'Governing Cause',
            sublabel: 'Key constraint',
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
      });

  return {
    title: `Core Mental Model: ${targetNode.label}`,
    markdownBody: [
      '## Bridge From What You Know',
      `${anchorLead} We can understand **${targetNode.label}** by seeing what problem it solves and what constraint governs its behavior.`,
      '',
      '## Core Mechanism',
      `${targetNode.summary}\n\nFocus on the causal link between inputs, governing constraints, and observed outcomes rather than memorizing surface labels.`,
      '',
      '```epistemic-visual',
      visualJson,
      '```',
      '',
      '## Worked Example',
      `Ask two concrete questions when applying **${targetNode.label}**:\n\n1. *What stays invariant* when scale or context changes?\n2. *Which assumption breaks first* under extreme conditions?`,
      '',
      '## Common Pitfall',
      `Confusing a surface description of ${targetNode.label} with the underlying causal reason it works—which fails on unfamiliar transfer problems.`,
      '',
      '## Ready to Test Yourself?',
      `> In your own words, *why* does ${targetNode.label} work the way it does, and what breaks if its core assumption is violated?`,
    ].join('\n'),
  };
}

function deriveTitleFromMarkdown(markdown: string, fallbackLabel: string): string {
  const h1Match = markdown.match(/^#\s+(.+)$/m);
  if (h1Match?.[1]) return h1Match[1].trim();
  return `Primer: ${fallbackLabel}`;
}

/**
 * Streams an anchored expository Primer (Markdown + KaTeX + inline `epistemic-visual` blocks)
 * in a single fast `streamText` call—eliminating blocking `json_schema` retries and letting
 * learners read immediately on token 1.
 */
export async function streamNodePrimer({
  context,
  providerId,
  modelId,
  apiKey,
  signal,
  onToken,
  mockChunkDelayMs,
}: StreamNodePrimerOptions): Promise<NodePrimer> {
  const validatedContext = SessionContextSchema.parse(context);
  const generatedAt = new Date().toISOString();

  if (providerId === 'mock') {
    const mock = buildMockPrimerMarkdown(validatedContext);
    const streamed = await streamMockText(mock.markdownBody, {
      onToken,
      signal,
      chunkDelayMs: mockChunkDelayMs ?? 4,
    });
    return NodePrimerSchema.parse({
      nodeId: validatedContext.targetNode.id,
      audienceLevel: validatedContext.pedagogicalConstraints.audienceLevel,
      title: mock.title,
      markdownBody: streamed,
      generatedByProvider: 'mock',
      generatedAt,
    });
  }

  const model = createLanguageModel({
    providerId,
    modelId,
    apiKey,
  });

  const system = buildStreamingPrimerSystemPrompt(validatedContext);
  const result = streamText({
    model,
    system,
    prompt: `Write the concise anchored expository primer for "${validatedContext.targetNode.label}" now.`,
    abortSignal: signal,
    temperature: 0.45,
    maxOutputTokens: 1600,
  });

  let fullText = '';
  for await (const delta of result.textStream) {
    fullText += delta;
    onToken?.(delta);
  }

  const cleanedBody = fullText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  if (!cleanedBody) {
    throw new Error('Model returned an empty primer response.');
  }

  return NodePrimerSchema.parse({
    nodeId: validatedContext.targetNode.id,
    audienceLevel: validatedContext.pedagogicalConstraints.audienceLevel,
    title: deriveTitleFromMarkdown(cleanedBody, validatedContext.targetNode.label),
    markdownBody: cleanedBody,
    generatedByProvider: providerId,
    generatedAt,
  });
}
