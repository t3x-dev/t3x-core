// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { SELF_HOSTED_DEPLOYMENT_CAPABILITIES } from '@t3x-dev/api-client';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AiModelsSettings } from '@/components/settings/PersonalModelSettingsPanel';
import { getPersonalModelPreferences, updatePersonalModelPreferences } from '@/infrastructure/auth';
import { ApiError } from '@/infrastructure/core';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams({ returnTo: '/team/repo/workspaces' }),
}));
vi.mock('@/infrastructure/auth', () => ({
  getPersonalModelPreferences: vi.fn(),
  updatePersonalModelPreferences: vi.fn(),
}));
vi.mock('@/hooks/settings/useAccountUsage', () => ({ useAccountUsage: () => ({ data: null }) }));
vi.mock('@/components/settings/ModelAccessSettingsPanel', () => ({
  ModelAccessSettingsPanel: () => <p>Mock server models</p>,
}));
vi.mock('@/components/deployment/DeploymentCapabilitiesProvider', () => ({
  useDeploymentCapabilities: () => ({
    capabilities: SELF_HOSTED_DEPLOYMENT_CAPABILITIES,
    status: 'ready',
    canAdministerProviderCredentials: true,
  }),
}));

describe('personal model recovery', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.unstubAllEnvs();
  });

  const saved = {
    compose_default: 'gpt-5.4',
    fallback_model: null,
    quick_switcher: [
      { model: 'gpt-5-mini', visible: true, available: true },
      { model: 'gpt-5.4', visible: true, available: true },
    ],
  };

  it('saves each choice at once, and keeps the default on', async () => {
    vi.mocked(getPersonalModelPreferences).mockResolvedValue(saved);
    vi.mocked(updatePersonalModelPreferences).mockResolvedValue(saved);
    render(<AiModelsSettings />);
    const [first, second] = await screen.findAllByRole('switch');
    expect(first).toHaveAccessibleName('GPT-5.4');
    expect(first).toBeDisabled();
    fireEvent.click(second);
    await waitFor(() =>
      expect(updatePersonalModelPreferences).toHaveBeenCalledWith({
        compose_default: 'gpt-5.4',
        fallback_model: null,
        quick_switcher: [
          { model: 'gpt-5-mini', visible: false },
          { model: 'gpt-5.4', visible: true },
        ],
      })
    );
  });

  it('shows the models of the server when there are no accounts', () => {
    vi.stubEnv('NEXT_PUBLIC_AUTH_DISABLED', 'true');
    render(<AiModelsSettings />);
    expect(screen.getByText('Mock server models')).toBeVisible();
    expect(getPersonalModelPreferences).not.toHaveBeenCalled();
  });

  it('offers sign-in with the way back when the session has ended', async () => {
    vi.mocked(getPersonalModelPreferences).mockRejectedValue(
      new ApiError('UNAUTHORIZED', 'Session expired')
    );
    render(<AiModelsSettings />);
    const signIn = await screen.findByRole('link', { name: 'Sign in' });
    const href = new URL(signIn.getAttribute('href') ?? '', 'http://localhost');
    expect(href.searchParams.get('callbackUrl')).toBe(
      '/settings/providers?returnTo=%2Fteam%2Frepo%2Fworkspaces'
    );
  });

  it('can try again after a failure', async () => {
    vi.mocked(getPersonalModelPreferences)
      .mockRejectedValueOnce(new ApiError('TIMEOUT', 'Request timed out'))
      .mockResolvedValue(saved);
    render(<AiModelsSettings />);
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findAllByRole('switch')).toHaveLength(2);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
