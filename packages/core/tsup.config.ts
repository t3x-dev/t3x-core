import { defineConfig } from 'tsup';

export default defineConfig({
  // Small entries let web pages use one helper without loading the whole package.
  entry: {
    index: 'src/index.ts',
    'merge-choices': 'src/semantic/merge-choices.ts',
    'provider-identity': 'src/llm/providerIdentity.ts',
    'semantic-content-domain': 'src/transition-adapters/semanticContentDomain.ts',
    'value-origin': 'src/semantic/valueOrigin.ts',
  },
  format: ['cjs'],
  dts: true,
  clean: true,
  // Consumers bundle core's CJS output into different package boundaries.
  // Keep this adapter implementation detail self-contained at runtime.
  noExternal: ['yaml'],
});
