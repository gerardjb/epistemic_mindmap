import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModel, generateText } from 'ai';
import { DEFAULT_PROVIDER_MODELS, type AgentTaskRole, type ProviderId } from '../schema';

export const OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1';

export function resolveOpenRouterReferer(): string {
  try {
    if (
      typeof window !== 'undefined' &&
      window.location &&
      /^https?:\/\//i.test(window.location.origin)
    ) {
      return window.location.origin;
    }
  } catch {
    // Ignore restricted window environments
  }
  return 'https://epistemic-atlas.local';
}

const OPENROUTER_REASONING_MODEL_PATTERN =
  /(?:reason|think|nemotron|flint|deepseek-r|qwq|openrouter\/free|\bo1\b|\bo3\b|\bo4\b)/i;

const OPENAI_REASONING_MODEL_PATTERN = /^(?:gpt-[56](?:\b|[.-])|o[134](?:\b|-))/i;
const OPENAI_CHAT_NON_REASONING_PATTERN = /-chat-latest$/i;

const ANTHROPIC_ADAPTIVE_EFFORT_PATTERN =
  /^claude-(?:(?:opus|sonnet|haiku|fable)-(?:[5-9]|\d{2})(?:\b|-)|(?:opus|sonnet)-4-[6-9](?:\b|-))/i;
const ANTHROPIC_NO_SAMPLING_PATTERN = /^claude-(?:opus|sonnet|haiku|fable)-(?:[5-9]|\d{2})(?:\b|-)/i;

const GOOGLE_NO_THINKING_PATTERN = /(?:^gemini-2\.0-|decision|gemma)/i;
const GOOGLE_BUDGET_FORMAT_PATTERN = /^gemini-2\.5-/i;
const GOOGLE_MINIMAL_LEVEL_PATTERN = /flash-lite/i;

type AiProviderOptions = Parameters<typeof generateText>[0]['providerOptions'];

/**
 * Returns `false` for reasoning/adaptive-thinking models that reject custom `temperature`
 * values (OpenAI `gpt-5*`/`gpt-6*`/`o1`/`o3`/`o4*` and Anthropic Claude 5.x+).
 */
export function supportsCustomTemperature(providerId: ProviderId, modelId?: string): boolean {
  if (providerId === 'openai') {
    const resolvedModel = modelId?.trim() || PROVIDER_CATALOG.openai.defaultModel;
    if (OPENAI_CHAT_NON_REASONING_PATTERN.test(resolvedModel)) return true;
    return !OPENAI_REASONING_MODEL_PATTERN.test(resolvedModel);
  }
  if (providerId === 'anthropic') {
    const resolvedModel = modelId?.trim() || PROVIDER_CATALOG.anthropic.defaultModel;
    return !ANTHROPIC_NO_SAMPLING_PATTERN.test(resolvedModel);
  }
  return true;
}

/**
 * Builds model- and task-aware reasoning/thinking and caching options:
 * - **Google Gemini 3.x / 4.x / Hydrogen / Helium** (`thinkingFormat: "level"`): caps
 *   thinking to `"low"` (or `"minimal"` on `flash-lite` intent gates) so models don't burn
 *   1,000+ hidden thinking tokens and 6s+ TTFT on standard Socratic turns or rubric calls.
 * - **Google Gemini 2.5** (`thinkingFormat: "budget"`): applies compact positive token budgets
 *   (`0` on non-Pro intent gates, `128` on Pro intent gates, `256` on chat/primers, `512` on eval).
 * - **OpenAI reasoning models** (`gpt-5*`, `gpt-6*`, `o3*`, `o4*`): caps `reasoningEffort` to
 *   `"low"` to keep streaming snappy and avoid hidden reasoning token bloat.
 * - **Anthropic Claude**: enables ephemeral prompt caching (`cacheControl: { type: "ephemeral" }`)
 *   on multi-turn / long-context workloads (omitted on tiny 1-shot `fast_decision` prompts).
 * - **OpenRouter reasoning models** (Nemotron, Flint, DeepSeek-R1, `openrouter/free`): sets
 *   `reasoning.effort: "low"` while omitting the field on non-reasoning models (e.g., Gemma, Llama).
 */
export function buildProviderOptions(
  providerId: ProviderId,
  modelId?: string,
  taskRole: AgentTaskRole = 'tutor_chat',
): AiProviderOptions {
  if (providerId === 'google') {
    const resolvedModel = modelId?.trim() || PROVIDER_CATALOG.google.defaultModel;
    if (GOOGLE_NO_THINKING_PATTERN.test(resolvedModel)) {
      return undefined;
    }

    if (GOOGLE_BUDGET_FORMAT_PATTERN.test(resolvedModel)) {
      const isPro = /\bpro\b/i.test(resolvedModel);
      const thinkingBudget =
        taskRole === 'fast_decision'
          ? isPro
            ? 128
            : 0
          : taskRole === 'structured_eval' || taskRole === 'curriculum_design'
            ? 512
            : 256;
      return {
        google: {
          thinkingConfig: {
            thinkingBudget,
          },
        },
      };
    }

    // Gemini 3.x / 4.x / Hydrogen / Helium use `thinkingLevel`
    const thinkingLevel =
      taskRole === 'fast_decision' && GOOGLE_MINIMAL_LEVEL_PATTERN.test(resolvedModel)
        ? ('minimal' as const)
        : ('low' as const);

    return {
      google: {
        thinkingConfig: {
          thinkingLevel,
        },
      },
    };
  }

  if (providerId === 'openai') {
    const resolvedModel = modelId?.trim() || PROVIDER_CATALOG.openai.defaultModel;
    if (
      OPENAI_REASONING_MODEL_PATTERN.test(resolvedModel) &&
      !OPENAI_CHAT_NON_REASONING_PATTERN.test(resolvedModel)
    ) {
      const reasoningEffort =
        taskRole === 'structured_eval' || taskRole === 'curriculum_design' ? 'medium' : 'low';
      return {
        openai: {
          reasoningEffort,
        },
      };
    }
    return undefined;
  }

  if (providerId === 'anthropic') {
    const resolvedModel = modelId?.trim() || PROVIDER_CATALOG.anthropic.defaultModel;
    const supportsEffort = ANTHROPIC_ADAPTIVE_EFFORT_PATTERN.test(resolvedModel);
    const effort =
      taskRole === 'structured_eval' || taskRole === 'curriculum_design'
        ? ('medium' as const)
        : ('low' as const);

    const anthropicOpts: Record<string, unknown> = {};
    if (taskRole !== 'fast_decision') {
      anthropicOpts.cacheControl = { type: 'ephemeral' };
    }
    if (supportsEffort) {
      anthropicOpts.effort = effort;
    }

    return Object.keys(anthropicOpts).length > 0
      ? ({ anthropic: anthropicOpts } as AiProviderOptions)
      : undefined;
  }

  if (providerId === 'openrouter') {
    const resolvedModel = modelId?.trim() || PROVIDER_CATALOG.openrouter.defaultModel;
    if (OPENROUTER_REASONING_MODEL_PATTERN.test(resolvedModel)) {
      return {
        openrouter: {
          reasoning: {
            effort: 'low',
          },
        },
      };
    }
  }
  return undefined;
}

/**
 * Required by Anthropic's API when calling directly from a browser SPA with BYOK.
 */
export const ANTHROPIC_BROWSER_HEADERS = {
  'anthropic-dangerous-direct-browser-access': 'true',
} as const;

export type ProviderCatalogEntry = {
  id: ProviderId;
  label: string;
  shortLabel: string;
  description: string;
  requiresApiKey: boolean;
  defaultModel: string;
  suggestedModels: readonly string[];
  keyPlaceholder: string;
  docsHint: string;
};

export const PROVIDER_CATALOG: Record<ProviderId, ProviderCatalogEntry> = {
  mock: {
    id: 'mock',
    label: 'Built-in Mock (Offline)',
    shortLabel: 'Mock',
    description:
      'Free offline Socratic tutor and deterministic Cartographer evaluator. No API key required.',
    requiresApiKey: false,
    defaultModel: DEFAULT_PROVIDER_MODELS.mock,
    suggestedModels: [DEFAULT_PROVIDER_MODELS.mock],
    keyPlaceholder: 'No API key required',
    docsHint: 'Ideal for offline exploration, demos, and testing.',
  },
  google: {
    id: 'google',
    label: 'Google Gemini',
    shortLabel: 'Gemini',
    description:
      'Direct browser calls to Google AI Studio with automatic task-tiered routing (Hydrogen / Helium / Decision).',
    requiresApiKey: true,
    defaultModel: DEFAULT_PROVIDER_MODELS.google,
    suggestedModels: [
      'gemini-4-hydrogen',
      'gemini-helium',
      'gemini-decision-2',
      'gemini-2.5-flash',
      'gemini-2.5-pro',
      'gemini-2.5-flash-lite',
    ],
    keyPlaceholder: 'AIza...',
    docsHint: 'Create a key in Google AI Studio. Stored only in localStorage.',
  },
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter',
    shortLabel: 'OpenRouter',
    description: 'Browser-friendly unified gateway to Claude, GPT, Gemini, and open models.',
    requiresApiKey: true,
    defaultModel: DEFAULT_PROVIDER_MODELS.openrouter,
    suggestedModels: [
      'openrouter/free',
      'anthropic/claude-sonnet-4',
      'openai/gpt-4.1-mini',
      'google/gemini-2.5-flash',
    ],
    keyPlaceholder: 'sk-or-v1-...',
    docsHint: 'OpenRouter supports CORS out of the box and public live model discovery.',
  },
  openai: {
    id: 'openai',
    label: 'OpenAI',
    shortLabel: 'OpenAI',
    description:
      'Direct browser calls to OpenAI with task-tiered routing (Terra medium/low + Luna low).',
    requiresApiKey: true,
    defaultModel: DEFAULT_PROVIDER_MODELS.openai,
    suggestedModels: ['gpt-6.2-terra', 'gpt-6.1-terra', 'gpt-6.1-luna', 'gpt-6-luna', 'gpt-5-mini'],
    keyPlaceholder: 'sk-...',
    docsHint: 'Stored strictly in browser localStorage; never exported in cartridges.',
  },
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic Claude',
    shortLabel: 'Claude',
    description:
      'Direct browser calls to Claude with Sonnet (medium/low) + Haiku (low) routing and prompt caching.',
    requiresApiKey: true,
    defaultModel: DEFAULT_PROVIDER_MODELS.anthropic,
    suggestedModels: [
      'claude-sonnet-5-6',
      'claude-sonnet-5-5',
      'claude-haiku-5-6',
      'claude-haiku-5-5',
      'claude-sonnet-4-6',
    ],
    keyPlaceholder: 'sk-ant-...',
    docsHint: 'Sends the required Anthropic direct-browser-access header automatically.',
  },
};

export const PROVIDER_LIST: readonly ProviderCatalogEntry[] = [
  PROVIDER_CATALOG.mock,
  PROVIDER_CATALOG.google,
  PROVIDER_CATALOG.openrouter,
  PROVIDER_CATALOG.openai,
  PROVIDER_CATALOG.anthropic,
];

export class MissingApiKeyError extends Error {
  readonly providerId: ProviderId;

  constructor(providerId: ProviderId) {
    const label = PROVIDER_CATALOG[providerId].label;
    super(`API key required for ${label}. Add your BYOK key in Provider Settings or switch to Mock mode.`);
    this.name = 'MissingApiKeyError';
    this.providerId = providerId;
  }
}

export type CreateLanguageModelOptions = {
  providerId: Exclude<ProviderId, 'mock'>;
  modelId?: string;
  apiKey?: string | null;
};

/**
 * Instantiates a browser-compatible Vercel AI SDK LanguageModel for the chosen BYOK provider.
 */
export function createLanguageModel({
  providerId,
  modelId,
  apiKey,
}: CreateLanguageModelOptions): LanguageModel {
  const trimmedKey = apiKey?.trim() ?? '';
  if (!trimmedKey) {
    throw new MissingApiKeyError(providerId);
  }

  const resolvedModel = modelId?.trim() || PROVIDER_CATALOG[providerId].defaultModel;

  switch (providerId) {
    case 'google': {
      const google = createGoogleGenerativeAI({ apiKey: trimmedKey });
      return google(resolvedModel);
    }
    case 'openrouter': {
      const openrouter = createOpenAICompatible({
        name: 'openrouter',
        baseURL: OPENROUTER_BASE_URL,
        apiKey: trimmedKey,
        headers: {
          'HTTP-Referer': resolveOpenRouterReferer(),
          'X-Title': 'Epistemic Atlas',
        },
      });
      return openrouter.chatModel(resolvedModel);
    }
    case 'openai': {
      const openai = createOpenAI({ apiKey: trimmedKey });
      return openai(resolvedModel);
    }
    case 'anthropic': {
      const anthropic = createAnthropic({
        apiKey: trimmedKey,
        headers: {
          ...ANTHROPIC_BROWSER_HEADERS,
        },
      });
      return anthropic(resolvedModel);
    }
  }
}
