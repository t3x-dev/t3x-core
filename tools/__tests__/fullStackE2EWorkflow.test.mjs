import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';

const root = new URL('../..', import.meta.url);

test('full-stack E2E qualifies exact dev pushes, supports reruns, and produces attestations', () => {
  const workflow = readText('.github/workflows/full-stack-e2e.yml');

  assert.match(workflow, /^name: CI - Full-Stack E2E Qualification$/m);
  assert.match(workflow, /^ {2}push:\n {4}branches:\n {6}- dev$/m);
  assert.match(workflow, /^\s+workflow_dispatch:$/m);
  assert.doesNotMatch(workflow, /^\s+pull_request:/m);
  assert.match(workflow, /^ {4}runs-on: ubuntu-24\.04$/m);
  assert.match(workflow, /^ {6}NODE_OPTIONS: --max-old-space-size=6144$/m);
  assert.match(workflow, /image: postgres:16/);
  assert.match(workflow, /pnpm check$/m);
  assert.match(workflow, /pnpm build$/m);
  assert.match(workflow, /pnpm test$/m);
  assert.match(workflow, /pnpm test:workspace-concurrency-gate$/m);
  assert.match(workflow, /pnpm test:workspace-reconciliation-gate$/m);
  assert.match(workflow, /pnpm test:workspace-structured-conflict-gate$/m);
  assert.match(workflow, /pnpm test:workspace-protected-ref-gate$/m);
  assert.match(workflow, /pnpm build:local-runtime$/m);
  assert.match(workflow, /pnpm smoke:local-install$/m);
  assert.match(workflow, /playwright install --with-deps chromium/);
  assert.match(workflow, /pnpm e2e:full$/m);
  assert.match(workflow, /pnpm e2e:auth$/m);
  assert.match(
    workflow,
    /- name: Run authenticated browser qualification\n\s+if: \$\{\{ !cancelled\(\) \}\}/
  );
  assert.ok(workflow.indexOf('pnpm e2e:full') < workflow.indexOf('pnpm e2e:auth'));
  assert.match(workflow, /if: always\(\)/);
  assert.match(workflow, /actions\/upload-artifact@v4/);
  assert.match(workflow, /Resolve exact qualification SHA/);
  assert.match(workflow, /expected pushed SHA/);
  assert.match(workflow, /t3x\.dev\/qualification-attestation\/v1/);
  assert.match(workflow, /test-results\/qualification\/attestation\.json/);
  assert.match(workflow, /test-results\/qualification\//);
  assert.match(workflow, /test-results\/full-e2e\//);
  assert.match(workflow, /test-results\/full-e2e-auth\//);
});

test('each browser profile clears the previous Next output before Turbo can restore it', () => {
  const workflow = yaml.load(readText('.github/workflows/full-stack-e2e.yml'));
  for (const profile of ['full', 'auth']) {
    const command = `pnpm e2e:${profile}`;
    const step = workflow.jobs.qualify.steps.find(({ run }) => run?.includes(command));
    assert.deepEqual(step?.run.trim().split('\n'), ['rm -rf -- apps/web/.next', command]);
  }
});

test('authenticated browser qualification uses a fail-closed isolated profile', () => {
  const packageJson = JSON.parse(readText('package.json'));
  const runner = readText('tools/full-e2e.mjs');

  assert.equal(
    packageJson.scripts['e2e:auth'],
    'node tools/full-e2e.mjs --auth-enabled -- e2e/security/auth-boundaries.spec.ts e2e/security/schema-studio-auth.spec.ts e2e/security/two-account-collaboration.spec.ts'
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
