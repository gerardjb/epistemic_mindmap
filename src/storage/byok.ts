import {
  DEFAULT_PROVIDER_MODELS,
  LiveProviderIdSchema,
  ProviderSettingsSchema,
  type LiveProviderId,
  type ProviderId,
  type ProviderSettings,
} from '../schema';

export const BYOK_KEYS_STORAGE_KEY = 'epistemic-atlas:byok-keys:v1';
export const PROVIDER_SETTINGS_STORAGE_KEY = 'epistemic-atlas:provider-settings:v1';

type StoredKeyMap = Partial<Record<LiveProviderId, string>>;

function getStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return null;
    }
    return window.localStorage;
  } catch {
    return null;
  }
}

function readKeyMap(): StoredKeyMap {
  const storage = getStorage();
  if (!storage) return {};

  try {
    const raw = storage.getItem(BYOK_KEYS_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {};
    }

    const result: StoredKeyMap = {};
    for (const [provider, value] of Object.entries(parsed)) {
      const validProvider = LiveProviderIdSchema.safeParse(provider);
      if (validProvider.success && typeof value === 'string' && value.trim().length > 0) {
        result[validProvider.data] = value.trim();
      }
    }
    return result;
  } catch {
    return {};
  }
}

function writeKeyMap(map: StoredKeyMap): void {
  const storage = getStorage();
  if (!storage) return;

  try {
    const entries = Object.entries(map).filter(
      ([, value]) => typeof value === 'string' && value.trim().length > 0,
    );
    if (entries.length === 0) {
      storage.removeItem(BYOK_KEYS_STORAGE_KEY);
    } else {
      storage.setItem(BYOK_KEYS_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
    }
  } catch {
    // Ignore storage errors in restricted browser contexts
  }
}

/**
 * Retrieves a BYOK API key exclusively from `localStorage`.
 * Returns `null` for `mock` or when no key has been saved.
 */
export function getByokApiKey(provider: ProviderId): string | null {
  if (provider === 'mock') return null;
  const map = readKeyMap();
  return map[provider] ?? null;
}

export function setByokApiKey(provider: LiveProviderId, apiKey: string): void {
  const map = readKeyMap();
  const trimmed = apiKey.trim();
  if (trimmed.length === 0) {
    delete map[provider];
  } else {
    map[provider] = trimmed;
  }
  writeKeyMap(map);
}

export function clearByokApiKey(provider: LiveProviderId): void {
  const map = readKeyMap();
  delete map[provider];
  writeKeyMap(map);
}

export function clearAllByokApiKeys(): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(BYOK_KEYS_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function listConfiguredByokProviders(): Record<LiveProviderId, boolean> {
  const map = readKeyMap();
  return {
    google: Boolean(map.google),
    openrouter: Boolean(map.openrouter),
    openai: Boolean(map.openai),
    anthropic: Boolean(map.anthropic),
  };
}

export function getProviderSettings(): ProviderSettings {
  const storage = getStorage();
  if (!storage) {
    return ProviderSettingsSchema.parse({
      activeProvider: 'mock',
      models: { ...DEFAULT_PROVIDER_MODELS },
    });
  }

  try {
    const raw = storage.getItem(PROVIDER_SETTINGS_STORAGE_KEY);
    if (!raw) {
      return ProviderSettingsSchema.parse({
        activeProvider: 'mock',
        models: { ...DEFAULT_PROVIDER_MODELS },
      });
    }
    const parsed: unknown = JSON.parse(raw);
    return ProviderSettingsSchema.parse(parsed);
  } catch {
    return ProviderSettingsSchema.parse({
      activeProvider: 'mock',
      models: { ...DEFAULT_PROVIDER_MODELS },
    });
  }
}

export function saveProviderSettings(settings: ProviderSettings): ProviderSettings {
  const parsed = ProviderSettingsSchema.parse(settings);
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(PROVIDER_SETTINGS_STORAGE_KEY, JSON.stringify(parsed));
    } catch {
      // Ignore
    }
  }
  return parsed;
}
