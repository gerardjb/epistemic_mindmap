import { useCallback, useMemo, useState } from 'react';
import {
  PROVIDER_CATALOG,
  PROVIDER_LIST,
  fetchAvailableModels,
  type DiscoveredModel,
  type ProviderCatalogEntry,
} from '../agents';
import type { LiveProviderId, ProviderId, ProviderSettings } from '../schema';
import {
  clearAllByokApiKeys,
  clearByokApiKey,
  getByokApiKey,
  getProviderSettings,
  listConfiguredByokProviders,
  saveProviderSettings,
  setByokApiKey,
} from '../storage';

export { PROVIDER_CATALOG, PROVIDER_LIST, type DiscoveredModel, type ProviderCatalogEntry };

export function useProviderSettings() {
  const [settings, setSettings] = useState<ProviderSettings>(() => getProviderSettings());
  const [configuredKeys, setConfiguredKeys] = useState<Record<LiveProviderId, boolean>>(() =>
    listConfiguredByokProviders(),
  );
  const [discoveredModelsByProvider, setDiscoveredModelsByProvider] = useState<
    Partial<Record<ProviderId, DiscoveredModel[]>>
  >({});
  const [isLoadingModels, setIsLoadingModels] = useState<boolean>(false);
  const [modelDiscoveryError, setModelDiscoveryError] = useState<string | null>(null);

  const setActiveProvider = useCallback((providerId: ProviderId) => {
    setModelDiscoveryError(null);
    setSettings((prev) =>
      saveProviderSettings({
        ...prev,
        activeProvider: providerId,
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

  const saveApiKey = useCallback((providerId: LiveProviderId, apiKey: string) => {
    setByokApiKey(providerId, apiKey);
    setConfiguredKeys(listConfiguredByokProviders());
  }, []);

  const removeApiKey = useCallback((providerId: LiveProviderId) => {
    clearByokApiKey(providerId);
    setConfiguredKeys(listConfiguredByokProviders());
    setDiscoveredModelsByProvider((prev) => {
      const next = { ...prev };
      delete next[providerId];
      return next;
    });
  }, []);

  const clearAllKeys = useCallback(() => {
    clearAllByokApiKeys();
    setConfiguredKeys(listConfiguredByokProviders());
    setDiscoveredModelsByProvider({});
  }, []);

  const getApiKey = useCallback((providerId: ProviderId): string | null => {
    return getByokApiKey(providerId);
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
        setDiscoveredModelsByProvider((prev) => ({
          ...prev,
          [providerId]: models,
        }));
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

  const activeProviderMeta = useMemo<ProviderCatalogEntry>(
    () => PROVIDER_CATALOG[settings.activeProvider],
    [settings.activeProvider],
  );

  const activeModelId = settings.models[settings.activeProvider];
  const hasActiveApiKey =
    settings.activeProvider === 'mock' ? true : configuredKeys[settings.activeProvider];
  const discoveredModels = discoveredModelsByProvider[settings.activeProvider] ?? [];

  return {
    settings,
    configuredKeys,
    activeProvider: settings.activeProvider,
    activeProviderMeta,
    activeModelId,
    hasActiveApiKey,
    discoveredModels,
    isLoadingModels,
    modelDiscoveryError,
    setActiveProvider,
    setModelForProvider,
    saveApiKey,
    removeApiKey,
    clearAllKeys,
    getApiKey,
    refreshAvailableModels,
  };
}
