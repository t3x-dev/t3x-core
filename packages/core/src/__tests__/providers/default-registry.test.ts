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

  it('prefers configured OpenAI and preserves explicit generation priority', () => {
    const keys = {
      OPENAI_API_KEY: 'test-openai',
      ANTHROPIC_API_KEY: 'test-anthropic',
      GOOGLE_AI_STUDIO_KEY: 'test-google',
    };
    const reg = createDefaultProviderRegistry({ configOverrides: keys });
    expect(reg.getProviderIdsForRole('generation')).toEqual(['openai', 'anthropic', 'google-ai']);

    reg.setConfigOverrides({ ...keys, OPENAI_API_KEY: '' });
    expect(reg.getProviderIdsForRole('generation')).toEqual(['anthropic', 'google-ai']);

    reg.assignRole('generation', ['google-ai', 'openai']);
    reg.setConfigOverrides(keys);
    expect(reg.getProviderIdsForRole('generation')).toEqual(['google-ai', 'openai']);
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
