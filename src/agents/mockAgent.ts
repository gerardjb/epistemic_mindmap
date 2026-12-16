import {
  CartographerDiffSchema,
  type CandidateNode,
  type CartographerDiff,
  type ChatMessage,
  type ReasoningQuality,
  type SessionContext,
} from '../schema';

const CAUSAL_SIGNAL_PATTERN =
  /\b(because|therefore|since|causes?|leads? to|results? in|so that|works? by|depends? on|due to|mechanism|prevent|prevents|enables?|trade-?off|balance|increases?|decreases?|when .+ then|if .+ then|in order to|consequently|forces?|weighs?|scales?)\b/i;

const MULTIPLE_CHOICE_ONLY_PATTERN =
  /^\s*(?:option\s+|choice\s+|answer\s+)?([a-d]|[1-4])[\s.!?)]*$/i;

const CONFUSION_SIGNAL_PATTERN =
  /\b(don'?t know|no idea|not sure|guess|confused|idk|stuck|skip|pass)\b/i;

const VISUAL_PROBE_REQUEST_PATTERN =
  /\b(transfer edge case|show .* (plot|graph|map|diagram|curve)|visualize|visual probe)\b/i;

function buildMockChallengeVisualFence(context: SessionContext): string {
  const { id, label } = context.targetNode;
  if (/(silk|roman|history|egypt|mesopotamia|greece|empire|trade)/i.test(`${id} ${label}`)) {
    const mapBlock = JSON.stringify({
      type: 'map',
      title: `Geographic Transfer Probe: ${label}`,
      region: 'mediterranean',
      markers: [
        { label: 'Rome', lon: 12.49, lat: 41.9, note: 'Imperial urban demand center', emphasis: 'primary' },
        { label: 'Alexandria', lon: 29.92, lat: 31.2, note: 'Key grain & maritime hub', emphasis: 'primary' },
        { label: 'Constantinople', lon: 28.98, lat: 41.01, note: 'Bosphorus strait choke point', emphasis: 'secondary' },
      ],
      routes: [
        {
          label: 'Maritime Supply Line',
          coordinates: [
            [29.92, 31.2],
            [28.98, 41.01],
            [12.49, 41.9],
          ],
          dashed: true,
          color: 'sky',
        },
      ],
    });
    return `\n\n\`\`\`epistemic-visual\n${mapBlock}\n\`\`\`\n\n`;
  }

  const plotBlock = JSON.stringify({
    type: 'plot',
    title: `Edge-Case Perturbation Curve: ${label}`,
    xLabel: 'Input Scale x',
    yLabel: 'Response f(x)',
    xDomain: [-5, 5],
    yDomain: [0, 1.05],
    sliders: [
      { name: 'k', label: 'Sensitivity k', min: 0.25, max: 3, step: 0.25, defaultValue: 1.5 },
    ],
    series: [
      { label: 'Response σ(k·x)', expression: '1 / (1 + exp(-k * x))', style: 'line', color: 'indigo' },
    ],
    annotations: [],
  });
  return `\n\n\`\`\`epistemic-visual\n${plotBlock}\n\`\`\`\n\n`;
}

function isYouthAudience(context: SessionContext): boolean {
  const level = context.pedagogicalConstraints.audienceLevel;
  return level === 'child_elementary' || level === 'youth_middle_high';
}

function formatAnchorList(context: SessionContext): string {
  if (context.anchorNodes.length === 0) return '';
  return context.anchorNodes
    .slice(0, 2)
    .map((anchor) => `${anchor.label} (${Math.round(anchor.proficiency * 100)}%)`)
    .join(' and ');
}

function buildOpeningMockTurn(context: SessionContext): string {
  const { targetNode, sessionMode, pedagogicalConstraints } = context;
  const youth = isYouthAudience(context);
  const anchors = formatAnchorList(context);
  const strictSuffix = pedagogicalConstraints.socraticStrict
    ? ''
    : ' (Feel free to ask for a small hint if you want a nudge.)';

  if (sessionMode === 'REVIEW') {
    const retentionPct =
      targetNode.retentionProbability !== undefined
        ? `${Math.round(targetNode.retentionProbability * 100)}%`
        : null;
    const misconceptionCue =
      targetNode.existingMisconceptions.length > 0
        ? ` Pay special attention to avoiding this trap: "${targetNode.existingMisconceptions[0]}".`
        : '';

    if (youth) {
      return `Welcome back to **${targetNode.label}**!${retentionPct ? ` Your memory strength has dipped to ${retentionPct}, so let's test it fresh.` : ''}${misconceptionCue} Without looking anything up, how would you explain *why* ${targetNode.label} works the way it does—and what would go wrong if one key piece were missing?${strictSuffix}`;
    }

    return `Active recall check on **${targetNode.label}**${retentionPct ? ` (estimated retention: ${retentionPct})` : ''}.${misconceptionCue} Rather than reciting a textbook definition, walk me through the core causal mechanism: *why* does ${targetNode.label} behave the way it does, and what breaks when its main assumption is violated?${strictSuffix}`;
  }

  if (sessionMode === 'SCAFFOLD') {
    const primaryAnchor = context.anchorNodes[0];
    if (youth) {
      return `You already rock at **${anchors || 'your earlier ideas'}**! Think of **${targetNode.label}** as the next stepping stone right next door. Using what you know from **${primaryAnchor?.label ?? 'what you already mastered'}**, how do you think ${targetNode.label} builds on it—and what is one new twist it adds?${strictSuffix}`;
    }

    return `You have strong footing in **${anchors || 'adjacent foundations'}**, which puts **${targetNode.label}** within reach (semantic distance ${targetNode.semanticDistanceFromFrontier.toFixed(2)}). Before we formalize anything, how would you map the mechanics of **${primaryAnchor?.label ?? 'your strongest anchor'}** onto ${targetNode.label}—and where does that analogy stop working?${strictSuffix}`;
  }

  // FRONTIER mode
  const maxTurns = pedagogicalConstraints.maxTurnsBeforeDiagnostic;
  if (youth) {
    return `We're stepping into brand-new territory: **${targetNode.label}** (Diagnostic Turn 1 of ${maxTurns}). No worries if you haven't seen this before! What's your first hunch about what problem ${targetNode.label} might be trying to solve, and why might someone care about it?${strictSuffix}`;
  }

  return `Entering frontier territory: **${targetNode.label}** (Diagnostic Calibration — Turn 1 of ${maxTurns}). To locate your baseline mental model before illuminating this node, what intuition or adjacent mechanism do you expect underlies ${targetNode.label}, and what failure mode would motivate it?${strictSuffix}`;
}

function buildFollowUpMockTurn(
  context: SessionContext,
  userMessages: readonly ChatMessage[],
): string {
  const { targetNode, sessionMode, pedagogicalConstraints } = context;
  const latestUserText = userMessages[userMessages.length - 1]?.content.trim() ?? '';
  const turnIndex = userMessages.length;
  const maxTurns = pedagogicalConstraints.maxTurnsBeforeDiagnostic;
  const youth = isYouthAudience(context);
  const hasCausalReasoning = CAUSAL_SIGNAL_PATTERN.test(latestUserText);
  const isChoiceOnly = MULTIPLE_CHOICE_ONLY_PATTERN.test(latestUserText);
  const isConfused = CONFUSION_SIGNAL_PATTERN.test(latestUserText);

  if (isChoiceOnly) {
    return youth
      ? `Picking an option is a start, but I can't count a letter by itself! Tell me *why* you chose that—what causes it to happen in **${targetNode.label}**?`
      : `Selecting a bare option isn't enough to unlock mastery on **${targetNode.label}**. Explain the causal chain: *why* does that choice hold, and what mechanism rules out the alternatives?`;
  }

  if (isConfused) {
    const anchor = context.anchorNodes[0];
    if (!pedagogicalConstraints.socraticStrict) {
      return `Good catch flagging where you're unsure. Here's a compact hint: **${targetNode.label}** centers on ${targetNode.summary.charAt(0).toLowerCase()}${targetNode.summary.slice(1)} Now try putting that into your own words—*why* would changing the inputs change the outcome?`;
    }
    return anchor
      ? `Let's shrink the step instead of giving away the answer. Think back to **${anchor.label}**—if you tried to apply that idea directly to **${targetNode.label}**, what specific piece would feel incomplete or break first?`
      : `Let's zoom in on a smaller piece instead of jumping to an answer. Imagine observing a simple everyday example of **${targetNode.label}**—what changes first, and what do you predict follows from that change?`;
  }

  if (VISUAL_PROBE_REQUEST_PATTERN.test(latestUserText)) {
    const visualFence = buildMockChallengeVisualFence(context);
    return `Here is a visual transfer probe for **${targetNode.label}**:${visualFence}Inspect what happens at the extremes of this figure—*why* does the system shift behavior there, and what underlying mechanism explains it?`;
  }

  if (sessionMode === 'FRONTIER' && turnIndex < maxTurns) {
    const nextTurn = turnIndex + 1;
    if (hasCausalReasoning) {
      return youth
        ? `Nice causal thinking (Turn ${nextTurn} of ${maxTurns})! Let's stress-test your idea on **${targetNode.label}**: suppose one of the main conditions flipped to the opposite extreme—how would the result change and *why*?`
        : `Solid causal framing (Diagnostic Turn ${nextTurn} of ${maxTurns}). Let's probe an edge case in **${targetNode.label}**: if we push a key constraint or scale parameter to an extreme, what trade-off emerges and *why* does that constraint govern the behavior?`;
    }
    return youth
      ? `Interesting observation (Turn ${nextTurn} of ${maxTurns})! Can you dig one layer deeper into the *why*? What specific cause connects your idea to how **${targetNode.label}** works?`
      : `You've identified a relevant surface feature (Diagnostic Turn ${nextTurn} of ${maxTurns}), but let's tighten the causal link. *How* does that mechanism actually produce the behavior of **${targetNode.label}**, rather than merely correlating with it?`;
  }

  if (!hasCausalReasoning || latestUserText.split(/\s+/).length < 10) {
    return youth
      ? `You're on the track! Before we wrap up **${targetNode.label}**, push one step further: use a *"because..."* explanation to show *how* the pieces affect each other.`
      : `Good starting intuition on **${targetNode.label}**, though we still need explicit causal reasoning. Walk through *why* that mechanism holds—for instance, what happens if a key parameter or assumption is perturbed?`;
  }

  if (turnIndex === 1) {
    return youth
      ? `Awesome causal explanation! One transfer check for **${targetNode.label}**: how would you use that exact same reasoning to predict what happens in a brand-new situation—or you can click **Complete & Evaluate Session** when you're ready to update your map.`
      : `Clear causal reasoning on **${targetNode.label}**. For a quick transfer check, how does that mechanism interact with a neighboring bottleneck or edge case? (You can also click **Complete & Evaluate Session** whenever you're ready for the Cartographer to grade the transcript.)`;
  }

  return youth
    ? `You connected the cause and effect clearly across ${turnIndex} turns on **${targetNode.label}**! Whenever you're ready, click **Complete & Evaluate Session** to let the Cartographer update your Knowledge Cloud.`
    : `Strong multi-turn causal synthesis on **${targetNode.label}**. Click **Complete & Evaluate Session** to run the Cartographer evaluation and update your node proficiency and frontier neighbors.`;
}

export function generateMockTutorResponse(
  context: SessionContext,
  messages: readonly ChatMessage[],
): string {
  const userMessages = messages.filter((m) => m.role === 'user');
  if (userMessages.length === 0) {
    return buildOpeningMockTurn(context);
  }
  return buildFollowUpMockTurn(context, userMessages);
}

export async function streamMockText(
  text: string,
  options?: {
    onToken?: (chunk: string) => void;
    signal?: AbortSignal;
    chunkDelayMs?: number;
  },
): Promise<string> {
  const delayMs = options?.chunkDelayMs ?? 12;
  const words = text.split(/(\s+)/);
  let assembled = '';

  for (let i = 0; i < words.length; i += 3) {
    if (options?.signal?.aborted) {
      throw new DOMException('Mock stream aborted', 'AbortError');
    }
    const chunk = words.slice(i, i + 3).join('');
    assembled += chunk;
    options?.onToken?.(chunk);
    if (delayMs > 0) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => resolve(), delayMs);
        options?.signal?.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            reject(new DOMException('Mock stream aborted', 'AbortError'));
          },
          { once: true },
        );
      });
    }
  }

  return assembled;
}

function slugifyId(label: string): string {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

function buildMockAdjacentProposals(
  context: SessionContext,
  existingNodeIds: readonly string[],
): CandidateNode[] {
  const existing = new Set(existingNodeIds);
  const { id, label } = context.targetNode;

  const curatedPool: Record<string, CandidateNode[]> = {
    self_attention_transformers: [
      {
        id: 'kv_cache_inference',
        label: 'KV Cache & Autoregressive Decoding',
        summary:
          'Caching past key/value projections during autoregressive generation to avoid redundant quadratic attention recomputation.',
        domain: 'ML & AI',
        relationToTarget: 'extends',
        rationale: 'Direct systems consequence of causal self-attention at inference time.',
      },
      {
        id: 'rotary_positional_embeddings',
        label: 'Rotary Positional Embeddings (RoPE)',
        summary:
          'Encoding relative token positions by rotating query and key subspaces in complex planes.',
        domain: 'ML & AI',
        relationToTarget: 'extends',
        rationale: 'Resolves permutation invariance of dot-product attention with relative offsets.',
      },
    ],
    bayesian_inference: [
      {
        id: 'markov_chain_monte_carlo',
        label: 'Markov Chain Monte Carlo (MCMC)',
        summary:
          'Approximating intractable posterior distributions by constructing ergodic Markov chains whose stationary distribution is the posterior.',
        domain: 'ML & AI',
        relationToTarget: 'extends',
        rationale: 'Computational bridge when conjugate analytical posteriors do not exist.',
      },
    ],
    regularization_bias_variance: [
      {
        id: 'double_descent_generalization',
        label: 'Double Descent & Implicit Regularization',
        summary:
          'How overparameterized models can reduce test error beyond the interpolation threshold through optimization-induced minimum-norm bias.',
        domain: 'ML & AI',
        relationToTarget: 'extends',
        rationale: 'Extends classical bias-variance theory to modern deep networks.',
      },
    ],
    quadratic_equations: [
      {
        id: 'parabola_vertex_form',
        label: 'Parabolas & Vertex Form',
        summary:
          'Completing the square to read a parabola’s turning point, axis of symmetry, and vertical stretch directly from its equation.',
        domain: 'Algebra',
        relationToTarget: 'extends',
        rationale: 'Connects algebraic factoring and roots directly to geometric shape.',
      },
    ],
    silk_road_trade: [
      {
        id: 'indian_ocean_monsoon_trade',
        label: 'Indian Ocean Monsoon Trade',
        summary:
          'Maritime trade networks timed to seasonal monsoon winds linking East Africa, Arabia, India, and Southeast Asia.',
        domain: 'World History',
        relationToTarget: 'analogous',
        rationale: 'Maritime counterpart showing how geography and predictable winds shaped cultural exchange.',
      },
    ],
  };

  const candidates = curatedPool[id] ?? [
    {
      id: `${slugifyId(id)}_failure_modes`,
      label: `${label}: Edge Cases & Failure Modes`,
      summary: `Analyzing boundary conditions where standard assumptions of ${label} break down and require refined models.`,
      relationToTarget: 'extends',
      rationale: `Natural next transfer step after articulating core mechanics of ${label}.`,
    },
    {
      id: `${slugifyId(id)}_applied_synthesis`,
      label: `${label} in Practice`,
      summary: `Applying the causal principles of ${label} to unfamiliar real-world design and analysis scenarios.`,
      relationToTarget: 'related',
      rationale: `Reinforces transfer of ${label} beyond familiar examples.`,
    },
  ];

  return candidates.filter((candidate) => !existing.has(candidate.id)).slice(0, 2);
}

/**
 * Deterministic Mock Cartographer evaluator.
 * Never invents numeric proficiency scores or coordinates; emits strictly schema-validated
 * discrete rubric signals consumed by `src/engine/mastery.ts`.
 */
export function evaluateMockTranscript(
  context: SessionContext,
  messages: readonly ChatMessage[],
  existingNodeIds: readonly string[] = [],
): CartographerDiff {
  const userMessages = messages.filter((m) => m.role === 'user');
  const combinedUserText = userMessages.map((m) => m.content.trim()).join(' ');
  const wordCount = combinedUserText
    .split(/\s+/)
    .filter((token) => token.length > 0).length;

  const allMultipleChoiceOnly =
    userMessages.length > 0 &&
    userMessages.every((m) => MULTIPLE_CHOICE_ONLY_PATTERN.test(m.content.trim()));

  const expressedConfusionOnly =
    userMessages.length > 0 &&
    CONFUSION_SIGNAL_PATTERN.test(combinedUserText) &&
    !CAUSAL_SIGNAL_PATTERN.test(combinedUserText);

  const hasCausalCues = CAUSAL_SIGNAL_PATTERN.test(combinedUserText);

  let reasoningQuality: ReasoningQuality;
  let demonstratedCausalReasoning = false;
  let usedMultipleChoiceOnly = false;
  let evidenceSummary: string;
  const misconceptionsDetected: string[] = [];
  const resolvedMisconceptions: string[] = [];

  if (allMultipleChoiceOnly) {
    reasoningQuality = 2;
    demonstratedCausalReasoning = false;
    usedMultipleChoiceOnly = true;
    evidenceSummary = `Learner submitted selection-only responses for ${context.targetNode.label} without free-text causal reasoning (mastery gate remains active).`;
  } else if (userMessages.length === 0 || expressedConfusionOnly || wordCount < 4) {
    reasoningQuality = 1;
    demonstratedCausalReasoning = false;
    usedMultipleChoiceOnly = false;
    evidenceSummary = `Learner has not yet articulated the underlying mechanism of ${context.targetNode.label}; further guided scaffolding is needed.`;
    misconceptionsDetected.push(`Needs foundational causal model for ${context.targetNode.label}`);
  } else if (hasCausalCues && wordCount >= 22) {
    reasoningQuality = 4;
    demonstratedCausalReasoning = true;
    evidenceSummary = `Learner articulated clear multi-step causal reasoning explaining why ${context.targetNode.label} works and how perturbations affect outcomes across ${userMessages.length} turn(s).`;
    resolvedMisconceptions.push(...context.targetNode.existingMisconceptions);
  } else if (hasCausalCues && wordCount >= 10) {
    reasoningQuality = 3;
    demonstratedCausalReasoning = true;
    evidenceSummary = `Learner provided a sound free-text causal explanation of ${context.targetNode.label} connecting core mechanisms to observed behavior.`;
    resolvedMisconceptions.push(...context.targetNode.existingMisconceptions);
  } else {
    reasoningQuality = 2;
    demonstratedCausalReasoning = false;
    evidenceSummary = `Learner showed partial surface familiarity with ${context.targetNode.label}, but did not yet articulate an explicit causal "why/how" explanation.`;
  }

  return CartographerDiffSchema.parse({
    targetNodeId: context.targetNode.id,
    reasoningQuality,
    demonstratedCausalReasoning,
    usedMultipleChoiceOnly,
    evidenceSummary,
    misconceptionsDetected,
    resolvedMisconceptions,
    proposedAdjacentNodes:
      reasoningQuality >= 3 ? buildMockAdjacentProposals(context, existingNodeIds) : [],
  });
}
