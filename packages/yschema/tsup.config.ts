import { defineConfig } from 'tsup';

export default defineConfig({
  // Small entries let web pages use one helper without loading the whole package.
  entry: {
    index: 'src/index.ts',
    names: 'src/p0/names.ts',
    files: 'src/p0/fileReference.ts',
  },
  format: ['cjs', 'esm'],
  dts: true,
  clean: true,
  sourcemap: true,
});
