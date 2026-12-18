import { describe, expect, it } from 'vitest';
import { createDefaultProviderRegistry } from '../../providers/default-registry';

describe('createDefaultProviderRegistry', () => {
  it('registers the built-in provider catalog', () => {
    const reg = createDefaultProviderRegistry({ autoConfigureFromEnv: false });
    const providers = reg.listProviders();
    const ids = providers.map((provider) => provider.id).sort();

    // Exactly three LLM generation providers plus the embedding providers
    // their keys already imply. No deepseek / ollama LLM, no merge role.
    expect(ids).toEqual([
      'anthropic',
      'google-ai',
      'google-ai-embedding',
      'ollama-embedding',
      'openai',
      'openai-embedding',
    ]);
  });

  it('offers Astra first and retains explicit OpenAI model choices', () => {
    const reg = createDefaultProviderRegistry({ autoConfigureFromEnv: false });
    expect(reg.getEntry('openai')).toMatchObject({
      defaultModel: 'gpt-6.3-astra',
      availableModels: ['gpt-6.3-astra', 'gpt-5.4', 'gpt-5.4-mini', 'gpt-5.4-nano'],
    });
  });

  it('supports overriding built-in default models', () => {
    const reg = createDefaultProviderRegistry({
      autoConfigureFromEnv: false,
      providerOverrides: {
        openai: { defaultModel: 'gpt-5.4' },
        anthropic: {
          defaultModel: 'claude-sonnet-4-20250514',
        },
      },
    });

    expect(reg.getEntry('openai')?.defaultModel).toBe('gpt-5.4');
    expect(reg.getEntry('anthropic')?.defaultModel).toBe('claude-sonnet-4-20250514');
  });
});
