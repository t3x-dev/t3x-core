import { dirname, resolve } from 'path';
import swc from 'unplugin-swc';
import { fileURLToPath } from 'url';
import { defineConfig } from 'vitest/config';

const __dirname = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [
    swc.vite({
      jsc: {
        transform: {
          react: {
            runtime: 'automatic',
          },
        },
      },
    }),
  ],
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/**/*.ts', 'src/**/*.tsx'],
      exclude: ['src/__tests__/**', 'src/**/*.test.ts', 'src/**/*.test.tsx'],
    },
    // Per-file isolation prevents cross-test pollution of
    // localStorage / zustand-persist state seen before
    // this switch. Cost: small worker-startup overhead;
    // benefit: CI stability.
    isolate: true,
    // Complex interaction tests can exceed 10 seconds on a shared runner.
    testTimeout: 30000,
    // Setup file for test utilities
    setupFiles: ['./src/__tests__/setup.ts'],
    // Full CI runs WebUI alongside the API and storage suites on one runner.
    // PR shards have dedicated runners and can use all four workers.
    minWorkers: 1,
    maxWorkers: process.env.CI === 'true' && !process.env.T3X_TEST_SHARD ? 1 : 4,
  },
  resolve: {
    alias: {
      '@': resolve(__dirname, './src'),
      '@t3x-dev/core/value-origin': resolve(
        __dirname,
        '../../packages/core/src/semantic/valueOrigin.ts'
      ),
      '@t3x-dev/core/merge-choices': resolve(
        __dirname,
        '../../packages/core/src/semantic/merge-choices.ts'
      ),
      '@t3x-dev/core/provider-identity': resolve(
        __dirname,
        '../../packages/core/src/llm/providerIdentity.ts'
      ),
      '@t3x-dev/core/semantic-content-domain': resolve(
        __dirname,
        '../../packages/core/src/transition-adapters/semanticContentDomain.ts'
      ),
      '@t3x-dev/yops/canonical': resolve(__dirname, '../../packages/yops/src/canonical.ts'),
      '@t3x-dev/yops/move': resolve(__dirname, '../../packages/yops/src/move.ts'),
      '@t3x-dev/yops/paths': resolve(__dirname, '../../packages/yops/src/paths.ts'),
      '@t3x-dev/core': resolve(__dirname, '../../packages/core/src/index.ts'),
      '@t3x-dev/yops': resolve(__dirname, '../../packages/yops/src/index.ts'),
    },
  },
});
