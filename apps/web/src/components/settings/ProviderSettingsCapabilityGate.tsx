'use client';

import { useDeploymentCapabilities } from '@/components/deployment/DeploymentCapabilitiesProvider';
import { ModelAccessSettingsPanel } from './ModelAccessSettingsPanel';
import { ProvidersSettingsPanel } from './ProvidersSettingsPanel';
import { SettingsGroup, SettingsNote } from './SettingsList';

/** The AI keys of the whole server, only for the person who runs it. */
export function ProviderSettingsCapabilityGate() {
  const { capabilities, canAdministerProviderCredentials, status, administrationStatus, refresh } =
    useDeploymentCapabilities();
  const local = process.env.NEXT_PUBLIC_AUTH_DISABLED?.toLowerCase() === 'true';

  if (canAdministerProviderCredentials)
    return (
      <>
        <ProvidersSettingsPanel />
        {/* Without accounts, AI models already shows this list. */}
        {!local && <ModelAccessSettingsPanel title="Models for everyone" />}
      </>
    );

  const loading = status === 'loading' || administrationStatus === 'loading';
  const known =
    status === 'ready' &&
    administrationStatus === 'ready' &&
    capabilities.deployment_mode !== 'unavailable';
  return (
    <SettingsGroup title="Server AI keys" main>
      {loading ? (
        <SettingsNote>Loading</SettingsNote>
      ) : status === 'ready' && capabilities.inference.mode === 'managed' ? (
        <SettingsNote>T3X takes care of the AI keys here.</SettingsNote>
      ) : known ? (
        <SettingsNote>Only the person who runs this server can change its AI keys.</SettingsNote>
      ) : (
        <SettingsNote error retry={refresh}>
          Could not check if you may change the AI keys.
        </SettingsNote>
      )}
    </SettingsGroup>
  );
}
