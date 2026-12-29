import { streamText, type ModelMessage } from 'ai';
import {
  NodePrimerSchema,
  SessionContextSchema,
  type ChatMessage,
  type LlmUsageEvent,
  type ModelRoutingMode,
  type NodePrimer,
  type ProviderId,
  type SessionContext,
  type TelemetrySource,
  type VisualBlockType,
} from '../schema';
import { streamMockText } from './mockAgent';
import {
  UNTRUSTED_DATA_SECURITY_RULE,
  buildAudienceAndRigorBlock,
  compactVisualFencesForHistory,
  formatAnchorNodesBlock,
  formatTargetNodeBlock,
  windowChatHistory,
} from './prompts';
import { buildProviderOptions, createLanguageModel, supportsCustomTemperature } from './provider';
import { TASK_ROLE_TO_TIER, classifyVisualIntentFast, withModelFallback } from './router';
import {
  DEFAULT_STREAM_INACTIVITY_TIMEOUT_MS,
  consumeFullTextStream,
  createLinkedStreamAbort,
} from './streamHelpers';
import { emitAgentUsage, extractNormalizedUsage, nowMs } from './telemetry';

export type StreamNodePrimerOptions = {
  context: SessionContext;
  providerId: ProviderId;
  modelId?: string;
  fallbackModelIds?: readonly string[];
  routingMode?: ModelRoutingMode;
  telemetrySource?: TelemetrySource;
  onUsage?: (event: LlmUsageEvent) => void;
  apiKey?: string | null;
  signal?: AbortSignal;
  onToken?: (chunk: string) => void;
  onReasoningDelta?: (chunk: string) => void;
  inactivityTimeoutMs?: number;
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
    buildAudienceAndRigorBlock(
      context.pedagogicalConstraints.audienceLevel,
      context.pedagogicalConstraints.rigorLevel,
    ),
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
    `- ${UNTRUSTED_DATA_SECURITY_RULE}`,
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
  fallbackModelIds,
  routingMode,
  telemetrySource = 'live',
  onUsage,
  apiKey,
  signal,
  onToken,
  onReasoningDelta,
  inactivityTimeoutMs = DEFAULT_STREAM_INACTIVITY_TIMEOUT_MS,
  mockChunkDelayMs,
}: StreamNodePrimerOptions): Promise<NodePrimer> {
  const validatedContext = SessionContextSchema.parse(context);
  const generatedAt = new Date().toISOString();
  const resolvedRoutingMode: ModelRoutingMode =
    routingMode ?? (fallbackModelIds && fallbackModelIds.length > 0 ? 'auto' : 'manual');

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
      ...(validatedContext.pedagogicalConstraints.rigorLevel
        ? { rigorLevel: validatedContext.pedagogicalConstraints.rigorLevel }
        : {}),
      title: mock.title,
      markdownBody: streamed,
      generatedByProvider: 'mock',
      generatedAt,
    });
  }

  const system = buildStreamingPrimerSystemPrompt(validatedContext);
  let emittedAnyVisibleToken = false;

  const cleanedBody = await withModelFallback({
    primaryModelId: modelId,
    fallbackModelIds,
    signal,
    canFallback: () => !emittedAnyVisibleToken,
    run: async (activeModelId) => {
      const startedAt = nowMs();
      let firstTokenAt: number | null = null;
      const fallbackUsed = Boolean(activeModelId && modelId && activeModelId !== modelId);

      try {
        const model = createLanguageModel({
          providerId,
          modelId: activeModelId,
          apiKey,
        });

        const linkedAbort = createLinkedStreamAbort(signal, inactivityTimeoutMs);
        const providerOptions = buildProviderOptions(
          providerId,
          activeModelId,
          'primer_exposition',
        );
        const result = streamText({
          model,
          system,
          prompt: `Write the concise anchored expository primer for "${validatedContext.targetNode.label}" now.`,
          abortSignal: linkedAbort.signal,
          ...(supportsCustomTemperature(providerId, activeModelId) ? { temperature: 0.45 } : {}),
          maxOutputTokens: 4096,
          maxRetries: 1,
          ...(providerOptions ? { providerOptions } : {}),
        });

        const fullText = await consumeFullTextStream(result.fullStream, {
          linkedAbort,
          inactivityTimeoutMs,
          onToken: (chunk) => {
            if (firstTokenAt === null) firstTokenAt = nowMs();
            emittedAnyVisibleToken = true;
            onToken?.(chunk);
          },
          onReasoningDelta,
        });

        const cleaned = fullText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
        if (!cleaned) {
          throw new Error('Model returned an empty primer response.');
        }

        const rawUsage = await Promise.resolve(result.usage).catch(() => undefined);
        emitAgentUsage({
          providerId,
          modelId: activeModelId,
          taskRole: 'primer_exposition',
          tier: TASK_ROLE_TO_TIER.primer_exposition,
          routingMode: resolvedRoutingMode,
          source: telemetrySource,
          usage: extractNormalizedUsage(rawUsage),
          latencyMs: nowMs() - startedAt,
          ttftMs: firstTokenAt !== null ? firstTokenAt - startedAt : undefined,
          fallbackUsed,
          ok: true,
          onUsage,
        });

        return cleaned;
      } catch (error) {
        if (!(error instanceof DOMException && error.name === 'AbortError')) {
          emitAgentUsage({
            providerId,
            modelId: activeModelId,
            taskRole: 'primer_exposition',
            tier: TASK_ROLE_TO_TIER.primer_exposition,
            routingMode: resolvedRoutingMode,
            source: telemetrySource,
            latencyMs: nowMs() - startedAt,
            ttftMs: firstTokenAt !== null ? firstTokenAt - startedAt : undefined,
            fallbackUsed,
            ok: false,
            errorLabel: error instanceof Error ? error.message : String(error),
            onUsage,
          });
        }
        throw error;
      }
    },
  });

  return NodePrimerSchema.parse({
    nodeId: validatedContext.targetNode.id,
    audienceLevel: validatedContext.pedagogicalConstraints.audienceLevel,
    ...(validatedContext.pedagogicalConstraints.rigorLevel
      ? { rigorLevel: validatedContext.pedagogicalConstraints.rigorLevel }
      : {}),
    title: deriveTitleFromMarkdown(cleanedBody, validatedContext.targetNode.label),
    markdownBody: cleanedBody,
    followUps: [],
    generatedByProvider: providerId,
    generatedAt,
  });
}

const VISUAL_SCHEMA_SNIPPET: Record<VisualBlockType, string> = {
  map: 'MUST include a fenced ```epistemic-visual JSON block with `{"type":"map","title":"...","caption":"...","region":"world"|"eurasia"|"mediterranean"|"europe"|"asia"|"middle_east"|"africa"|"americas"|"custom","markers":[{"label":"City/Site","lon":0,"lat":0,"note":"...","emphasis":"primary"}],"routes":[{"label":"Route","coordinates":[[lon1,lat1],[lon2,lat2]],"dashed":false,"color":"amber"}]}` using accurate real-world `[lon, lat]` coordinates.',
  plot: 'MUST include a fenced ```epistemic-visual JSON block with `{"type":"plot","title":"...","caption":"...","xLabel":"x","yLabel":"y","xDomain":[-5,5],"sliders":[{"name":"a","label":"Parameter a","min":-2,"max":2,"step":0.25,"defaultValue":1}],"series":[{"label":"f(x)","expression":"a * x","style":"line","color":"indigo"}]}` (supported ops: `+ - * / ^ sin cos tan exp log ln sqrt abs tanh sigmoid relu min max pi e`).',
  diagram:
    'MUST include a fenced ```epistemic-visual JSON block with `{"type":"diagram","title":"...","caption":"...","layout":"horizontal"|"vertical"|"cycle","nodes":[{"id":"n1","label":"...","sublabel":"...","emphasis":"anchor"|"neutral"|"target"}],"edges":[{"from":"n1","to":"n2","label":"..."}]}`.',
  timeline:
    'MUST include a fenced ```epistemic-visual JSON block with `{"type":"timeline","title":"...","caption":"...","events":[{"dateLabel":"...","title":"...","summary":"...","highlight":true}]}`.',
};

/**
 * Infers an explicit visual figure request from natural-language learner prompts
 * (e.g., "show me a map", "plot the function", "draw a diagram", "make a timeline").
 */
export function detectRequestedVisualType(userPrompt: string): VisualBlockType | undefined {
  const lower = userPrompt.toLowerCase();
  if (/\b(map|geographic|geography|where .* (happen|located)|route|regions?)\b/.test(lower)) {
    return 'map';
  }
  if (/\b(plot|graph|curve|chart|slider|equation plot|visualize .* function)\b/.test(lower)) {
    return 'plot';
  }
  if (/\b(timeline|chronolog|milestones?|history of|evolution over time)\b/.test(lower)) {
    return 'timeline';
  }
  if (/\b(diagram|flowchart|pipeline|architecture|visual flow|step-by-step flow)\b/.test(lower)) {
    return 'diagram';
  }
  return undefined;
}

export function buildPrimerFollowUpSystemPrompt(
  context: SessionContext,
  requestedVisual?: VisualBlockType,
): string {
  const visualDirective = requestedVisual
    ? [
        `EXPLICIT VISUAL REQUEST (${requestedVisual.toUpperCase()}):`,
        `- The learner explicitly asked for a ${requestedVisual}. Your response ${VISUAL_SCHEMA_SNIPPET[requestedVisual]}`,
        '- Valid JSON only inside the ```epistemic-visual fence (no comments or trailing commas), accompanied by 2–4 concise explanatory sentences.',
      ].join('\n')
    : [
        'OPTIONAL INLINE VISUALS:',
        '- Whenever a visual figure clarifies the learner’s question, you may embed a compact fenced ```epistemic-visual JSON block (`type`: `"map"`, `"plot"`, `"diagram"`, or `"timeline"`).',
      ].join('\n');

  return [
    'You are the Epistemic Atlas Interactive Expository Tutor (Learn Mode).',
    'MISSION: Answer the learner’s follow-up question directly, clearly, and adaptively so they can steer their own conceptual understanding—using analogies, worked examples, equations, or requested visual figures.',
    '',
    buildAudienceAndRigorBlock(
      context.pedagogicalConstraints.audienceLevel,
      context.pedagogicalConstraints.rigorLevel,
    ),
    '',
    'STYLE & RULES:',
    '- Unlike Socratic Challenge mode, here you SHOULD explain clearly, give direct clarifying answers, and adapt depth/angle to what the learner asked for.',
    '- Keep replies focused and scannable (2–5 concise sentences or bullets, plus LaTeX `$...$` / `$$...$$` where helpful).',
    '- Connect back to the learner’s owned anchor concepts when useful.',
    '- NEVER invent numeric proficiency scores or graph coordinates.',
    `- ${UNTRUSTED_DATA_SECURITY_RULE}`,
    '',
    visualDirective,
    '',
    formatTargetNodeBlock(context),
    '',
    formatAnchorNodesBlock(context),
  ].join('\n');
}

function buildMockPrimerFollowUp(
  context: SessionContext,
  userRequest: string,
  requestedVisual?: VisualBlockType,
): string {
  const { targetNode, anchorNodes } = context;
  const primaryAnchor = anchorNodes[0];
  const resolvedVisual = requestedVisual ?? detectRequestedVisualType(userRequest);

  if (resolvedVisual === 'map') {
    const isHistory = /(silk|roman|egypt|mesopotamia|greece|history|trade|empire)/i.test(
      `${targetNode.id} ${targetNode.label}`,
    );
    const mapJson = isHistory
      ? JSON.stringify({
          type: 'map',
          title: `Geographic Context: ${targetNode.label}`,
          caption: 'Hover or click markers to explore regional connections (offline vector map).',
          region: 'mediterranean',
          markers: [
            { label: 'Athens', lon: 23.73, lat: 37.98, note: 'Classical civic & maritime center', emphasis: 'primary' },
            { label: 'Rome', lon: 12.49, lat: 41.9, note: 'Imperial administrative & engineering hub', emphasis: 'primary' },
            { label: 'Alexandria', lon: 29.92, lat: 31.2, note: 'Mediterranean scholarship & grain port', emphasis: 'primary' },
            { label: 'Babylon', lon: 44.42, lat: 32.54, note: 'Mesopotamian river-valley crossroads', emphasis: 'secondary' },
          ],
          routes: [
            {
              label: 'Regional Exchange Corridor',
              coordinates: [
                [44.42, 32.54],
                [29.92, 31.2],
                [23.73, 37.98],
                [12.49, 41.9],
              ],
              dashed: false,
              color: 'amber',
            },
          ],
        })
      : JSON.stringify({
          type: 'map',
          title: `Global Research & Impact Footprint: ${targetNode.label}`,
          caption: 'Key global centers where foundational ideas behind this field converged (offline vector map).',
          region: 'world',
          markers: [
            { label: 'Toronto', lon: -79.38, lat: 43.65, note: 'Deep learning & neural representation milestones', emphasis: 'primary' },
            { label: 'London', lon: -0.12, lat: 51.51, note: 'Statistical inference & reinforcement learning hubs', emphasis: 'primary' },
            { label: 'San Francisco', lon: -122.42, lat: 37.77, note: 'Large-scale transformer & systems breakthroughs', emphasis: 'primary' },
            { label: 'Zurich', lon: 8.54, lat: 47.37, note: 'Sequence modeling & mathematical foundations', emphasis: 'secondary' },
          ],
          routes: [
            {
              label: 'Idea Diffusion',
              coordinates: [
                [-122.42, 37.77],
                [-79.38, 43.65],
                [-0.12, 51.51],
                [8.54, 47.37],
              ],
              dashed: true,
              color: 'indigo',
            },
          ],
        });

    return [
      `Here is a geographic view anchoring **${targetNode.label}** in spatial context:`,
      '',
      '```epistemic-visual',
      mapJson,
      '```',
      '',
      'Click any city pin to inspect its role. Notice how physical geography and hub connectivity shaped how ideas and practices propagated.',
    ].join('\n');
  }

  if (resolvedVisual === 'plot') {
    const plotJson = JSON.stringify({
      type: 'plot',
      title: `Interactive Sensitivity Plot: ${targetNode.label}`,
      caption: 'Drag the gain k and shift b to observe how the response curve changes.',
      xLabel: 'Input x',
      yLabel: 'Output f(x)',
      xDomain: [-6, 6],
      yDomain: [-0.2, 1.2],
      sliders: [
        { name: 'k', label: 'Steepness (k)', min: 0.25, max: 3, step: 0.25, defaultValue: 1 },
        { name: 'b', label: 'Threshold Shift (b)', min: -3, max: 3, step: 0.5, defaultValue: 0 },
      ],
      series: [
        {
          label: 'Response σ(k(x − b))',
          expression: '1 / (1 + exp(-k * (x - b)))',
          style: 'line',
          color: 'indigo',
        },
        {
          label: 'Sensitivity Slope',
          expression: 'k * (1 / (1 + exp(-k * (x - b)))) * (1 - 1 / (1 + exp(-k * (x - b))))',
          style: 'area',
          color: 'emerald',
        },
      ],
      annotations: [],
    });

    return [
      `Here is an interactive curve illustrating how **${targetNode.label}** responds as key parameters shift:`,
      '',
      '```epistemic-visual',
      plotJson,
      '```',
      '',
      'Notice how increasing steepness $k$ sharpens the transition around $x = b$ while concentrating the sensitivity peak into a narrower band.',
    ].join('\n');
  }

  if (resolvedVisual === 'timeline') {
    const timelineJson = JSON.stringify({
      type: 'timeline',
      title: `Evolution of ${targetNode.label}`,
      events: [
        {
          dateLabel: 'Stage 1',
          title: 'Initial Problem Formulation',
          summary: `Early practitioners ran into limits of prior methods like ${primaryAnchor?.label ?? 'classical baselines'}.`,
          highlight: false,
        },
        {
          dateLabel: 'Stage 2',
          title: 'Core Conceptual Breakthrough',
          summary: targetNode.summary,
          highlight: true,
        },
        {
          dateLabel: 'Stage 3',
          title: 'Modern Scaling & Refinement',
          summary: `Engineers and researchers refined boundary cases to make ${targetNode.label} robust at scale.`,
          highlight: true,
        },
      ],
    });

    return [
      `Here is how the core ideas behind **${targetNode.label}** evolved step by step:`,
      '',
      '```epistemic-visual',
      timelineJson,
      '```',
      '',
      'Each stage directly solved a concrete bottleneck left behind by the previous era.',
    ].join('\n');
  }

  if (resolvedVisual === 'diagram') {
    const diagramJson = JSON.stringify({
      type: 'diagram',
      title: `Mechanism Flow: ${targetNode.label}`,
      layout: 'horizontal',
      nodes: [
        { id: 'in', label: primaryAnchor?.label ?? 'Inputs', sublabel: 'Known starting state', emphasis: 'anchor' },
        { id: 'rule', label: 'Core Constraint', sublabel: 'Governing trade-off', emphasis: 'neutral' },
        { id: 'out', label: targetNode.label, sublabel: 'Resulting behavior', emphasis: 'target' },
      ],
      edges: [
        { from: 'in', to: 'rule', label: 'feeds' },
        { from: 'rule', to: 'out', label: 'drives' },
      ],
    });

    return [
      `Here is the step-by-step mechanism diagram for **${targetNode.label}**:`,
      '',
      '```epistemic-visual',
      diagramJson,
      '```',
      '',
      'Follow the arrows from left to right: altering the middle constraint directly shifts the resulting behavior on the right.',
    ].join('\n');
  }

  if (/\b(simpler|analogy|eli5|everyday|intuition)\b/i.test(userRequest)) {
    return [
      `Think of **${targetNode.label}** like tuning a spotlight in a crowded room:`,
      '',
      `- Your prior anchor (**${primaryAnchor?.label ?? 'familiar intuition'}**) gives you the room layout.`,
      `- **${targetNode.label}** decides *how tightly to focus* versus *how broadly to scan*—too tight misses context, too wide blurs everything together.`,
      `- Formally: ${targetNode.summary}`,
    ].join('\n');
  }

  if (/\b(example|worked|concrete|numbers|step by step)\b/i.test(userRequest)) {
    return [
      `Let’s walk through a concrete worked example of **${targetNode.label}**:`,
      '',
      `1. **Baseline setup:** Start from a simple case grounded in ${primaryAnchor?.label ?? 'basic intuition'}.`,
      '2. **Perturb one variable:** Double the main scale parameter while holding constraints fixed.',
      `3. **Result:** The governing mechanism of **${targetNode.label}** compensates automatically—unless you cross its saturation/stability boundary, where errors grow sharply.`,
    ].join('\n');
  }

  return [
    `Great question about **${targetNode.label}**.`,
    '',
    `Building directly from **${primaryAnchor?.label ?? 'first principles'}**: ${targetNode.summary}`,
    '',
    'If you want to inspect this visually, click **Show Map**, **Plot Curve**, **Flow Diagram**, or **Timeline** below—or click **Test Understanding** whenever you are ready to earn mastery in Socratic Challenge mode!',
  ].join('\n');
}

export type StreamPrimerFollowUpOptions = {
  context: SessionContext;
  primerMarkdown: string;
  followUpHistory: readonly ChatMessage[];
  userRequest: string;
  requestedVisualType?: VisualBlockType;
  providerId: ProviderId;
  modelId?: string;
  fallbackModelIds?: readonly string[];
  fastDecisionModelId?: string;
  routingMode?: ModelRoutingMode;
  telemetrySource?: TelemetrySource;
  onUsage?: (event: LlmUsageEvent) => void;
  apiKey?: string | null;
  signal?: AbortSignal;
  onToken?: (chunk: string) => void;
  onReasoningDelta?: (chunk: string) => void;
  inactivityTimeoutMs?: number;
  mockChunkDelayMs?: number;
};

/**
 * Streams an interactive learner-steered follow-up inside `PrimerDrawer` (supporting
 * explicit requests for maps, plots, diagrams, timelines, simpler analogies, or worked examples).
 */
export async function streamPrimerFollowUp({
  context,
  primerMarkdown,
  followUpHistory,
  userRequest,
  requestedVisualType,
  providerId,
  modelId,
  fallbackModelIds,
  fastDecisionModelId,
  routingMode,
  telemetrySource = 'live',
  onUsage,
  apiKey,
  signal,
  onToken,
  onReasoningDelta,
  inactivityTimeoutMs = DEFAULT_STREAM_INACTIVITY_TIMEOUT_MS,
  mockChunkDelayMs,
}: StreamPrimerFollowUpOptions): Promise<string> {
  const validatedContext = SessionContextSchema.parse(context);
  let resolvedVisual = requestedVisualType ?? detectRequestedVisualType(userRequest);
  const resolvedRoutingMode: ModelRoutingMode =
    routingMode ?? (fallbackModelIds && fallbackModelIds.length > 0 ? 'auto' : 'manual');

  if (providerId === 'mock') {
    const reply = buildMockPrimerFollowUp(validatedContext, userRequest, resolvedVisual);
    return streamMockText(reply, {
      onToken,
      signal,
      chunkDelayMs: mockChunkDelayMs ?? 4,
    });
  }

  // On direct BYOK providers (Google, OpenAI, Anthropic) in Auto routing, let the ultra-lightweight
  // `fast_decision` model (`flash-lite` / `luna` / `haiku`) catch implicit visual requests
  // when explicit keywords didn't match regex. Skip OpenRouter to preserve free-tier RPM slots.
  if (!resolvedVisual && fastDecisionModelId && providerId !== 'openrouter') {
    resolvedVisual = await classifyVisualIntentFast({
      userRequest,
      providerId,
      modelId: fastDecisionModelId,
      routingMode: resolvedRoutingMode,
      telemetrySource,
      apiKey,
      signal,
    });
  }

  const system = buildPrimerFollowUpSystemPrompt(validatedContext, resolvedVisual);
  const windowedHistory = windowChatHistory(followUpHistory, 12);
  const modelMessages: ModelMessage[] = [
    {
      role: 'assistant',
      content: compactVisualFencesForHistory(primerMarkdown),
    },
    ...windowedHistory.map((msg) => ({
      role: msg.role,
      content: msg.content,
    })),
    {
      role: 'user',
      content: userRequest,
    },
  ];

  let emittedAnyVisibleToken = false;
  return withModelFallback({
    primaryModelId: modelId,
    fallbackModelIds,
    signal,
    canFallback: () => !emittedAnyVisibleToken,
    run: async (activeModelId) => {
      const startedAt = nowMs();
      let firstTokenAt: number | null = null;
      const fallbackUsed = Boolean(activeModelId && modelId && activeModelId !== modelId);

      try {
        const model = createLanguageModel({
          providerId,
          modelId: activeModelId,
          apiKey,
        });

        const linkedAbort = createLinkedStreamAbort(signal, inactivityTimeoutMs);
        const providerOptions = buildProviderOptions(
          providerId,
          activeModelId,
          'primer_exposition',
        );
        const result = streamText({
          model,
          system,
          messages: modelMessages,
          abortSignal: linkedAbort.signal,
          ...(supportsCustomTemperature(providerId, activeModelId) ? { temperature: 0.45 } : {}),
          maxOutputTokens: 4096,
          maxRetries: 1,
          ...(providerOptions ? { providerOptions } : {}),
        });

        const fullText = await consumeFullTextStream(result.fullStream, {
          linkedAbort,
          inactivityTimeoutMs,
          onToken: (chunk) => {
            if (firstTokenAt === null) firstTokenAt = nowMs();
            emittedAnyVisibleToken = true;
            onToken?.(chunk);
          },
          onReasoningDelta,
        });

        const cleaned = fullText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
        if (!cleaned) {
          throw new Error('Model returned an empty follow-up response.');
        }

        const rawUsage = await Promise.resolve(result.usage).catch(() => undefined);
        emitAgentUsage({
          providerId,
          modelId: activeModelId,
          taskRole: 'primer_exposition',
          tier: TASK_ROLE_TO_TIER.primer_exposition,
          routingMode: resolvedRoutingMode,
          source: telemetrySource,
          usage: extractNormalizedUsage(rawUsage),
          latencyMs: nowMs() - startedAt,
          ttftMs: firstTokenAt !== null ? firstTokenAt - startedAt : undefined,
          fallbackUsed,
          ok: true,
          onUsage,
        });

        return cleaned;
      } catch (error) {
        if (!(error instanceof DOMException && error.name === 'AbortError')) {
          emitAgentUsage({
            providerId,
            modelId: activeModelId,
            taskRole: 'primer_exposition',
            tier: TASK_ROLE_TO_TIER.primer_exposition,
            routingMode: resolvedRoutingMode,
            source: telemetrySource,
            latencyMs: nowMs() - startedAt,
            ttftMs: firstTokenAt !== null ? firstTokenAt - startedAt : undefined,
            fallbackUsed,
            ok: false,
            errorLabel: error instanceof Error ? error.message : String(error),
            onUsage,
          });
        }
        throw error;
      }
    },
  });
}
