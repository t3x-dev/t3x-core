// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProvidersSettingsPanel } from '@/components/settings/ProvidersSettingsPanel';

const {
  mockUseProviderCommands,
  mockFetchProviders,
  mockFetchProviderRoles,
  mockFetchLocalProviderStatus,
} = vi.hoisted(() => ({
  mockUseProviderCommands: vi.fn(),
  mockFetchProviders: vi.fn(),
  mockFetchProviderRoles: vi.fn(),
  mockFetchLocalProviderStatus: vi.fn(),
}));

vi.mock('@/hooks/providers/useProviderCommands', () => ({
  useProviderCommands: mockUseProviderCommands,
}));

vi.mock('@/queries/providers', () => ({
  fetchProjectProviderConfig: vi.fn(),
  fetchProviders: mockFetchProviders,
  fetchProviderRoles: mockFetchProviderRoles,
}));

vi.mock('@/queries/providerStatus', () => ({
  fetchLocalProviderStatus: mockFetchLocalProviderStatus,
}));

vi.mock('@/components/settings/ProviderCredentialDialog', () => ({
  ProviderCredentialDialog: () => null,
}));

function status(
  provider: 'anthropic' | 'openai' | 'google',
  overrides: Partial<Record<string, unknown>> = {}
) {
  return {
    provider,
    configured: true,
    default_model: null,
    last_test_status: null,
    last_tested_at: null,
    last_test_error: null,
    api_key_source: 'database',
    api_key_preview: '…abcd',
    stored: false,
    ...overrides,
  };
}

describe('ProvidersSettingsPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mockUseProviderCommands.mockReturnValue({
      removeLocalProviderCredential: vi.fn(),
      runProviderConnectionTest: vi.fn(),
      saveLocalProviderCredential: vi.fn(),
      saveProviderRoles: vi.fn(),
    });

    mockFetchProviders.mockResolvedValue([
      {
        id: 'anthropic',
        name: 'Anthropic Claude',
        role: 'generation',
        configured: true,
        default_model: 'claude-sonnet-4-6',
        required_env_keys: ['ANTHROPIC_API_KEY'],
        available_models: ['claude-sonnet-4-6'],
      },
      {
        id: 'openai',
        name: 'OpenAI',
        role: 'generation',
        configured: true,
        default_model: null,
        required_env_keys: ['OPENAI_API_KEY'],
        available_models: ['gpt-5.4'],
      },
      {
        id: 'google-ai',
        name: 'Google AI (Gemini)',
        role: 'generation',
        configured: false,
        default_model: null,
        required_env_keys: ['GOOGLE_AI_STUDIO_KEY'],
        available_models: ['gemini-2.5-pro'],
      },
      {
        id: 'google-ai-embedding',
        name: 'Google AI Embedding',
        role: 'embedding',
        configured: true,
        default_model: 'gemini-embedding-001',
        required_env_keys: ['GOOGLE_AI_STUDIO_KEY'],
        available_models: ['gemini-embedding-001'],
      },
    ]);
    mockFetchProviderRoles.mockResolvedValue([]);

    // Per-provider status matches the "env > file > none" resolution the API
    // exposes. The panel fetches these three in parallel on mount.
    mockFetchLocalProviderStatus.mockImplementation(async (provider: string) => {
      if (provider === 'anthropic') {
        return status('anthropic', { api_key_source: 'environment', api_key_preview: '…JnYA' });
      }
      if (provider === 'openai') {
        return status('openai', {
          api_key_source: 'environment',
          api_key_preview: '…XfPq',
          stored: true,
        });
      }
      if (provider === 'google') {
        return status('google', {
          configured: false,
          api_key_source: 'none',
          api_key_preview: null,
        });
      }
      return null;
    });
  });

  it('lists each AI service once, with the end of its key', async () => {
    render(<ProvidersSettingsPanel />);
    const list = within(await screen.findByRole('list', { name: 'Server AI keys' }));
    expect(list.getAllByRole('listitem')).toHaveLength(3);
    expect(list.getByText('Ends in JnYA')).toHaveAttribute('title', 'From the server settings');
    expect(list.getByText('Ends in XfPq')).toBeVisible();
    expect(list.getAllByText('Key saved')).toHaveLength(2);
    expect(list.getByRole('button', { name: 'Add a key for Google' })).toBeVisible();
    expect(list.queryByText('Google AI Embedding')).toBeNull();
  });

  it('tests one key from its menu and says why it does not work', async () => {
    const runProviderConnectionTest = vi
      .fn()
      .mockResolvedValue({ ok: false, error: 'fetch failed' });
    mockUseProviderCommands.mockReturnValue({ runProviderConnectionTest });
    render(<ProvidersSettingsPanel />);
    fireEvent.keyDown(await screen.findByRole('button', { name: 'Manage OpenAI' }), {
      key: 'Enter',
    });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Test' }));
    expect(await screen.findByText('Not working')).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent('Could not reach the model provider.');
    expect(runProviderConnectionTest).toHaveBeenCalledWith('openai');
  });
});
