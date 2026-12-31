/**
 * Provider Registry Singleton
 *
 * Creates and configures the global ProviderRegistry at API startup.
 * Registers all built-in providers and loads config from DB.
 */

import {
  createDefaultProviderRegistry,
  DEFAULT_OPENAI_MODEL,
  getModelInfo,
  type LLMProvider,
  type ProviderRegistry,
  type RegistryConfig,
  registerDefaultProviders,
} from '@t3x-dev/core';
import { getGlobalSetting, getProviderCredentialBundle, setGlobalSetting } from '@t3x-dev/storage';
import { getDB } from './db';

// ═══════════════════════════════════════════════════════════════════════════
// Singleton
// ═══════════════════════════════════════════════════════════════════════════

let registry: ProviderRegistry | null = null;
let registryInit: Promise<ProviderRegistry> | null = null;

const PROVIDER_CONFIG_KEY = 'provider_registry';

/**
 * Get or create the global provider registry.
 * On first call, registers all built-in providers and loads saved config.
 *
 * Uses Promise caching to prevent concurrent initializations:
 * the Promise itself is cached, so all concurrent callers await the SAME
 * initialization — no race condition, no duplicate work.
 */
export async function getProviderRegistry(): Promise<ProviderRegistry> {
  if (registry) return registry;

  // Cache the Promise itself — all concurrent callers share ONE init
  if (!registryInit) {
    registryInit = initRegistry()
      .then((reg) => {
        registry = reg;
        return reg;
      })
      .catch((error) => {
        registryInit = null;
        throw error;
      });
  }

  return registryInit;
}

// Read credentials and the model preference together. Never route a stored
// default through a different provider or advertise an unavailable model.
async function registryOptions() {
  const { secrets, safe } = await getProviderCredentialBundle(await getDB());
  const selected = safe.openai.defaultModel ? getModelInfo(safe.openai.defaultModel) : undefined;
  const defaultModel = selected?.provider === 'openai' ? selected.id : DEFAULT_OPENAI_MODEL;
  return { configOverrides: secrets, providerOverrides: { openai: { defaultModel } } };
}

async function initRegistry(): Promise<ProviderRegistry> {
  const reg = createDefaultProviderRegistry(await registryOptions());

  // Load saved config from DB (overrides auto-config)
  try {
    const db = await getDB();
    const savedConfig = await getGlobalSetting<RegistryConfig>(db, PROVIDER_CONFIG_KEY);
    if (savedConfig) {
      reg.importConfig(savedConfig);
    }
  } catch {
    // DB not available yet or config not saved — use auto-config
  }

  return reg;
}

/**
 * Save the current registry config to the database.
 */
export async function saveRegistryConfig(): Promise<void> {
  if (!registry) return;
  const db = await getDB();
  await setGlobalSetting(db, PROVIDER_CONFIG_KEY, registry.exportConfig());
}

/**
 * Refresh runtime provider config overrides from storage.
 */
export async function refreshProviderRegistryConfig(): Promise<void> {
  const reg = await getProviderRegistry();
  const options = await registryOptions();
  // Updating credentials clears cached instances. Refresh factory defaults as
  // well when switching or removing a saved preference, preserving role order.
  if (reg.getEntry('openai')?.defaultModel !== options.providerOverrides.openai.defaultModel) {
    registerDefaultProviders(reg, options);
  }
  reg.setConfigOverrides(options.configOverrides);
}

/**
 * Reset the singleton (for testing).
 */
export function resetProviderRegistry(): void {
  registry = null;
  registryInit = null;
}

// ═══════════════════════════════════════════════════════════════════════════
// Convenience Helpers
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Get the LLM provider for generation, with fallback to legacy behavior.
 */
export async function getLLMProvider(): Promise<LLMProvider | null> {
  const reg = await getProviderRegistry();
  return reg.getForRole<LLMProvider>('generation');
}
