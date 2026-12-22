import {
  TASK_ROLE_TO_TIER,
  classifyVisualIntentFast,
  evaluateSessionTranscript,
  resolveModelForTask,
  streamTutorTurn,
} from '../agents';
import {
  BenchmarkComparisonSchema,
  DEFAULT_PROVIDER_MODELS,
  SessionContextSchema,
  type BenchmarkArmReport,
  type BenchmarkComparison,
  type BenchmarkTaskResult,
  type ChatMessage,
  type LlmUsageEvent,
  type ModelRoutingMode,
  type ProviderId,
} from '../schema';

export type BenchmarkProgress = {
  completed: number;
  total: number;
  currentStepLabel: string;
};

export type RunRoutingBenchmarkOptions = {
  providerId: ProviderId;
  apiKey?: string | null;
  baselineModelId: string;
  discoveredModelIds?: readonly string[];
  signal?: AbortSignal;
  onProgress?: (progress: BenchmarkProgress) => void;
};

const BENCHMARK_CONTEXT = SessionContextSchema.parse({
  targetNode: {
    id: 'self_attention_transformers',
    label: 'Self-Attention & Transformers',
    summary: 'Routing information across sequence tokens using scaled query-key-value dot products.',
    currentProficiency: 0,
    semanticDistanceFromFrontier: 0.24,
    existingMisconceptions: [],
  },
  anchorNodes: [
    {
      id: 'linear_algebra_vectors',
      label: 'Linear Algebra & Vector Spaces',
      summary: 'Vectors, matrices, dot products, and projections.',
      proficiency: 0.9,
    },
  ],
  sessionMode: 'SCAFFOLD',
  pedagogicalConstraints: {
    audienceLevel: 'adult_expert',
    socraticStrict: true,
    maxTurnsBeforeDiagnostic: 4,
  },
});

const BENCHMARK_EVAL_TRANSCRIPT: readonly ChatMessage[] = [
  {
    role: 'assistant',
    content:
      'Building on vector dot products, why do Transformers divide query-key dot products by the square root of key dimension before softmax?',
    timestamp: '2026-12-21T12:00:00Z',
  },
  {
    role: 'user',
    content:
      'Because as key dimension grows, the variance of the dot product grows linearly with dimension. Dividing by sqrt(d_k) keeps logits in a moderate range so softmax does not saturate into near-one-hot weights with vanishing gradients.',
    timestamp: '2026-12-21T12:01:00Z',
  },
];

const BENCHMARK_INTENT_PROMPT =
  'Where did the Silk Road caravans actually travel across Eurasia?';

/**
 * Picks a sensible single-model baseline for A/B comparisons against Auto tiered routing.
 * On Google, prefers `gemini-3.8-flash` (or highest discovered non-lite flash) if present.
 */
export function pickDefaultBaselineModel(
  providerId: ProviderId,
  discoveredModelIds: readonly string[],
  savedManualModelId: string,
): string {
  if (providerId === 'google') {
    const exact38 = discoveredModelIds.find((id) => id.toLowerCase() === 'gemini-3.8-flash');
    if (exact38) return exact38;
    const flash38 = discoveredModelIds.find((id) =>
      /^gemini-3\.8-flash(?!-lite|-image|-tts|-audio)/i.test(id),
    );
    if (flash38) return flash38;
    const anyFlash = [...discoveredModelIds]
      .filter((id) => /^gemini-\d+(?:\.\d+)*-flash(?!-lite|-image|-tts|-audio)/i.test(id))
      .sort((a, b) => b.localeCompare(a))[0];
    if (anyFlash) return anyFlash;
  }
  return savedManualModelId.trim() || DEFAULT_PROVIDER_MODELS[providerId];
}

function summarizeArm(
  armLabel: string,
  routingMode: ModelRoutingMode,
  tasks: readonly BenchmarkTaskResult[],
): BenchmarkArmReport {
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalReasoningTokens = 0;
  let totalTokens = 0;
  let totalLatencyMs = 0;
  let ttftSum = 0;
  let ttftCount = 0;

  for (const task of tasks) {
    totalInputTokens += task.inputTokens ?? 0;
    totalOutputTokens += task.outputTokens ?? 0;
    totalReasoningTokens += task.reasoningTokens ?? 0;
    totalTokens +=
      task.totalTokens ?? (task.inputTokens ?? 0) + (task.outputTokens ?? 0);
    totalLatencyMs += task.latencyMs;
    if (typeof task.ttftMs === 'number') {
      ttftSum += task.ttftMs;
      ttftCount += 1;
    }
  }

  return {
    armLabel,
    routingMode,
    tasks: [...tasks],
    totalInputTokens,
    totalOutputTokens,
    totalReasoningTokens,
    totalTokens,
    totalLatencyMs,
    ...(ttftCount > 0 ? { avgTtftMs: Math.round(ttftSum / ttftCount) } : {}),
    allSucceeded: tasks.every((t) => t.ok),
  };
}

function toTaskResult(
  label: string,
  taskRole: BenchmarkTaskResult['taskRole'],
  fallbackModelId: string,
  event: LlmUsageEvent | null,
  ok: boolean,
  detail: string,
  elapsedMs: number,
): BenchmarkTaskResult {
  return {
    taskRole,
    label,
    modelId: event?.modelId ?? fallbackModelId,
    tier: event?.tier ?? TASK_ROLE_TO_TIER[taskRole],
    ...(event?.inputTokens !== undefined ? { inputTokens: event.inputTokens } : {}),
    ...(event?.outputTokens !== undefined ? { outputTokens: event.outputTokens } : {}),
    ...(event?.reasoningTokens !== undefined ? { reasoningTokens: event.reasoningTokens } : {}),
    ...(event?.totalTokens !== undefined ? { totalTokens: event.totalTokens } : {}),
    latencyMs: event?.latencyMs ?? Math.max(0, Math.round(elapsedMs)),
    ...(event?.ttftMs !== undefined ? { ttftMs: event.ttftMs } : {}),
    fallbackUsed: event?.fallbackUsed ?? false,
    ok,
    detail,
  };
}

/**
 * Runs a compact, standardized 3-task A/B routing benchmark directly in the browser:
 * - Arm A: Auto Task-Tiered Routing (`tutor_chat` -> balanced, `structured_eval` -> deep, `fast_decision` -> lite)
 * - Arm B: Pinned Single Baseline Model (e.g., `gemini-3.8-flash`)
 * Never mutates the learner's graph or IndexedDB state.
 */
export async function runRoutingBenchmark({
  providerId,
  apiKey,
  baselineModelId,
  discoveredModelIds = [],
  signal,
  onProgress,
}: RunRoutingBenchmarkOptions): Promise<BenchmarkComparison> {
  const totalSteps = 6;
  let completed = 0;

  const runArm = async (
    armLabel: string,
    routingMode: ModelRoutingMode,
  ): Promise<BenchmarkArmReport> => {
    const tasks: BenchmarkTaskResult[] = [];

    const checkAbort = () => {
      if (signal?.aborted) {
        throw new DOMException('Benchmark canceled.', 'AbortError');
      }
    };

    // 1. Socratic Tutor Opening Turn (streaming -> captures TTFT + tokens)
    checkAbort();
    const tutorRoute = resolveModelForTask({
      providerId,
      taskRole: 'tutor_chat',
      routingMode,
      manualModelId: baselineModelId,
      discoveredModelIds,
    });
    onProgress?.({
      completed,
      total: totalSteps,
      currentStepLabel: `${armLabel}: Tutor Turn (${tutorRoute.modelId})`,
    });
    {
      let captured: LlmUsageEvent | null = null;
      const start = performance.now();
      try {
        const reply = await streamTutorTurn({
          context: BENCHMARK_CONTEXT,
          messages: [],
          providerId,
          modelId: tutorRoute.modelId,
          fallbackModelIds: tutorRoute.fallbackModelIds,
          routingMode,
          telemetrySource: 'benchmark',
          onUsage: (evt) => {
            captured = evt;
          },
          apiKey,
          signal,
          mockChunkDelayMs: 0,
        });
        tasks.push(
          toTaskResult(
            'Tutor Turn',
            'tutor_chat',
            tutorRoute.modelId,
            captured,
            true,
            `${reply.length} chars`,
            performance.now() - start,
          ),
        );
      } catch (err) {
        if (signal?.aborted) throw err;
        tasks.push(
          toTaskResult(
            'Tutor Turn',
            'tutor_chat',
            tutorRoute.modelId,
            captured,
            false,
            err instanceof Error ? err.message : 'Failed',
            performance.now() - start,
          ),
        );
      }
      completed += 1;
    }

    // 2. Cartographer Rubric Evaluation (structured Zod output)
    checkAbort();
    const evalRoute = resolveModelForTask({
      providerId,
      taskRole: 'structured_eval',
      routingMode,
      manualModelId: baselineModelId,
      discoveredModelIds,
    });
    onProgress?.({
      completed,
      total: totalSteps,
      currentStepLabel: `${armLabel}: Rubric Eval (${evalRoute.modelId})`,
    });
    {
      let captured: LlmUsageEvent | null = null;
      const start = performance.now();
      try {
        const diff = await evaluateSessionTranscript({
          context: BENCHMARK_CONTEXT,
          messages: BENCHMARK_EVAL_TRANSCRIPT,
          existingNodeIds: ['self_attention_transformers', 'linear_algebra_vectors'],
          providerId,
          modelId: evalRoute.modelId,
          fallbackModelIds: evalRoute.fallbackModelIds,
          routingMode,
          telemetrySource: 'benchmark',
          onUsage: (evt) => {
            captured = evt;
          },
          apiKey,
          signal,
          maxRetries: 1,
        });
        const capturedEval = captured as LlmUsageEvent | null;
        const evalFlags = [
          capturedEval?.usedJsonFallback ? 'json-fallback' : 'structured',
          capturedEval?.attempts && capturedEval.attempts > 1
            ? `${capturedEval.attempts} attempts`
            : null,
        ]
          .filter(Boolean)
          .join(', ');
        tasks.push(
          toTaskResult(
            'Rubric Eval',
            'structured_eval',
            evalRoute.modelId,
            captured,
            true,
            `Q${diff.reasoningQuality}/4 (${evalFlags})`,
            performance.now() - start,
          ),
        );
      } catch (err) {
        if (signal?.aborted) throw err;
        tasks.push(
          toTaskResult(
            'Rubric Eval',
            'structured_eval',
            evalRoute.modelId,
            captured,
            false,
            err instanceof Error ? err.message : 'Failed',
            performance.now() - start,
          ),
        );
      }
      completed += 1;
    }

    // 3. Quick Intent Gate (fast_decision -> lite tier vs pinned baseline)
    checkAbort();
    const decisionRoute = resolveModelForTask({
      providerId,
      taskRole: 'fast_decision',
      routingMode,
      manualModelId: baselineModelId,
      discoveredModelIds,
    });
    onProgress?.({
      completed,
      total: totalSteps,
      currentStepLabel: `${armLabel}: Intent Gate (${decisionRoute.modelId})`,
    });
    {
      let captured: LlmUsageEvent | null = null;
      const start = performance.now();
      try {
        const visual = await classifyVisualIntentFast({
          userRequest: BENCHMARK_INTENT_PROMPT,
          providerId,
          modelId: decisionRoute.modelId,
          routingMode,
          telemetrySource: 'benchmark',
          onUsage: (evt) => {
            captured = evt;
          },
          apiKey,
          signal,
          timeoutMs: 12_000,
        });
        const succeeded = captured ? (captured as LlmUsageEvent).ok : true;
        tasks.push(
          toTaskResult(
            'Intent Gate',
            'fast_decision',
            decisionRoute.modelId,
            captured,
            succeeded,
            visual ? `classified: ${visual}` : 'classified: none',
            performance.now() - start,
          ),
        );
      } catch (err) {
        if (signal?.aborted) throw err;
        tasks.push(
          toTaskResult(
            'Intent Gate',
            'fast_decision',
            decisionRoute.modelId,
            captured,
            false,
            err instanceof Error ? err.message : 'Failed',
            performance.now() - start,
          ),
        );
      }
      completed += 1;
    }

    return summarizeArm(armLabel, routingMode, tasks);
  };

  const autoArm = await runArm('Auto (Tiered)', 'auto');
  const baselineArm = await runArm(`Baseline (${baselineModelId})`, 'manual');

  onProgress?.({
    completed: totalSteps,
    total: totalSteps,
    currentStepLabel: 'Benchmark complete',
  });

  return BenchmarkComparisonSchema.parse({
    ranAt: new Date().toISOString(),
    providerId,
    baselineModelId,
    autoArm,
    baselineArm,
  });
}
