// @vitest-environment jsdom

import '@testing-library/jest-dom';
import {
  type DeploymentCapabilities,
  SELF_HOSTED_DEPLOYMENT_CAPABILITIES,
  UNAVAILABLE_DEPLOYMENT_CAPABILITIES,
} from '@t3x-dev/api-client';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DeploymentCapabilitiesProvider } from '@/components/deployment/DeploymentCapabilitiesProvider';
import { ProviderSettingsCapabilityGate } from '@/components/settings/ProviderSettingsCapabilityGate';

vi.mock('@/infrastructure/auth', () => ({ getAuthCapabilities: async () => ({ operator: true }) }));

vi.mock('@/components/settings/ModelAccessSettingsPanel', () => ({
  ModelAccessSettingsPanel: ({ title }: { title: string }) => <div>{title}</div>,
}));
vi.mock('@/components/settings/ProvidersSettingsPanel', () => ({
  ProvidersSettingsPanel: () => <div>Local provider credential controls</div>,
}));

const MANAGED_CAPABILITIES: DeploymentCapabilities = {
  ...SELF_HOSTED_DEPLOYMENT_CAPABILITIES,
  deployment_mode: 'managed',
  provider_credentials: { administration: 'disabled' },
  inference: { mode: 'managed' },
  identity: {
    ...SELF_HOSTED_DEPLOYMENT_CAPABILITIES.identity,
    mode: 'managed',
    auth_operations: ['sign_in', 'sign_out'],
  },
  usage: { mode: 'credits' },
  ui_extensions: { account: true, billing: true },
};

function renderGate(capabilities: DeploymentCapabilities) {
  return render(
    <DeploymentCapabilitiesProvider initialCapabilities={capabilities}>
      <ProviderSettingsCapabilityGate />
    </DeploymentCapabilitiesProvider>
  );
}

describe('ProviderSettingsCapabilityGate', () => {
  it('renders local credential controls only for self-hosted operators', async () => {
    renderGate(SELF_HOSTED_DEPLOYMENT_CAPABILITIES);

    expect(await screen.findByText('Local provider credential controls')).toBeInTheDocument();
    expect(screen.getByText('Models for everyone')).toBeInTheDocument();
  });

  it('renders an explanation for a hosted server on direct navigation', () => {
    renderGate(MANAGED_CAPABILITIES);

    expect(screen.getByText('T3X takes care of the AI keys here.')).toBeInTheDocument();
    expect(screen.queryByText('Local provider credential controls')).not.toBeInTheDocument();
  });

  it('fails closed when deployment capabilities are unavailable', () => {
    renderGate(UNAVAILABLE_DEPLOYMENT_CAPABILITIES);

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Could not check if you may change the AI keys.'
    );
    expect(screen.queryByText('Local provider credential controls')).not.toBeInTheDocument();
  });
});
