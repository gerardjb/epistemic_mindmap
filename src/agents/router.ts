import { generateText } from 'ai';
import {
  DEFAULT_PROVIDER_MODELS,
  type AgentTaskRole,
  type LlmUsageEvent,
  type ModelRoutingMode,
  type ModelTier,
  type ProviderId,
  type TelemetrySource,
  type VisualBlockType,
} from '../schema';
import { buildProviderOptions, createLanguageModel, supportsCustomTemperature } from './provider';
import { emitAgentUsage, estimateMockTokens, extractNormalizedUsage, nowMs } from './telemetry';

export type TierModelMap = Record<ModelTier, string>;

export type ResolvedTaskModel = {
  modelId: string;
  tier: ModelTier;
  fallbackModelIds: string[];
  isAuto: boolean;
};

/**
 * Maps every Epistemic Atlas LLM workload onto a semantic capability tier.
 * Pure deterministic math (mastery, FSRS decay, cosine fit) never calls an LLM (`AGENTS.md` §1.3).
 */
export const TASK_ROLE_TO_TIER: Record<AgentTaskRole, ModelTier> = {
  tutor_chat: 'balanced',
  primer_exposition: 'balanced',
  bridge_generation: 'balanced',
  practice_generation: 'balanced',
  structured_eval: 'deep',
  curriculum_design: 'deep',
  fast_decision: 'lite',
};

const STATIC_TIER_DEFAULTS: Record<ProviderId, TierModelMap> = {
  mock: {
    deep: DEFAULT_PROVIDER_MODELS.mock,
    balanced: DEFAULT_PROVIDER_MODELS.mock,
    lite: DEFAULT_PROVIDER_MODELS.mock,
  },
  google: {
    deep: 'gemini-helium',
    balanced: 'gemini-4-hydrogen',
    lite: 'gemini-decision-2',
  },
  openrouter: {
    deep: 'openrouter/free',
    balanced: 'openrouter/free',
    lite: 'openrouter/free',
  },
  openai: {
    deep: 'gpt-6.2-terra',
    balanced: 'gpt-6.2-terra',
    lite: 'gpt-6.1-luna',
  },
  anthropic: {
    deep: 'claude-sonnet-5-6',
    balanced: 'claude-sonnet-5-6',
    lite: 'claude-haiku-5-6',
  },
};

const NON_TEXT_VARIANT_PATTERN =
  /(?:^|[-_])(image|tts|audio|live|robotics|computer-use|transcribe|vision-only|embed|embedding)(?:$|[-_])/i;

const OPENAI_AUTO_EXCLUDE_PATTERN =
  /(?:^|[-_])(image|tts|audio|realtime|transcribe|whisper|moderation|embed|embedding|codex|search|pro)(?:$|[-_])/i;

const PRE_RELEASE_PATTERN = /(?:^|[-_])(preview|exp|experimental|beta|alpha)(?:$|[-_])/i;

const REVISION_SUFFIX_PATTERN = /(?:-\d{2,}|-latest)$/i;

/**
 * Extracts the primary semantic version tuple from a model ID
 * (e.g., `gemini-3.8-flash-lite-preview-06-17` -> `[3, 8]`, `gemini-4-hydrogen` -> `[4]`,
 * `claude-3-7-sonnet` -> `[3, 7]`).
 */
function extractPrimaryVersion(modelId: string): number[] {
  const match = modelId.match(/(?:^|[-/])(\d+(?:\.\d+)*(?:-\d{1,2})?)(?=$|[-/a-z])/i);
  if (!match?.[1]) return [];
  return match[1]
    .split(/[.-]/)
    .map((part) => Number.parseInt(part, 10))
    .filter((num) => Number.isFinite(num));
}

function compareVersionTuples(a: readonly number[], b: readonly number[]): number {
  const maxLen = Math.max(a.length, b.length);
  for (let i = 0; i < maxLen; i += 1) {
    const segA = a[i] ?? 0;
    const segB = b[i] ?? 0;
    if (segA !== segB) return segA - segB;
  }
  return 0;
}

/**
 * Compares two matched catalog model IDs so the newest, most canonical release sorts first:
 * 1. Highest primary numeric version (e.g., `4.0 > 3.8 > 3.5 > 3.1 > 2.5`)
 * 2. Stable releases before `-preview` / `-exp` / `-beta` / `-alpha` on equal version ties
 * 3. Canonical unpinned IDs before `-001` / `-06-17` / `-latest` suffixes; otherwise newer suffix first
 */
function compareCatalogCandidatesDescending(a: string, b: string): number {
  const versionDiff = compareVersionTuples(extractPrimaryVersion(b), extractPrimaryVersion(a));
  if (versionDiff !== 0) return versionDiff;

  const aPreRelease = PRE_RELEASE_PATTERN.test(a) ? 1 : 0;
  const bPreRelease = PRE_RELEASE_PATTERN.test(b) ? 1 : 0;
  if (aPreRelease !== bPreRelease) return aPreRelease - bPreRelease;

  const aHasRevisionSuffix = REVISION_SUFFIX_PATTERN.test(a) ? 1 : 0;
  const bHasRevisionSuffix = REVISION_SUFFIX_PATTERN.test(b) ? 1 : 0;
  if (aHasRevisionSuffix !== bHasRevisionSuffix) {
    return aHasRevisionSuffix - bHasRevisionSuffix;
  }

  return b.localeCompare(a);
}

function findBestCatalogMatch(
  catalog: readonly string[],
  matchers: readonly (string | RegExp)[],
): string | null {
  if (catalog.length === 0) return null;
  for (const matcher of matchers) {
    if (typeof matcher === 'string') {
      const exact = catalog.find((id) => id.toLowerCase() === matcher.toLowerCase());
      if (exact) return exact;
    } else {
      const matches = catalog.filter((id) => matcher.test(id));
      if (matches.length > 0) {
        matches.sort(compareCatalogCandidatesDescending);
        return matches[0] ?? null;
      }
    }
  }
  return null;
}

/**
 * Resolves the concrete `deep` / `balanced` / `lite` model IDs for a provider.
 * When live discovered model IDs from the user's API key are available (e.g., Google AI Studio
 * `/v1beta/models`), dynamically matches the highest-priority enabled model per tier so both
 * `gemini-helium` / `gemini-4-hydrogen` / `gemini-decision-2` keys AND standard public
 * `gemini-2.5-*` / `gemini-3.*` / `gemini-4.*` keys work out of the box without 404s.
 */
export function resolveTierModelsForProvider(
  providerId: ProviderId,
  discoveredModelIds?: readonly string[],
): TierModelMap {
  const defaults = STATIC_TIER_DEFAULTS[providerId];
  if (!discoveredModelIds || discoveredModelIds.length === 0) {
    return { ...defaults };
  }

  if (providerId === 'google') {
    const textCatalog = discoveredModelIds.filter((id) => !NON_TEXT_VARIANT_PATTERN.test(id));
    const googleCatalog = textCatalog.length > 0 ? textCatalog : discoveredModelIds;

    const balanced =
      findBestCatalogMatch(googleCatalog, [
        'gemini-4-hydrogen',
        /hydrogen|hydron/i,
        /^gemini-\d+(?:\.\d+)*-flash(?!-lite)/i,
        /flash(?!-lite)/i,
      ]) ?? defaults.balanced;

    const deep =
      findBestCatalogMatch(googleCatalog, [
        'gemini-helium',
        /helium/i,
        /^gemini-\d+(?:\.\d+)*-pro/i,
        /\bpro\b/i,
      ]) ?? balanced;

    const lite =
      findBestCatalogMatch(googleCatalog, [
        'gemini-decision-2',
        /decision/i,
        /^gemini-\d+(?:\.\d+)*-flash-lite/i,
        /flash-lite/i,
      ]) ?? balanced;

    return { deep, balanced, lite };
  }

  if (providerId === 'openai') {
    const filtered = discoveredModelIds.filter((id) => !OPENAI_AUTO_EXCLUDE_PATTERN.test(id));
    const openAiCatalog = filtered.length > 0 ? filtered : discoveredModelIds;

    const balanced =
      findBestCatalogMatch(openAiCatalog, [
        /^gpt-\d+(?:\.\d+)*-terra(?=$|-\d{4})/i,
        /\bterra\b/i,
        /^gpt-\d+(?:\.\d+)*-mini(?=$|-\d{4})/i,
        /^gpt-4o-mini/i,
        /\bmini\b/i,
      ]) ?? defaults.balanced;

    const deep =
      findBestCatalogMatch(openAiCatalog, [
        /^gpt-\d+(?:\.\d+)*-terra(?=$|-\d{4})/i,
        /\bterra\b/i,
        /^gpt-\d+(?:\.\d+)*(?=$|-\d{4})/i,
        /^gpt-\d+(?:\.\d+)*-(?:sol|astra)(?=$|-\d{4})/i,
        /^gpt-4o(?=$|-\d{4})/i,
      ]) ?? balanced;

    const lite =
      findBestCatalogMatch(openAiCatalog, [
        /^gpt-\d+(?:\.\d+)*-luna(?=$|-\d{4})/i,
        /\bluna\b/i,
        /^gpt-\d+(?:\.\d+)*-nano(?=$|-\d{4})/i,
        /\bnano\b/i,
      ]) ?? balanced;

    return { deep, balanced, lite };
  }

  if (providerId === 'anthropic') {
    const deep =
      findBestCatalogMatch(discoveredModelIds, [
        /^claude-sonnet-\d+(?:-\d+)?/i,
        /^claude-\d+(?:-\d+)?-sonnet/i,
        /sonnet/i,
      ]) ?? defaults.deep;

    const lite =
      findBestCatalogMatch(discoveredModelIds, [
        /^claude-haiku-\d+(?:-\d+)?/i,
        /^claude-\d+(?:-\d+)?-haiku/i,
        /haiku/i,
      ]) ?? deep;

    return { deep, balanced: deep, lite };
  }

  // OpenRouter Auto always stays cleanly on `openrouter/free`; Mock stays on `epistemic-mock-v1`.
  return { ...defaults };
}

/**
 * Resolves the primary model + ordered fallback chain for a specific Epistemic Atlas task role.
 */
export function resolveModelForTask(params: {
  providerId: ProviderId;
  taskRole: AgentTaskRole;
  routingMode?: ModelRoutingMode;
  manualModelId?: string;
  discoveredModelIds?: readonly string[];
}): ResolvedTaskModel {
  const tier = TASK_ROLE_TO_TIER[params.taskRole];
  const routingMode = params.routingMode ?? 'auto';

  if (params.providerId === 'mock') {
    return {
      modelId: DEFAULT_PROVIDER_MODELS.mock,
      tier,
      fallbackModelIds: [],
      isAuto: true,
    };
  }

  if (routingMode === 'manual' && params.manualModelId?.trim()) {
    return {
      modelId: params.manualModelId.trim(),
      tier,
      fallbackModelIds: [],
      isAuto: false,
    };
  }

  const tiers = resolveTierModelsForProvider(params.providerId, params.discoveredModelIds);
  const primary = tiers[tier];

  // Ordered graceful step-down fallback chain for quota (429) or unavailable (404) errors
  const rawFallbacks: string[] =
    tier === 'deep'
      ? [tiers.balanced, tiers.lite]
      : tier === 'balanced'
        ? [tiers.lite, tiers.deep]
        : [tiers.balanced];

  // Append universally available fallback IDs as a final safety net if the user hasn't
  // refreshed discovery yet and a newer preview slug isn't enabled on their key.
  if (!params.discoveredModelIds || params.discoveredModelIds.length === 0) {
    if (params.providerId === 'google') {
      rawFallbacks.push('gemini-2.5-flash', 'gemini-2.5-flash-lite');
    } else if (params.providerId === 'openai') {
      rawFallbacks.push('gpt-6.1-terra', 'gpt-6-luna', 'gpt-4.1-mini');
    } else if (params.providerId === 'anthropic') {
      rawFallbacks.push(
        'claude-sonnet-5-5',
        'claude-haiku-5-5',
        'claude-sonnet-4-6',
        'claude-haiku-4-5',
      );
    }
  }

  const fallbackModelIds = Array.from(new Set(rawFallbacks)).filter((id) => id && id !== primary);

  return {
    modelId: primary,
    tier,
    fallbackModelIds,
    isAuto: true,
  };
}

/**
 * Detects rate-limit (429), unavailable model (404), or transient overload (503) errors
 * where stepping down to the next routed tier is safe and helpful.
 */
export function isRetryableModelFallbackError(error: unknown): boolean {
  if (!error) return false;
  if (error instanceof Error && error.name === 'AbortError') return false;
  if (error instanceof Error && error.name === 'MissingApiKeyError') return false;

  const status =
    typeof error === 'object' && error !== null
      ? ((error as { statusCode?: unknown; status?: unknown }).statusCode ??
        (error as { status?: unknown }).status)
      : undefined;

  if (status === 429 || status === 404 || status === 503) {
    return true;
  }

  const message = error instanceof Error ? error.message : String(error);
  return /(?:429|404|503|rate[\s-]?limit|quota|resource_exhausted|not found|not supported for generateContent|overloaded|unavailable)/i.test(
    message,
  );
}

/**
 * Executes an async agent call on `primaryModelId`, automatically stepping through
 * `fallbackModelIds` if a quota/rate-limit (429) or model-unavailable (404) error occurs.
 */
export async function withModelFallback<T>(params: {
  primaryModelId?: string;
  fallbackModelIds?: readonly string[];
  signal?: AbortSignal;
  canFallback?: () => boolean;
  run: (modelId: string | undefined) => Promise<T>;
}): Promise<T> {
  const candidates: Array<string | undefined> = [
    params.primaryModelId,
    ...(params.fallbackModelIds ?? []).filter((id) => id && id !== params.primaryModelId),
  ];

  let lastError: unknown;
  for (let i = 0; i < candidates.length; i += 1) {
    if (params.signal?.aborted) {
      throw new DOMException('Request aborted.', 'AbortError');
    }
    try {
      return await params.run(candidates[i]);
    } catch (error) {
      lastError = error;
      const hasMore = i < candidates.length - 1;
      const allowed = params.canFallback ? params.canFallback() : true;
      if (hasMore && allowed && isRetryableModelFallbackError(error)) {
        continue;
      }
      throw error;
    }
  }

  throw lastError;
}

const VALID_VISUAL_TYPES = new Set<VisualBlockType>(['map', 'plot', 'diagram', 'timeline']);

/**
 * Ultra-lightweight `fast_decision` classifier (powered by `gemini-decision-2` / `lite` tier)
 * that checks whether an ambiguous Primer follow-up implies a visual figure when keyword regex
 * didn't catch it directly. Never throws and fails open (`undefined`) on timeout/error.
 */
export async function classifyVisualIntentFast(params: {
  userRequest: string;
  providerId: ProviderId;
  modelId?: string;
  routingMode?: ModelRoutingMode;
  telemetrySource?: TelemetrySource;
  onUsage?: (event: LlmUsageEvent) => void;
  apiKey?: string | null;
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<VisualBlockType | undefined> {
  const trimmed = params.userRequest.trim();
  if (trimmed.length < 6) return undefined;

  if (params.providerId === 'mock') {
    const startedAt = nowMs();
    const lower = trimmed.toLowerCase();
    const inferred: VisualBlockType | undefined =
      /\b(where|travel|trade|empire|corridor|city|cities|region)\b/.test(lower)
        ? 'map'
        : /\b(curve|slope|function|equation|sensitivity)\b/.test(lower)
          ? 'plot'
          : /\b(era|century|sequence|chronolog|evolution)\b/.test(lower)
            ? 'timeline'
            : /\b(pipeline|steps|flow|architecture)\b/.test(lower)
              ? 'diagram'
              : undefined;
    const inputTokens = estimateMockTokens(trimmed) + 32;
    const outputTokens = 2;
    emitAgentUsage({
      providerId: 'mock',
      modelId: params.modelId ?? DEFAULT_PROVIDER_MODELS.mock,
      taskRole: 'fast_decision',
      tier: TASK_ROLE_TO_TIER.fast_decision,
      routingMode: params.routingMode ?? 'auto',
      source: params.telemetrySource ?? 'live',
      usage: { inputTokens, outputTokens, textOutputTokens: outputTokens, totalTokens: inputTokens + outputTokens },
      latencyMs: Math.max(1, nowMs() - startedAt),
      ok: true,
      onUsage: params.onUsage,
    });
    return inferred;
  }

  if (!params.apiKey?.trim()) {
    return undefined;
  }

  const startedAt = nowMs();
  const activeModelId = params.modelId || STATIC_TIER_DEFAULTS[params.providerId].lite;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), params.timeoutMs ?? 6000);
  const onParentAbort = () => controller.abort();
  params.signal?.addEventListener('abort', onParentAbort, { once: true });

  try {
    const model = createLanguageModel({
      providerId: params.providerId,
      modelId: activeModelId,
      apiKey: params.apiKey,
    });
    const providerOptions = buildProviderOptions(
      params.providerId,
      activeModelId,
      'fast_decision',
    );

    const result = await generateText({
      model,
      system:
        'Classify whether the learner request asks for or strongly benefits from one visual block. Reply with ONLY one lowercase word from: map, plot, diagram, timeline, none.',
      prompt: trimmed.slice(0, 240),
      ...(supportsCustomTemperature(params.providerId, activeModelId) ? { temperature: 0 } : {}),
      maxOutputTokens: 192,
      abortSignal: controller.signal,
      ...(providerOptions ? { providerOptions } : {}),
    });

    emitAgentUsage({
      providerId: params.providerId,
      modelId: activeModelId,
      taskRole: 'fast_decision',
      tier: TASK_ROLE_TO_TIER.fast_decision,
      routingMode: params.routingMode ?? 'auto',
      source: params.telemetrySource ?? 'live',
      usage: extractNormalizedUsage(result.usage),
      latencyMs: nowMs() - startedAt,
      ok: true,
      onUsage: params.onUsage,
    });

    const token = result.text.trim().toLowerCase().replace(/[^a-z]/g, '');
    if (VALID_VISUAL_TYPES.has(token as VisualBlockType)) {
      return token as VisualBlockType;
    }
    return undefined;
  } catch (error) {
    emitAgentUsage({
      providerId: params.providerId,
      modelId: activeModelId,
      taskRole: 'fast_decision',
      tier: TASK_ROLE_TO_TIER.fast_decision,
      routingMode: params.routingMode ?? 'auto',
      source: params.telemetrySource ?? 'live',
      latencyMs: nowMs() - startedAt,
      ok: false,
      errorLabel: error instanceof Error ? error.message : String(error),
      onUsage: params.onUsage,
    });
    return undefined;
  } finally {
    clearTimeout(timeout);
    params.signal?.removeEventListener('abort', onParentAbort);
  }
}
