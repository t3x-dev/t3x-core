import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { phases } from '../mcp-qualification.mjs';

const root = new URL('../..', import.meta.url);

const workflowText = readText('.github/workflows/full-stack-e2e.yml');
const { on: triggers, jobs } = yaml.load(workflowText);

test('full-stack E2E qualifies exact dev pushes and supports reruns', () => {
  assert.match(workflowText, /^name: CI - Full-Stack E2E Qualification$/m);
  assert.deepEqual(Object.keys(triggers).sort(), ['push', 'workflow_dispatch']);
  assert.deepEqual(triggers.push, { branches: ['dev'] });
  assert.match(workflowText, /expected pushed SHA/);
  assert.deepEqual(jobs.resolve.outputs, { sha: '${{ steps.exact.outputs.sha }}' });

  const checkout = jobs.suites.steps.find(({ uses }) => uses?.startsWith('actions/checkout@'));
  assert.equal(checkout.with.ref, '${{ needs.resolve.outputs.sha }}');
});

test('every suite runs on its own and none can be skipped or ignored', () => {
  const { suites } = jobs;
  assert.equal(suites['runs-on'], 'ubuntu-24.04');
  assert.equal(suites.strategy['fail-fast'], false);
  assert.equal(suites['continue-on-error'], undefined);
  const commands = suites.strategy.matrix.include.flatMap(({ run, shard }) =>
    run
      .trim()
      .split('\n')
      .map((command) => (shard ? `${command} ${shard}` : command))
  );
  const mcp = 'node tools/mcp-qualification.mjs --run ';
  const runs = commands.filter((command) => !command.startsWith(mcp));
  const mcpPhases = commands
    .filter((command) => command.startsWith(mcp))
    .flatMap((command) => command.slice(mcp.length).split(' '));
  // Every planned phase runs exactly once, so a new phase cannot be forgotten here.
  assert.deepEqual(mcpPhases.sort(), phases.map(({ name }) => name).sort());
  assert.deepEqual(runs, [
    'pnpm verify:versions:no-manifest',
    'pnpm check',
    'pnpm check:release-surface',
    'pnpm standards:validate',
    'pnpm build',
    'pnpm build:local-runtime',
    'pnpm verify:versions',
    'pnpm smoke:local-install',
    'pnpm test:ci:packages',
    'pnpm test:ci:api 1/2',
    'pnpm test:ci:api 2/2',
    'pnpm test:ci:web 1/2',
    'pnpm test:ci:web 2/2',
    'pnpm e2e:full -- e2e --shard=1/3',
    'pnpm e2e:full -- e2e --shard=2/3',
    'pnpm e2e:full -- e2e --shard=3/3',
    'pnpm e2e:auth',
  ]);
  const step = suites.steps.find(({ run }) => run === '${{ matrix.run }}');
  assert.equal(step.if, undefined);
  assert.equal(step['continue-on-error'], undefined);
  assert.equal(step.env.T3X_TEST_SHARD, '${{ matrix.shard }}');
});

test('browser suites build their own pages and never restore a cached build', () => {
  const browser = jobs.suites.strategy.matrix.include.filter(({ run }) =>
    /e2e:|mcp-qualification/.test(run)
  );
  assert.equal(browser.length, 7);
  assert.ok(browser.every((suite) => suite.browser === true));
  const cache = jobs.suites.steps.find(({ uses }) => uses?.startsWith('actions/cache@'));
  assert.equal(cache.if, '${{ !matrix.browser }}');
  // The archive fixtures need the disposable database that the runner owns.
  assert.ok(browser.filter(({ run }) => run.includes('e2e:full')).every((s) => !s.database));
});

test('qualification passes only when every suite passes, and always leaves an attestation', () => {
  const { qualify } = jobs;
  assert.deepEqual(qualify.needs, ['resolve', 'suites']);
  assert.equal(qualify.if, '${{ always() }}');
  assert.equal(qualify.env.QUALIFICATION_STATUS, '${{ needs.suites.result }}');
  assert.match(workflowText, /t3x\.dev\/qualification-attestation\/v1/);
  const gate = qualify.steps.at(-1);
  assert.equal(gate.if, undefined);
  assert.equal(gate['continue-on-error'], undefined);
  for (const status of ['success', 'failure', 'cancelled', 'skipped', '']) {
    const result = spawnSync('bash', ['-e', '-c', gate.run], {
      env: { ...process.env, QUALIFICATION_STATUS: status },
    });
    assert.equal(result.status === 0, status === 'success', status || '<empty>');
  }
});

test('authenticated browser qualification uses a fail-closed isolated profile', () => {
  const packageJson = JSON.parse(readText('package.json'));
  const runner = readText('tools/full-e2e.mjs');

  assert.equal(
    packageJson.scripts['e2e:auth'],
    'node tools/full-e2e.mjs --auth-enabled -- e2e/security/auth-boundaries.spec.ts e2e/security/schema-studio-auth.spec.ts e2e/security/two-account-collaboration.spec.ts e2e/security/shared-conversations.spec.ts'
  );
  assert.match(runner, /const authEnabled = runnerArgs\.includes\('--auth-enabled'\)/);
  assert.match(runner, /AUTH_DISABLED: authEnabled \? 'false' : 'true'/);
  assert.match(runner, /NEXT_PUBLIC_AUTH_DISABLED: authEnabled \? 'false' : 'true'/);
  assert.match(runner, /T3X_E2E_AUTH_ENABLED: authEnabled \? '1' : '0'/);
  assert.match(runner, /RUNNER_URL: runnerUrl/);
  assert.match(runner, /RUNNER_SERVICE_TOKEN:/);
  assert.match(runner, /\['apps\/runner\/dist\/server\.js'\]/);
  assert.match(runner, /waitForUrl\(`\$\{runnerUrl\}\/health`/);
  assert.match(runner, /authEnabled \? 'test-results\/full-e2e-auth'/);
  assert.match(runner, /auth_enabled: authEnabled/);
});

function readText(relativePath) {
  return readFileSync(new URL(relativePath, root), 'utf8');
}
