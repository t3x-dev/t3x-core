import type { LLMProviderInfo } from '@/types/providers';

// A saved choice is only meaningful inside the current provider's usable catalog.
export function providerModelId(
  provider: LLMProviderInfo,
  selected?: string | null,
  preferred?: string | null
): string | null {
  for (const id of [selected, preferred, provider.default_model]) {
    if (id && provider.models.some((model) => model.id === id)) return id;
  }
  return provider.models[0]?.id ?? null;
}

// Settings receive model IDs without the labels in the generation catalog.
const settingsLabels: Record<string, string> = {
  'claude-sonnet-4-6': 'Claude Sonnet',
  'claude-opus-4-6': 'Claude Opus',
  'claude-haiku-4-5-20251001': 'Claude Haiku',
  'gpt-6.3-astra': 'GPT-6.3 Astra',
  'gpt-5.4': 'GPT-5.4',
  'gpt-5.4-mini': 'GPT-5.4 Mini',
  'gpt-5.4-nano': 'GPT-5.4 Nano',
  'gemini-2.5-pro': 'Gemini 2.5 Pro',
  'gemini-3.6-flash': 'Gemini 3.6 Flash',
  'gemini-3.1-flash-lite': 'Gemini 3.1 Flash Lite',
};

export function settingsModelLabel(model: string): string {
  return Object.hasOwn(settingsLabels, model) ? settingsLabels[model] : model;
}
