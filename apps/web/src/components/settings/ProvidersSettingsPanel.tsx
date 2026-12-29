'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ProviderCredentialDialog } from '@/components/settings/ProviderCredentialDialog';
import { formatUserFacingError } from '@/domain/format/errors';
import { useProviderCommands } from '@/hooks/providers/useProviderCommands';
import { useProvidersSettingsData } from '@/hooks/providers/useProvidersSettingsData';
import {
  GENERATION_PROVIDER_ORDER,
  type LocalProviderCredentialInput,
  type LocalProviderId,
  type LocalProviderKeySource,
  type LocalProviderStatus,
  type ProviderInfo,
  type TestConnectionResult,
  toLocalProviderId,
} from '@/types/providers';
import { BrandMark } from './BrandMark';
import {
  IconTile,
  RowButton,
  RowMenu,
  SettingsGroup,
  SettingsList,
  SettingsNote,
  SettingsRow,
} from './SettingsList';

const SOURCE_LABEL: Record<LocalProviderKeySource, string> = {
  environment: 'From the server settings',
  database: 'Saved here',
  none: 'No key',
};

function displayName(provider: ProviderInfo): string {
  const local = toLocalProviderId(provider.id);
  if (local === 'google') return 'Google';
  return provider.name;
}

export function ProvidersSettingsPanel() {
  const { removeLocalProviderCredential, runProviderConnectionTest, saveLocalProviderCredential } =
    useProviderCommands();
  const { fetchProviderStatus, fetchProvidersWithRoles } = useProvidersSettingsData();
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [statuses, setStatuses] = useState<Record<LocalProviderId, LocalProviderStatus | null>>({
    anthropic: null,
    openai: null,
    google: null,
  });
  const [dialogProvider, setDialogProvider] = useState<{
    id: LocalProviderId;
    name: string;
    availableModels: string[];
  } | null>(null);
  const [dialogStatus, setDialogStatus] = useState<LocalProviderStatus | null>(null);
  const [dialogStatusLoading, setDialogStatusLoading] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const testRevision = useRef(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, TestConnectionResult | 'loading'>>(
    {}
  );

  const loadAll = useCallback(async () => {
    const [[data], anthropicStatus, openaiStatus, googleStatus] = await Promise.all([
      fetchProvidersWithRoles(),
      fetchProviderStatus('anthropic'),
      fetchProviderStatus('openai'),
      fetchProviderStatus('google'),
    ]);
    const generationOnly = GENERATION_PROVIDER_ORDER.map((id) =>
      data.find((p) => p.id === id && p.role === 'generation')
    ).filter((p): p is ProviderInfo => p !== undefined);
    return {
      providers: generationOnly,
      statuses: {
        anthropic: anthropicStatus,
        openai: openaiStatus,
        google: googleStatus,
      } as Record<LocalProviderId, LocalProviderStatus | null>,
    };
  }, [fetchProviderStatus, fetchProvidersWithRoles]);

  const loadProviders = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(null);
      testRevision.current += 1;
      setTestResults({});

      const { providers: nextProviders, statuses: nextStatuses } = await loadAll();
      setProviders(nextProviders);
      setStatuses(nextStatuses);
    } catch (err) {
      const message = formatUserFacingError(err, 'Failed to load providers.');
      setLoadError(message);
      setProviders([]);
    } finally {
      setLoading(false);
    }
  }, [loadAll]);

  const refreshProvidersSilently = useCallback(async () => {
    const { providers: nextProviders, statuses: nextStatuses } = await loadAll();
    setProviders(nextProviders);
    setStatuses(nextStatuses);
  }, [loadAll]);

  useEffect(() => {
    loadProviders();
  }, [loadProviders]);

  useEffect(() => {
    if (!dialogProvider) {
      setDialogStatus(null);
      setDialogStatusLoading(false);
      setDialogError(null);
      return;
    }

    let cancelled = false;
    setDialogStatusLoading(true);
    setDialogError(null);

    void fetchProviderStatus(dialogProvider.id)
      .then((status) => {
        if (cancelled) return;
        setDialogStatus(status);
      })
      .catch((err) => {
        if (cancelled) return;
        setDialogError(formatUserFacingError(err, 'Failed to load provider status.'));
      })
      .finally(() => {
        if (!cancelled) {
          setDialogStatusLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [dialogProvider, fetchProviderStatus]);

  const handleTest = async (providerId: string) => {
    const revision = testRevision.current;
    setTestResults((prev) => ({ ...prev, [providerId]: 'loading' }));
    try {
      const result = await runProviderConnectionTest(providerId);
      if (revision !== testRevision.current) return;
      setTestResults((prev) => ({ ...prev, [providerId]: result }));
    } catch (err) {
      if (revision !== testRevision.current) return;
      setTestResults((prev) => ({
        ...prev,
        [providerId]: { ok: false, error: formatUserFacingError(err, 'Connection test failed.') },
      }));
    }
  };

  const handleManageCredentials = (provider: ProviderInfo) => {
    const localProviderId = toLocalProviderId(provider.id);
    if (!localProviderId) return;

    setDialogStatus(null);
    setDialogError(null);
    setDialogProvider({
      id: localProviderId,
      name: displayName(provider),
      availableModels: provider.available_models ?? [],
    });
  };

  const handleDialogSave = async (input: LocalProviderCredentialInput) => {
    if (!dialogProvider) return;

    setDialogError(null);

    try {
      const status = await saveLocalProviderCredential(dialogProvider.id, input);
      setDialogStatus(status);
      testRevision.current += 1;
      window.dispatchEvent(new Event('t3x:provider-configuration-changed'));
      setNotice(
        status.stored
          ? 'Credentials saved. Run Test to verify the active connection.'
          : 'Database credential removed. Environment configuration still applies when present.'
      );
      setTestResults((prev) => {
        const next = { ...prev };
        for (const key of Object.keys(next)) {
          if (toLocalProviderId(key) === dialogProvider.id) delete next[key];
        }
        return next;
      });
      try {
        await refreshProvidersSilently();
      } catch {
        setLoadError(
          'Credentials were saved, but status refresh failed. Refresh to check the active configuration.'
        );
        setProviders([]);
      }
    } catch (err) {
      const message = formatUserFacingError(err, 'Failed to save provider credentials.');
      setDialogError(message);
      throw err;
    }
  };

  const handleDialogDelete = async () => {
    if (!dialogProvider) return;

    setDialogError(null);

    try {
      const status = await removeLocalProviderCredential(dialogProvider.id);
      setDialogStatus(status);
      testRevision.current += 1;
      window.dispatchEvent(new Event('t3x:provider-configuration-changed'));
      setNotice(
        status.stored
          ? 'Credentials saved. Run Test to verify the active connection.'
          : 'Database credential removed. Environment configuration still applies when present.'
      );
      setTestResults((prev) => {
        const next = { ...prev };
        for (const key of Object.keys(next)) {
          if (toLocalProviderId(key) === dialogProvider.id) delete next[key];
        }
        return next;
      });
      try {
        await refreshProvidersSilently();
      } catch {
        setLoadError(
          'Credential was removed, but status refresh failed. Refresh to check the active configuration.'
        );
        setProviders([]);
      }
    } catch (err) {
      const message = formatUserFacingError(err, 'Failed to remove provider credentials.');
      setDialogError(message);
      throw err;
    }
  };

  return (
    <SettingsGroup title="Server AI keys" main>
      {notice && <SettingsNote>{notice}</SettingsNote>}
      {loadError ? (
        <SettingsNote error retry={() => void loadProviders()}>
          {loadError}
        </SettingsNote>
      ) : loading ? (
        <SettingsNote>Loading</SettingsNote>
      ) : (
        <SettingsList label="Server AI keys">
          {providers.map((provider) => {
            const localId = toLocalProviderId(provider.id);
            const status = localId ? statuses[localId] : null;
            const source = status?.api_key_source ?? 'none';
            const test = testResults[provider.id];
            const result = test === 'loading' ? undefined : test;
            const name = displayName(provider);
            return (
              <SettingsRow
                key={provider.id}
                icon={
                  <IconTile>
                    <BrandMark name={name} />
                  </IconTile>
                }
                name={name}
                detail={
                  status?.api_key_preview
                    ? `Ends in ${status.api_key_preview.replace(/^\W+/, '')}`
                    : SOURCE_LABEL[source]
                }
                title={SOURCE_LABEL[source]}
                status={
                  test === 'loading'
                    ? 'Testing'
                    : result
                      ? result.ok
                        ? 'Working'
                        : 'Not working'
                      : source === 'none'
                        ? 'Off'
                        : 'Key saved'
                }
                tone={result ? (result.ok ? 'good' : 'bad') : undefined}
                action={
                  source === 'none' ? (
                    <RowButton
                      aria-label={`Add a key for ${name}`}
                      onClick={() => handleManageCredentials(provider)}
                    >
                      Add
                    </RowButton>
                  ) : (
                    <RowMenu
                      label={`Manage ${name}`}
                      disabled={test === 'loading'}
                      items={[
                        { label: 'Test', onSelect: () => void handleTest(provider.id) },
                        { label: 'Change key', onSelect: () => handleManageCredentials(provider) },
                      ]}
                    />
                  )
                }
              >
                {result && !result.ok && (
                  <p role="alert">
                    {formatUserFacingError(result.error, 'The test did not pass.')}
                  </p>
                )}
              </SettingsRow>
            );
          })}
        </SettingsList>
      )}

      {dialogProvider && (
        <ProviderCredentialDialog
          providerId={dialogProvider.id}
          providerName={dialogProvider.name}
          availableModels={dialogProvider.availableModels}
          error={dialogError}
          open={dialogProvider !== null}
          onOpenChange={(open) => {
            if (!open) {
              setDialogProvider(null);
            }
          }}
          onDelete={handleDialogDelete}
          onSave={handleDialogSave}
          status={
            dialogStatus
              ? {
                  configured: dialogStatus.stored,
                  defaultModel: dialogStatus.default_model,
                  lastTestStatus: dialogStatus.last_test_status,
                  lastTestError: dialogStatus.last_test_error,
                }
              : null
          }
          statusLoading={dialogStatusLoading}
        />
      )}
    </SettingsGroup>
  );
}
