import type { ProviderId } from '../schema';
import {
  ANTHROPIC_BROWSER_HEADERS,
  MissingApiKeyError,
  OPENROUTER_BASE_URL,
  PROVIDER_CATALOG,
} from './provider';

export type DiscoveredModel = {
  id: string;
  label: string;
};

export type FetchAvailableModelsOptions = {
  providerId: ProviderId;
  apiKey?: string | null;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function dedupeAndSortModels(models: DiscoveredModel[]): DiscoveredModel[] {
  const map = new Map<string, DiscoveredModel>();
  for (const model of models) {
    const id = model.id.trim();
    if (!id || map.has(id)) continue;
    map.set(id, { id, label: model.label.trim() || id });
  }
  return Array.from(map.values()).sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Fetches live available chat models directly from each BYOK provider's browser-accessible
 * `/models` API. OpenRouter works publicly without an API key; Google, OpenAI, and Anthropic
 * require the user's BYOK key.
 */
export async function fetchAvailableModels({
  providerId,
  apiKey,
  signal,
  fetchImpl = fetch,
}: FetchAvailableModelsOptions): Promise<DiscoveredModel[]> {
  if (providerId === 'mock') {
    return [
      {
        id: PROVIDER_CATALOG.mock.defaultModel,
        label: 'Built-in Offline Mock Tutor',
      },
    ];
  }

  const trimmedKey = apiKey?.trim() ?? '';

  if (providerId === 'openrouter') {
    const headers: Record<string, string> = {};
    if (trimmedKey) {
      headers.Authorization = `Bearer ${trimmedKey}`;
    }
    const response = await fetchImpl(`${OPENROUTER_BASE_URL}/models`, {
      method: 'GET',
      headers,
      signal,
    });
    if (!response.ok) {
      throw new Error(`OpenRouter model list request failed (${response.status}).`);
    }
    const payload: unknown = await response.json();
    const rawList = isRecord(payload) && Array.isArray(payload.data) ? payload.data : [];
    const openRouterExcludePattern = /(?:^|\/)(?:toolcall|embed|embedding|whisper|tts|moderation)/i;
    const parsed: DiscoveredModel[] = [];
    for (const item of rawList) {
      if (!isRecord(item) || typeof item.id !== 'string') continue;
      if (openRouterExcludePattern.test(item.id)) continue;
      parsed.push({
        id: item.id,
        label: typeof item.name === 'string' && item.name.trim() ? item.name : item.id,
      });
    }
    return dedupeAndSortModels(parsed);
  }

  if (!trimmedKey) {
    throw new MissingApiKeyError(providerId);
  }

  if (providerId === 'google') {
    const response = await fetchImpl('https://generativelanguage.googleapis.com/v1beta/models', {
      method: 'GET',
      headers: {
        'x-goog-api-key': trimmedKey,
      },
      signal,
    });
    if (!response.ok) {
      throw new Error(`Google Gemini model list request failed (${response.status}).`);
    }
    const payload: unknown = await response.json();
    const rawList = isRecord(payload) && Array.isArray(payload.models) ? payload.models : [];
    const parsed: DiscoveredModel[] = [];
    const googleExcludePattern = /(?:embed|embedding|imagen|veo|tts|whisper|aqa|bisection|audio-only)/i;
    for (const item of rawList) {
      if (!isRecord(item) || typeof item.name !== 'string') continue;
      const methods = Array.isArray(item.supportedGenerationMethods)
        ? item.supportedGenerationMethods
        : [];
      if (methods.length > 0 && !methods.includes('generateContent')) continue;
      const id = item.name.replace(/^models\//, '');
      if (googleExcludePattern.test(id)) continue;
      parsed.push({
        id,
        label:
          typeof item.displayName === 'string' && item.displayName.trim()
            ? item.displayName
            : id,
      });
    }
    return dedupeAndSortModels(parsed);
  }

  if (providerId === 'openai') {
    const response = await fetchImpl('https://api.openai.com/v1/models', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${trimmedKey}`,
      },
      signal,
    });
    if (!response.ok) {
      throw new Error(`OpenAI model list request failed (${response.status}).`);
    }
    const payload: unknown = await response.json();
    const rawList = isRecord(payload) && Array.isArray(payload.data) ? payload.data : [];
    const chatPattern = /^(gpt-|o1|o3|o4|chatgpt-)/i;
    const excludePattern = /(audio|realtime|transcribe|tts|whisper|embedding|image|moderation)/i;
    const parsed: DiscoveredModel[] = [];
    for (const item of rawList) {
      if (!isRecord(item) || typeof item.id !== 'string') continue;
      if (!chatPattern.test(item.id) || excludePattern.test(item.id)) continue;
      parsed.push({ id: item.id, label: item.id });
    }
    return dedupeAndSortModels(parsed);
  }

  // Anthropic
  const response = await fetchImpl('https://api.anthropic.com/v1/models', {
    method: 'GET',
    headers: {
      'x-api-key': trimmedKey,
      'anthropic-version': '2023-06-01',
      ...ANTHROPIC_BROWSER_HEADERS,
    },
    signal,
  });
  if (!response.ok) {
    throw new Error(`Anthropic model list request failed (${response.status}).`);
  }
  const payload: unknown = await response.json();
  const rawList = isRecord(payload) && Array.isArray(payload.data) ? payload.data : [];
  const parsed: DiscoveredModel[] = [];
  for (const item of rawList) {
    if (!isRecord(item) || typeof item.id !== 'string') continue;
    parsed.push({
      id: item.id,
      label:
        typeof item.display_name === 'string' && item.display_name.trim()
          ? item.display_name
          : item.id,
    });
  }
  return dedupeAndSortModels(parsed);
}
