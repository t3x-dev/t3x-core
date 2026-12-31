import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuthMe } from '@/hooks/shared/useAuthMe';
import { useChatModelPreferencesStore } from '@/store/chatModelPreferencesStore';
import { resolveAvailableModelSelection, useAvailableModels } from './useAvailableModels';

interface UseChatModelSelectionParams {
  initialProvider?: string | null;
  initialModel?: string | null;
}

export function useChatModelSelection({
  initialProvider = null,
  initialModel = null,
}: UseChatModelSelectionParams) {
  const authDisabled = process.env.NEXT_PUBLIC_AUTH_DISABLED?.toLowerCase() === 'true';
  const { loadAuthMe } = useAuthMe();
  const {
    providers,
    loading: modelsLoading,
    hasConfiguredGenerationProvider,
    defaultProvider,
    defaultModel,
    availabilityError,
    refresh,
  } = useAvailableModels();
  const sessionProvider = useChatModelPreferencesStore((s) => s.selectedProvider);
  const sessionModel = useChatModelPreferencesStore((s) => s.selectedModel);
  const setSelection = useChatModelPreferencesStore((s) => s.setSelection);
  const clearSelection = useChatModelPreferencesStore((s) => s.clearSelection);
  const [userDefaultProvider, setUserDefaultProvider] = useState<string | null>(null);
  const [userDefaultModel, setUserDefaultModel] = useState<string | null>(null);
  const [userPreferenceLoading, setUserPreferenceLoading] = useState<boolean>(!authDisabled);

  useEffect(() => {
    if (authDisabled) {
      setUserDefaultProvider(null);
      setUserDefaultModel(null);
      setUserPreferenceLoading(false);
      return;
    }

    let cancelled = false;
    setUserPreferenceLoading(true);

    loadAuthMe()
      .then((user) => {
        if (cancelled) return;
        setUserDefaultProvider(user.default_provider ?? null);
        setUserDefaultModel(user.default_model ?? null);
      })
      .catch(() => {
        if (cancelled) return;
        setUserDefaultProvider(null);
        setUserDefaultModel(null);
      })
      .finally(() => {
        if (!cancelled) setUserPreferenceLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [authDisabled, loadAuthMe]);

  const candidateProvider = initialProvider ?? sessionProvider;
  const candidateModel = initialModel ?? sessionModel;
  // A saved default can name a provider that this plan or server does not offer.
  const ownDefault =
    !userDefaultProvider || providers.some((provider) => provider.name === userDefaultProvider);
  const fallbackProvider = (ownDefault && userDefaultProvider) || defaultProvider;
  const fallbackModel = (ownDefault && userDefaultModel) || defaultModel;

  const resolvedSelection = useMemo(() => {
    if (modelsLoading || userPreferenceLoading) {
      return { provider: null, model: null };
    }

    return resolveAvailableModelSelection(
      providers,
      candidateProvider,
      candidateModel,
      fallbackProvider,
      fallbackModel
    );
  }, [
    candidateModel,
    candidateProvider,
    fallbackModel,
    fallbackProvider,
    modelsLoading,
    providers,
    userPreferenceLoading,
  ]);

  useEffect(() => {
    // Only an explicit route selection may replace a saved choice. Automatic
    // defaults and temporary fallbacks should follow the live catalog.
    if (!initialProvider && !initialModel) return;
    if (!resolvedSelection.provider || !resolvedSelection.model) return;
    if (initialProvider && initialProvider !== resolvedSelection.provider) return;
    if (initialModel && initialModel !== resolvedSelection.model) return;
    if (
      sessionProvider === resolvedSelection.provider &&
      sessionModel === resolvedSelection.model
    ) {
      return;
    }

    setSelection(resolvedSelection.provider, resolvedSelection.model);
  }, [
    initialModel,
    initialProvider,
    resolvedSelection.model,
    resolvedSelection.provider,
    sessionModel,
    sessionProvider,
    setSelection,
  ]);

  const handleModelChange = useCallback(
    (provider: string, model: string) => {
      setSelection(provider, model);
    },
    [setSelection]
  );

  return {
    providers,
    loading: modelsLoading || userPreferenceLoading,
    hasConfiguredGenerationProvider,
    defaultProvider: fallbackProvider,
    defaultModel: fallbackModel,
    availabilityError,
    refresh,
    selectedProvider: resolvedSelection.provider,
    selectedModel: resolvedSelection.model,
    handleModelChange,
    handleModelReset: clearSelection,
    isSelectionReady: Boolean(
      !modelsLoading &&
        !userPreferenceLoading &&
        resolvedSelection.provider &&
        resolvedSelection.model
    ),
  };
}
