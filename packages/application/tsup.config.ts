import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  clean: true,
  sourcemap: true,
  // parse5 ships as ESM only, and the CommonJS build must load on Node 20 too.
  noExternal: ['parse5', 'entities'],
});
