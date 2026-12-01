import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const manifest = require.resolve('tsup/package.json');
const cli = resolve(dirname(manifest), require(manifest).bin.tsup);
const nodeOptions = process.env.NODE_OPTIONS ?? '';

// The declaration worker needs more than Node's default heap to bundle the API types.
const hasHeapLimit = /(?:^|\s)--max[-_]old[-_]space[-_]size(?:[-_]percentage)?(?:[=\s]|$)/u.test(
  nodeOptions
);
const result = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], {
  env: hasHeapLimit
    ? process.env
    : { ...process.env, NODE_OPTIONS: `${nodeOptions} --max-old-space-size=6144`.trim() },
  stdio: 'inherit',
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
