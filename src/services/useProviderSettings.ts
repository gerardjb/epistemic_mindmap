import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  PROVIDER_CATALOG,
  PROVIDER_LIST,
  fetchAvailableModels,
  resolveModelForTask,
  resolveTierModelsForProvider,
  type DiscoveredModel,
  type ProviderCatalogEntry,
  type ResolvedTaskModel,
  type TierModelMap,
} from '../agents';
import type {
  AgentTaskRole,
  LiveProviderId,
  ModelRoutingMode,
  ProviderId,
  ProviderSettings,
} from '../schema';
import {
  clearAllByokApiKeys,
  clearByokApiKey,
  getByokApiKey,
  getProviderSettings,
  listConfiguredByokProviders,
  saveProviderSettings,
  setByokApiKey,
} from '../storage';

export {
  PROVIDER_CATALOG,
  PROVIDER_LIST,
  type DiscoveredModel,
  type ProviderCatalogEntry,
  type ResolvedTaskModel,
  type TierModelMap,
};

const DISCOVERED_MODELS_CACHE_KEY = 'epistemic-atlas:discovered-models:v1';

function readCachedDiscoveredModels(): Partial<Record<ProviderId, DiscoveredModel[]>> {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return {};
    const raw = window.localStorage.getItem(DISCOVERED_MODELS_CACHE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    return parsed as Partial<Record<ProviderId, DiscoveredModel[]>>;
  } catch {
    return {};
  }
}

function writeCachedDiscoveredModels(
  cache: Partial<Record<ProviderId, DiscoveredModel[]>>,
): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(DISCOVERED_MODELS_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function useProviderSettings() {
  const [settings, setSettings] = useState<ProviderSettings>(() => getProviderSettings());
  const [configuredKeys, setConfiguredKeys] = useState<Record<LiveProviderId, boolean>>(() =>
    listConfiguredByokProviders(),
  );
  const [discoveredModelsByProvider, setDiscoveredModelsByProvider] = useState<
    Partial<Record<ProviderId, DiscoveredModel[]>>
  >(() => readCachedDiscoveredModels());
  const [isLoadingModels, setIsLoadingModels] = useState<boolean>(false);
  const [modelDiscoveryError, setModelDiscoveryError] = useState<string | null>(null);
  const autoDiscoveredRef = useRef<Set<string>>(new Set());

  const setActiveProvider = useCallback((providerId: ProviderId) => {
    setModelDiscoveryError(null);
    setSettings((prev) =>
      saveProviderSettings({
        ...prev,
        activeProvider: providerId,
      }),
    );
  }, []);

  const setRoutingMode = useCallback((routingMode: ModelRoutingMode) => {
    setSettings((prev) =>
      saveProviderSettings({
        ...prev,
        routingMode,
      }),
    );
  }, []);

  const setModelForProvider = useCallback((providerId: ProviderId, modelId: string) => {
    const trimmed = modelId.trim();
    if (!trimmed) return;
    setSettings((prev) =>
      saveProviderSettings({
        ...prev,
        models: {
          ...prev.models,
          [providerId]: trimmed,
        },
      }),
    );
  }, []);

  const refreshAvailableModels = useCallback(
    async (providerId: ProviderId, overrideApiKey?: string | null) => {
      setIsLoadingModels(true);
      setModelDiscoveryError(null);
      try {
        const keyToUse =
          overrideApiKey !== undefined ? overrideApiKey : getByokApiKey(providerId);
        const models = await fetchAvailableModels({
          providerId,
          apiKey: keyToUse,
        });
        setDiscoveredModelsByProvider((prev) => {
          const next = { ...prev, [providerId]: models };
          writeCachedDiscoveredModels(next);
          return next;
        });
        return models;
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Failed to fetch available models.';
        setModelDiscoveryError(message);
        return [];
      } finally {
        setIsLoadingModels(false);
      }
    },
    [],
  );

  const saveApiKey = useCallback(
    (providerId: LiveProviderId, apiKey: string) => {
      setByokApiKey(providerId, apiKey);
      setConfiguredKeys(listConfiguredByokProviders());
      // Silently refresh Google's live model catalog so Auto Routing matches the exact
      // slugs enabled on this key (`gemini-helium`, `gemini-4-hydrogen`, `gemini-decision-2`, etc.).
      if (providerId === 'google' && apiKey.trim()) {
        void refreshAvailableModels('google', apiKey);
      }
    },
    [refreshAvailableModels],
  );

  const removeApiKey = useCallback((providerId: LiveProviderId) => {
    clearByokApiKey(providerId);
    setConfiguredKeys(listConfiguredByokProviders());
    setDiscoveredModelsByProvider((prev) => {
      const next = { ...prev };
      delete next[providerId];
      writeCachedDiscoveredModels(next);
      return next;
    });
  }, []);

  const clearAllKeys = useCallback(() => {
    clearAllByokApiKeys();
    setConfiguredKeys(listConfiguredByokProviders());
    setDiscoveredModelsByProvider({});
    writeCachedDiscoveredModels({});
  }, []);

  const getApiKey = useCallback((providerId: ProviderId): string | null => {
    return getByokApiKey(providerId);
  }, []);

  // Automatically discover Google models once when a Google key is active and no cached list exists
  useEffect(() => {
    const provider = settings.activeProvider;
    if (provider !== 'google') return;
    if (!configuredKeys.google) return;
    const cached = discoveredModelsByProvider.google;
    if (cached && cached.length > 0) return;
    if (autoDiscoveredRef.current.has('google')) return;
    autoDiscoveredRef.current.add('google');
    void refreshAvailableModels('google');
  }, [
    configuredKeys.google,
    discoveredModelsByProvider.google,
    refreshAvailableModels,
    settings.activeProvider,
  ]);

  const activeProviderMeta = useMemo<ProviderCatalogEntry>(
    () => PROVIDER_CATALOG[settings.activeProvider],
    [settings.activeProvider],
  );

  const discoveredModels = useMemo(
    () => discoveredModelsByProvider[settings.activeProvider] ?? [],
    [discoveredModelsByProvider, settings.activeProvider],
  );

  const discoveredModelIds = useMemo(
    () => discoveredModels.map((m) => m.id),
    [discoveredModels],
  );

  const resolvedTiers = useMemo<TierModelMap>(
    () => resolveTierModelsForProvider(settings.activeProvider, discoveredModelIds),
    [discoveredModelIds, settings.activeProvider],
  );

  const resolveTaskModel = useCallback(
    (taskRole: AgentTaskRole): ResolvedTaskModel =>
      resolveModelForTask({
        providerId: settings.activeProvider,
        taskRole,
        routingMode: settings.routingMode,
        manualModelId: settings.models[settings.activeProvider],
        discoveredModelIds,
      }),
    [discoveredModelIds, settings.activeProvider, settings.models, settings.routingMode],
  );

  const activeModelId = useMemo(() => {
    if (settings.routingMode === 'manual') {
      return settings.models[settings.activeProvider];
    }
    return resolvedTiers.balanced;
  }, [resolvedTiers.balanced, settings.activeProvider, settings.models, settings.routingMode]);

  const hasActiveApiKey =
    settings.activeProvider === 'mock' ? true : configuredKeys[settings.activeProvider];

  return {
    settings,
    configuredKeys,
    activeProvider: settings.activeProvider,
    activeProviderMeta,
    routingMode: settings.routingMode,
    resolvedTiers,
    resolveTaskModel,
    activeModelId,
    hasActiveApiKey,
    discoveredModels,
    isLoadingModels,
    modelDiscoveryError,
    setActiveProvider,
    setRoutingMode,
    setModelForProvider,
    saveApiKey,
    removeApiKey,
    clearAllKeys,
    getApiKey,
    refreshAvailableModels,
  };
}
