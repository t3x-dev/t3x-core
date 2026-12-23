// @vitest-environment jsdom

import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatModelSelector } from '@/components/chat/ChatModelSelector';
import { GenerationModelSelector } from '@/components/generation/GenerationModelSelector';
import { useChatSessionStore } from '@/store/chatSessionStore';
import { useSettingsModalStore } from '@/store/settingsModalStore';

const useAvailableModelsMock = vi.fn();
const useDeploymentCapabilitiesMock = vi.fn();

vi.mock('@/hooks/shared/useAvailableModels', () => ({
  useAvailableModels: () => useAvailableModelsMock(),
}));

vi.mock('@/components/deployment/DeploymentCapabilitiesProvider', () => ({
  useDeploymentCapabilities: () => useDeploymentCapabilitiesMock(),
}));

describe('ChatModelSelector', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    act(() => {
      useSettingsModalStore.setState(useSettingsModalStore.getInitialState());
      useChatSessionStore.setState(useChatSessionStore.getInitialState());
    });
    useAvailableModelsMock.mockReturnValue({ providers: [] });
    useDeploymentCapabilitiesMock.mockReturnValue({ canAdministerProviderCredentials: false });
  });

  it('lets operators open model settings when no models are available', async () => {
    useDeploymentCapabilitiesMock.mockReturnValue({ canAdministerProviderCredentials: true });
    render(<ChatModelSelector conversationId={null} selectedModel="" onModelChange={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /No models available/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open provider settings' }));

    expect(useSettingsModalStore.getState().isOpen).toBe(true);
    expect(useSettingsModalStore.getState().activeTab).toBe('providers');
  });

  it('hides provider administration from non-operators', () => {
    render(<ChatModelSelector conversationId={null} selectedModel="" onModelChange={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /No models available/i }));

    expect(screen.queryByRole('button', { name: 'Open provider settings' })).toBeNull();
    expect(useSettingsModalStore.getState().isOpen).toBe(false);
  });

  it('uses the Cursor-style model pane with real configured options', async () => {
    const onModelChange = vi.fn();
    useDeploymentCapabilitiesMock.mockReturnValue({ canAdministerProviderCredentials: true });
    useAvailableModelsMock.mockReturnValue({
      defaultModel: 'gpt-5.4',
      defaultProvider: 'openai',
      providers: [
        {
          available: true,
          label: 'OpenAI',
          models: [
            {
              capabilities: ['thinking'],
              id: 'gpt-5.4',
              label: 'GPT 5.4',
              max_output_tokens: 8192,
            },
            {
              capabilities: [],
              id: 'gpt-5.4-mini',
              label: 'GPT 5.4 Mini',
              max_output_tokens: 4096,
            },
          ],
          name: 'openai',
        },
      ],
    });

    render(
      <ChatModelSelector
        conversationId={null}
        onModelChange={onModelChange}
        selectedModel="gpt-5.4"
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Select model: GPT 5.4/i }));
    expect(await screen.findByRole('region', { name: 'Model preferences' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Models' })).toBeTruthy();
    expect(
      (screen.getByRole('switch', { name: 'Fast responses' }) as HTMLButtonElement).disabled
    ).toBe(true);
    expect(screen.getByRole('button', { name: 'Open provider settings' }).textContent).toContain(
      'Add Models'
    );

    fireEvent.click(screen.getByRole('button', { name: /ProviderOpenAI/i }));
    expect(screen.getByRole('region', { name: 'Providers' })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'OpenAI' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'GPT 5.4 Mini' }));
    expect(onModelChange).toHaveBeenCalledWith('openai', 'gpt-5.4-mini');
  });

  it('lets Auto release a saved choice from a different provider', () => {
    const onModelChange = vi.fn();
    const onModelReset = vi.fn();
    useAvailableModelsMock.mockReturnValue({
      defaultProvider: 'openai',
      defaultModel: 'gpt-6.3-astra',
      providers: [
        {
          name: 'openai',
          label: 'OpenAI',
          models: [{ id: 'gpt-6.3-astra', label: 'GPT-6.3 Astra' }],
        },
        { name: 'google', label: 'Google', models: [{ id: 'gemini-2.5-pro', label: 'Gemini' }] },
      ],
    });
    render(
      <GenerationModelSelector
        selectedProvider="google"
        selectedModel="gemini-2.5-pro"
        onModelChange={onModelChange}
        onModelReset={onModelReset}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Select model: Gemini/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Auto' }));
    expect(onModelReset).toHaveBeenCalledOnce();
    expect(onModelChange).not.toHaveBeenCalled();
  });

  it('switches to the provider default even when Astra is not the first model', () => {
    const onModelChange = vi.fn();
    useAvailableModelsMock.mockReturnValue({
      defaultProvider: 'google',
      defaultModel: 'gemini-2.5-pro',
      providers: [
        {
          name: 'google',
          label: 'Google',
          available: true,
          models: [{ id: 'gemini-2.5-pro', label: 'Gemini' }],
        },
        {
          name: 'openai',
          label: 'OpenAI',
          available: true,
          default_model: 'gpt-6.3-astra',
          models: [
            { id: 'gpt-5.4', label: 'GPT-5.4' },
            { id: 'gpt-6.3-astra', label: 'GPT-6.3 Astra' },
          ],
        },
      ],
    });
    const { rerender } = render(
      <GenerationModelSelector
        selectedProvider="google"
        selectedModel="gemini-2.5-pro"
        onModelChange={onModelChange}
        supportsThinking
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Select model: Gemini/i }));
    fireEvent.click(screen.getByRole('button', { name: /ProviderGoogle/i }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'OpenAI' }));
    expect(onModelChange).toHaveBeenCalledWith('openai', 'gpt-6.3-astra');
    rerender(
      <GenerationModelSelector
        selectedProvider="openai"
        selectedModel="gpt-6.3-astra"
        onModelChange={onModelChange}
        supportsThinking
      />
    );
    expect(screen.getByRole('button', { name: /EffortMedium/i }).hasAttribute('disabled')).toBe(
      false
    );
  });

  it('shows only the effort levels supported by the runtime', async () => {
    const onThinkingChange = vi.fn();
    useAvailableModelsMock.mockReturnValue({
      defaultModel: 'gpt-5.4',
      defaultProvider: 'openai',
      providers: [
        {
          available: true,
          label: 'OpenAI',
          models: [
            {
              capabilities: ['thinking'],
              id: 'gpt-5.4',
              label: 'GPT 5.4',
              max_output_tokens: 8192,
            },
          ],
          name: 'openai',
        },
      ],
    });

    render(
      <GenerationModelSelector
        onModelChange={vi.fn()}
        onThinkingChange={onThinkingChange}
        selectedModel="gpt-5.4"
        selectedProvider="openai"
        supportsThinking
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Select model: GPT 5.4/i }));
    fireEvent.click(screen.getByRole('button', { name: /EffortMedium/i }));
    expect(await screen.findByRole('region', { name: 'Effort' })).toBeTruthy();
    expect(screen.getByRole('menuitemradio', { name: 'Medium' }).getAttribute('aria-checked')).toBe(
      'true'
    );
    expect(screen.getByRole('menuitemradio', { name: 'High' })).toBeTruthy();

    fireEvent.click(screen.getByRole('menuitemradio', { name: 'High' }));
    expect(onThinkingChange).toHaveBeenCalledWith(true);
    expect(useChatSessionStore.getState().reasoningEffort).toBe('high');
    fireEvent.click(screen.getByRole('button', { name: /Select model: GPT 5.4/i }));
    fireEvent.click(screen.getByRole('switch', { name: 'Fast responses' }));
    expect(useChatSessionStore.getState().fastEnabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /ContextAuto/i }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Compact' }));
    expect(useChatSessionStore.getState().contextMode).toBe('compact');
  });

  it('uses a compact icon toolbar with the shared model, effort, context and speed preferences', async () => {
    const onModelChange = vi.fn();
    useAvailableModelsMock.mockReturnValue({
      defaultModel: 'gpt-6.3-astra',
      defaultProvider: 'openai',
      providers: [
        {
          name: 'openai',
          label: 'OpenAI',
          available: true,
          models: [
            { id: 'gpt-6.3-astra', label: 'GPT 6.3 Astra', capabilities: ['thinking'] },
            { id: 'gpt-5.4-mini', label: 'GPT 5.4 Mini', capabilities: [] },
          ],
        },
        {
          name: 'google',
          label: 'Google',
          available: true,
          models: [{ id: 'gemini-2.5-pro', label: 'Gemini Pro', capabilities: [] }],
        },
      ],
    });
    const selector = (
      <GenerationModelSelector
        compact
        supportsThinking
        selectedProvider="openai"
        selectedModel="gpt-6.3-astra"
        onModelChange={onModelChange}
      />
    );
    const picker = render(selector);
    const open = () =>
      fireEvent.click(screen.getByRole('button', { name: /Select model · GPT 6.3 Astra/ }));
    open();
    const search = await screen.findByRole('textbox', { name: 'Search models' });
    expect(document.activeElement).toBe(search);
    fireEvent.change(search, { target: { value: 'mini' } });
    expect(screen.queryByRole('menuitemradio', { name: 'GPT 6.3 Astra' })).toBeNull();
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'GPT 5.4 Mini' }));
    expect(onModelChange).toHaveBeenCalledWith('openai', 'gpt-5.4-mini');
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Effort · Medium' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'High' }));
    expect(useChatSessionStore.getState().reasoningEffort).toBe('high');
    open();
    fireEvent.click(screen.getByRole('switch', { name: 'Fast responses' }));
    expect(useChatSessionStore.getState().fastEnabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Context · Auto' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Expanded' }));
    expect(useChatSessionStore.getState().contextMode).toBe('expanded');
    picker.unmount();
    useChatSessionStore.setState(useChatSessionStore.getInitialState());
    render(selector);
    expect(useChatSessionStore.getState()).toMatchObject({
      contextMode: 'expanded',
      reasoningEffort: 'high',
      fastEnabled: true,
    });
    open();
    expect(document.activeElement).toBe(screen.getByRole('menuitemradio', { name: 'Expanded' }));
    fireEvent.click(screen.getByRole('button', { name: 'Provider · OpenAI' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Google' }));
    expect(onModelChange).toHaveBeenLastCalledWith('google', 'gemini-2.5-pro');
    expect(screen.queryByRole('button', { name: 'Open provider settings' })).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Model preferences' })).toBeNull();
  });
  it('keeps unsupported thinking settings disabled in the compact selector', () => {
    useAvailableModelsMock.mockReturnValue({
      providers: [{ name: 'test', models: [{ id: 'plain', label: 'Plain' }] }],
    });
    render(<GenerationModelSelector compact selectedModel="plain" onModelChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Select model · Plain/ }));
    expect(screen.getByRole('switch', { name: 'Fast responses' }).hasAttribute('disabled')).toBe(
      true
    );
    expect(screen.getByRole('button', { name: 'Effort · Auto' }).hasAttribute('disabled')).toBe(
      true
    );
  });
});
