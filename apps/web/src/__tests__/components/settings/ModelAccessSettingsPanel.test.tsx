// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ModelAccessSettingsPanel } from '@/components/settings/ModelAccessSettingsPanel';

const mocks = vi.hoisted(() => ({
  runTest: vi.fn(),
  settings: {
    config: {
      default_model: 'gpt-5.4',
      enabled_models: ['gpt-6.3-astra', 'gpt-5.4', 'claude-sonnet-4-6'],
      task_defaults: {
        compose: { fallback_model: null, primary_model: 'gpt-5.4' },
        extraction: { fallback_model: null, primary_model: 'gpt-5.4' },
        validation: { fallback_model: null, primary_model: 'gpt-5.4' },
      },
    },
    error: null,
    loading: false,
    providers: [
      {
        available_models: ['gpt-6.3-astra', 'gpt-5.4'],
        configured: true,
        default_model: 'gpt-5.4',
        id: 'openai',
        name: 'OpenAI',
        required_env_keys: ['OPENAI_API_KEY'],
        role: 'generation',
      },
      {
        available_models: ['claude-sonnet-4-6'],
        configured: true,
        default_model: 'claude-sonnet-4-6',
        id: 'anthropic',
        name: 'Anthropic',
        required_env_keys: ['ANTHROPIC_API_KEY'],
        role: 'generation',
      },
    ],
    retry: vi.fn(),
    save: vi.fn(),
    saving: false,
  },
}));

vi.mock('@/hooks/providers/useModelAccessSettings', () => ({
  useModelAccessSettings: () => mocks.settings,
}));

vi.mock('@/commands/providers', () => ({
  runProviderConnectionTest: (...args: unknown[]) => mocks.runTest(...args),
}));

describe('ModelAccessSettingsPanel', () => {
  beforeEach(() => {
    mocks.runTest.mockReset();
    mocks.runTest.mockResolvedValue({ latency_ms: 42, ok: true });
  });

  async function choose(model: string, item: string) {
    fireEvent.keyDown(screen.getByRole('button', { name: `Manage ${model}` }), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: item }));
  }

  it('shows one test result on every model of the same provider', async () => {
    render(<ModelAccessSettingsPanel title="Models" main />);
    // The default stands first and stays on.
    expect(screen.getAllByRole('switch')[0]).toHaveAccessibleName('GPT-5.4');
    expect(screen.getByRole('switch', { name: 'GPT-5.4' })).toBeDisabled();
    await choose('GPT-6.3 Astra', 'Test connection');
    expect(await screen.findAllByText('Working')).toHaveLength(2);
    expect(mocks.runTest).toHaveBeenCalledOnce();
    expect(mocks.runTest).toHaveBeenCalledWith('openai');
  });

  it('turning a model off also takes it out of the tasks that used it', async () => {
    render(<ModelAccessSettingsPanel title="Models" main />);
    fireEvent.click(screen.getByRole('switch', { name: 'Claude Sonnet' }));
    await waitFor(() =>
      expect(mocks.settings.save).toHaveBeenCalledWith({
        ...mocks.settings.config,
        enabled_models: ['gpt-6.3-astra', 'gpt-5.4'],
      })
    );
  });

  it('chooses the model for one task', async () => {
    render(<ModelAccessSettingsPanel title="Models" main />);
    fireEvent.click(screen.getByRole('button', { name: 'Change model for checking' }));
    fireEvent.change(await screen.findByLabelText('If it fails'), {
      target: { value: 'claude-sonnet-4-6' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(mocks.settings.save).toHaveBeenLastCalledWith(
        expect.objectContaining({
          task_defaults: expect.objectContaining({
            validation: { primary_model: 'gpt-5.4', fallback_model: 'claude-sonnet-4-6' },
          }),
        })
      )
    );
  });

  it('tests every enabled provider from the section action', async () => {
    render(<ModelAccessSettingsPanel title="Models" main />);

    fireEvent.click(screen.getByRole('button', { name: 'Test connections' }));

    await waitFor(() => {
      expect(mocks.runTest).toHaveBeenCalledWith('openai');
      expect(mocks.runTest).toHaveBeenCalledWith('anthropic');
      expect(mocks.runTest).toHaveBeenCalledTimes(2);
    });
  });

  it('says in words what to do when the provider cannot be reached', async () => {
    mocks.runTest.mockResolvedValue({ error: 'fetch failed', ok: false });
    render(<ModelAccessSettingsPanel title="Models" main />);
    await choose('GPT-5.4', 'Test connection');
    expect(await screen.findAllByText('Not working')).toHaveLength(2);
    expect(screen.getByRole('alert')).toHaveTextContent('Could not reach the model provider.');
  });
});
