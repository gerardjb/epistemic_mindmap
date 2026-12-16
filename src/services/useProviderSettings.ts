import { useCallback, useMemo, useState } from 'react';
import {
  PROVIDER_CATALOG,
  PROVIDER_LIST,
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

export { PROVIDER_CATALOG, PROVIDER_LIST, type ProviderCatalogEntry };

export function useProviderSettings() {
  const [settings, setSettings] = useState<ProviderSettings>(() => getProviderSettings());
  const [configuredKeys, setConfiguredKeys] = useState<Record<LiveProviderId, boolean>>(() =>
    listConfiguredByokProviders(),
  );

  const setActiveProvider = useCallback((providerId: ProviderId) => {
    setSettings((prev) => {
      const next = saveProviderSettings({
        ...prev,
        activeProvider: providerId,
      });
      return next;
    });
  }, []);

  const setModelForProvider = useCallback((providerId: ProviderId, modelId: string) => {
    const trimmed = modelId.trim();
    if (!trimmed) return;
    setSettings((prev) => {
      const next = saveProviderSettings({
        ...prev,
        models: {
          ...prev.models,
          [providerId]: trimmed,
        },
      });
      return next;
    });
  }, []);

  const saveApiKey = useCallback((providerId: LiveProviderId, apiKey: string) => {
    setByokApiKey(providerId, apiKey);
    setConfiguredKeys(listConfiguredByokProviders());
  }, []);

  const removeApiKey = useCallback((providerId: LiveProviderId) => {
    clearByokApiKey(providerId);
    setConfiguredKeys(listConfiguredByokProviders());
  }, []);

  const clearAllKeys = useCallback(() => {
    clearAllByokApiKeys();
    setConfiguredKeys(listConfiguredByokProviders());
  }, []);

  const getApiKey = useCallback((providerId: ProviderId): string | null => {
    return getByokApiKey(providerId);
  }, []);

  const activeProviderMeta = useMemo<ProviderCatalogEntry>(
    () => PROVIDER_CATALOG[settings.activeProvider],
    [settings.activeProvider],
  );

  const activeModelId = settings.models[settings.activeProvider];
  const hasActiveApiKey =
    settings.activeProvider === 'mock' ? true : configuredKeys[settings.activeProvider];

  return {
    settings,
    configuredKeys,
    activeProvider: settings.activeProvider,
    activeProviderMeta,
    activeModelId,
    hasActiveApiKey,
    setActiveProvider,
    setModelForProvider,
    saveApiKey,
    removeApiKey,
    clearAllKeys,
    getApiKey,
  };
}
