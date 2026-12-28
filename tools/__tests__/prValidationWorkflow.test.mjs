import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import yaml from 'js-yaml';

const root = new URL('../..', import.meta.url);

test('PR validation enforces production type and dependency gates', () => {
  const workflow = readFileSync(new URL('.github/workflows/pr-validation.yml', root), 'utf8');

  assert.match(workflow, /^permissions:\n {2}contents: read$/m);
  assert.match(workflow, /^ {6}- name: Typecheck production sources\n {8}run: pnpm typecheck$/m);
  assert.match(
    workflow,
    /^ {6}- name: Check API route policy inventory\n {8}run: pnpm check:route-policy$/m
  );
  assert.match(
    workflow,
    /^ {6}- name: Check architecture inventory\n {8}run: pnpm check:architecture-inventory$/m
  );
  assert.ok(workflow.indexOf('run: pnpm typecheck') < workflow.indexOf('run: pnpm build'));
  assert.ok(
    workflow.indexOf('run: pnpm check:architecture-inventory') < workflow.indexOf('run: pnpm build')
  );
  assert.ok(workflow.indexOf('run: pnpm check:route-policy') < workflow.indexOf('run: pnpm build'));
});

test('audit cannot prevent test execution or weaken the required validation check', () => {
  const workflow = yaml.load(
    readFileSync(new URL('.github/workflows/pr-validation.yml', root), 'utf8')
  );
  const job = workflow.jobs.checks;
  const auditSteps = job.steps.filter((step) => step.run === 'pnpm audit:prod');
  assert.equal(job['continue-on-error'], undefined);
  assert.equal(job.if, undefined);
  assert.equal(auditSteps.length, 1);
  const audit = auditSteps[0];
  assert.match(audit.if, /^\$\{\{ !cancelled\(\) \}\}$/);
  assert.equal(audit['continue-on-error'], undefined);
  assert.equal(job.steps.at(-1), audit);
  for (const command of ['pnpm build', 'pnpm test:security-smoke']) {
    const index = job.steps.findIndex((step) => step.run === command);
    assert.ok(index >= 0, `${command} must remain in validation`);
    assert.ok(index < job.steps.indexOf(audit), `${command} must run before audit`);
    assert.equal(job.steps[index]['continue-on-error'], undefined);
  }
});

test('PR validation qualifies merge groups and immutable dev pushes', () => {
  const workflow = readFileSync(new URL('.github/workflows/pr-validation.yml', root), 'utf8');

  assert.match(workflow, /^ {2}merge_group:$/m);
  assert.match(workflow, /^ {2}push:\n {4}branches:\n {6}- dev$/m);
  assert.match(
    workflow,
    /^ {2}group: PR Validation-\$\{\{ github\.event\.pull_request\.number \|\| github\.sha \}\}$/m
  );
  assert.match(
    workflow,
    /^ {2}cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}$/m
  );
});

test('production dependency audit blocks high-severity advisories', () => {
  const packageJson = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));

  assert.equal(packageJson.scripts['audit:prod'], 'pnpm audit --prod --audit-level high');
});

test('PR validation runs the authenticated security smoke', () => {
  const workflow = readFileSync(new URL('.github/workflows/pr-validation.yml', root), 'utf8');
  const packageJson = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
  const apiPackageJson = JSON.parse(
    readFileSync(new URL('packages/api/package.json', root), 'utf8')
  );

  assert.equal(
    packageJson.scripts['test:security-smoke'],
    'pnpm --filter @t3x-dev/api test:auth-smoke'
  );
  assert.equal(
    apiPackageJson.scripts['test:auth-smoke'],
    'vitest run src/__tests__/auth-boundary.smoke.test.ts src/__tests__/auth-websocket.smoke.test.ts'
  );
  assert.match(
    workflow,
    /^ {6}- name: Run authenticated security smoke\n(?: {8}.+\n)+ {8}run: pnpm test:security-smoke$/m
  );
});

test('specialist checks retain PR and manual eligibility alongside the required job', () => {
  const workflow = yaml.load(
    readFileSync(new URL('.github/workflows/pr-validation.yml', root), 'utf8')
  );
  const { on: triggers, jobs } = workflow;
  assert.deepEqual(triggers.pull_request, { branches: ['dev', 'main'] });
  assert.deepEqual(triggers.push, { branches: ['dev'] });
  assert.ok('merge_group' in triggers);
  assert.ok('workflow_dispatch' in triggers);
  for (const job of [jobs.checks, jobs['package-tests'], jobs['web-tests']]) {
    assert.equal(job.needs, undefined);
    assert.equal(job.if, undefined);
  }

  for (const job of [jobs.standards, jobs['independent-verifier']]) {
    assert.equal(
      job.if,
      "github.event_name == 'pull_request' || github.event_name == 'workflow_dispatch'"
    );
    assert.equal(job.needs, undefined);
  }

  const api = jobs['api-surface'];
  assert.equal(api.needs, 'api-changes');
  assert.equal(jobs['api-changes'].if, "github.event_name == 'pull_request'");
  assert.match(api.if, /github\.event_name == 'workflow_dispatch' \|\|/);
  assert.match(
    api.if,
    /github\.event_name == 'pull_request' && needs\.api-changes\.outputs\.relevant == 'true'/
  );
});

test('the required check succeeds only when every upstream job succeeds', () => {
  const workflow = yaml.load(
    readFileSync(new URL('.github/workflows/pr-validation.yml', root), 'utf8')
  );
  const job = workflow.jobs.validate;
  assert.equal(job.name, 'Check, build, and test');
  assert.deepEqual([...job.needs].sort(), ['checks', 'package-tests', 'web-tests']);
  assert.match(job.if, /^(?:\$\{\{\s*)?always\(\)(?:\s*\}\})?$/);
  assert.equal(job['continue-on-error'], undefined);
  const steps = job.steps.filter((step) => step.run);
  assert.equal(steps.length, 1);
  const gate = steps[0];
  assert.equal(gate['continue-on-error'], undefined);
  assert.equal(gate.if, undefined);
  const env = { ...job.env, ...gate.env };
  assert.match(env.CHECKS_RESULT, /^\$\{\{ needs\.checks\.result \}\}$/);
  assert.match(env.PACKAGE_TESTS_RESULT, /^\$\{\{ needs\.package-tests\.result \}\}$/);
  assert.match(env.WEB_TESTS_RESULT, /^\$\{\{ needs\.web-tests\.result \}\}$/);

  const outcomes = ['success', 'failure', 'cancelled', 'skipped', ''];
  for (const checks of outcomes) {
    for (const packages of outcomes) {
      for (const web of outcomes) {
        const result = spawnSync('bash', ['-e', '-o', 'pipefail', '-c', gate.run], {
          env: {
            ...process.env,
            CHECKS_RESULT: checks,
            PACKAGE_TESTS_RESULT: packages,
            WEB_TESTS_RESULT: web,
          },
          encoding: 'utf8',
        });
        assert.equal(result.error, undefined);
        assert.equal(
          result.status === 0,
          [checks, packages, web].every((outcome) => outcome === 'success'),
          `checks=${checks || '<empty>'}, package-tests=${packages || '<empty>'}, web-tests=${web || '<empty>'}: ${result.stderr}`
        );
      }
    }
  }
});

test('package and API suites run in full, with an isolated database each', () => {
  const workflow = yaml.load(
    readFileSync(new URL('.github/workflows/pr-validation.yml', root), 'utf8')
  );
  const job = workflow.jobs['package-tests'];
  assert.equal(job['continue-on-error'], undefined);
  assert.equal(job.strategy['fail-fast'], false);
  assert.ok(job.services.postgres);
  assert.deepEqual(
    job.strategy.matrix.include.map(({ run, shard }) => [run, shard]),
    [
      ['pnpm test:ci:packages', undefined],
      ['pnpm test:ci:api', '1/2'],
      ['pnpm test:ci:api', '2/2'],
    ]
  );
  const suite = job.steps.find((step) => step.run === '${{ matrix.run }}');
  assert.equal(suite.if, undefined);
  assert.equal(suite['continue-on-error'], undefined);
  assert.equal(suite.env.T3X_TEST_SHARD, '${{ matrix.shard }}');
  assert.ok(suite.env.DATABASE_URL);
});

test('Web tests cover both shards without waiting for the production build', () => {
  const workflow = yaml.load(
    readFileSync(new URL('.github/workflows/pr-validation.yml', root), 'utf8')
  );
  const job = workflow.jobs['web-tests'];
  assert.equal(job.needs, undefined);
  assert.equal(job.if, undefined);
  assert.equal(job['continue-on-error'], undefined);
  assert.equal(job.strategy['fail-fast'], false);
  assert.deepEqual(job.strategy.matrix, { shard: [1, 2] });
  const runs = job.steps.filter((step) => step.run);
  const suite = runs.find((step) => step.run === 'pnpm test:ci:web');
  assert.ok(suite, 'every shard must run the complete Web test selection');
  assert.equal(suite.if, undefined);
  assert.equal(suite['continue-on-error'], undefined);
  const env = { ...job.env, ...suite.env };
  assert.match(env.T3X_TEST_SHARD, /^\$\{\{ matrix\.shard \}\}\/2$/);

  const turbo = JSON.parse(readFileSync(new URL('turbo.json', root), 'utf8'));
  const task = turbo.tasks['t3x-webui#test:ci'];
  assert.deepEqual(task.dependsOn, ['^build']);
  assert.equal(task.cache, true);
  assert.deepEqual(task.outputs, []);
  assert.deepEqual(task.env, ['T3X_TEST_SHARD']);
  for (const variable of [...turbo.tasks.test.env, 'T3X_TEST_SHARD']) {
    assert.ok(
      turbo.tasks['@t3x-dev/api#test:ci'].env.includes(variable),
      `${variable} must participate in the API shard cache key`
    );
  }
});

test('shard cache restore prefixes cannot reuse the other shard archive', () => {
  const workflow = yaml.load(
    readFileSync(new URL('.github/workflows/pr-validation.yml', root), 'utf8')
  );
  const job = workflow.jobs['web-tests'];
  const cache = job.steps.find((step) => step.uses === 'actions/cache@v4');
  assert.ok(cache, 'shard test results must survive subsequent PR runs');
  assert.equal(cache.with.path, '.turbo');
  const expand = (value, shard) =>
    value
      .replaceAll(/\$\{\{ runner\.os \}\}/g, 'Linux')
      .replaceAll(/\$\{\{ matrix\.shard \}\}/g, String(shard))
      .replaceAll(/\$\{\{ github\.ref_name \}\}/g, '1782/merge')
      .replaceAll(/\$\{\{ github\.sha \}\}/g, 'current-sha');
  const keys = job.strategy.matrix.shard.map((shard) => expand(cache.with.key, shard));
  assert.equal(new Set(keys).size, 2);
  for (const [index, shard] of job.strategy.matrix.shard.entries()) {
    const prefixes = expand(cache.with['restore-keys'], shard).trim().split(/\s+/);
    assert.ok(prefixes.some((prefix) => keys[index].startsWith(prefix)));
    for (const prefix of prefixes) {
      assert.ok(!keys[1 - index].startsWith(prefix), `${prefix} restores the wrong shard`);
    }
  }
});

test('CI partitions package tests while the local test command remains complete', () => {
  const { scripts } = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
  assert.equal(scripts.test, 'pnpm test:tools && turbo run test');
  assert.equal(
    scripts['test:ci:packages'],
    "pnpm test:tools && turbo run test --filter='!t3x-webui' --filter='!@t3x-dev/api'"
  );
  // The two suites left out above each run in full through their own shards.
  assert.equal(scripts['test:ci:api'], 'turbo run test:ci --filter=@t3x-dev/api');
  assert.equal(scripts['test:ci:web'], 'turbo run test:ci --filter=t3x-webui');
  const api = JSON.parse(readFileSync(new URL('packages/api/package.json', root), 'utf8'));
  assert.match(api.scripts['test:ci'], /^vitest run --shard="\$\{T3X_TEST_SHARD:\?/);
  assert.match(scripts['test:tools'], /^node --test /);
  assert.ok(scripts['test:tools'].includes('tools/__tests__/prValidationWorkflow.test.mjs'));
  const web = JSON.parse(readFileSync(new URL('apps/web/package.json', root), 'utf8'));
  assert.equal(web.scripts.test, 'vitest run');
  assert.match(web.scripts['test:ci'], /^vitest run --shard=/);
  assert.ok(web.scripts['test:ci'].includes('T3X_TEST_SHARD'));
});

test('the API job uses the PR merge base and still detects changed or removed API paths', (t) => {
  const workflow = yaml.load(
    readFileSync(new URL('.github/workflows/pr-validation.yml', root), 'utf8')
  );
  const script = workflow.jobs['api-changes'].steps.find((step) => step.id === 'paths').run;
  const cwd = mkdtempSync(join(tmpdir(), 't3x-api-workflow-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  const commit = (message) => {
    git('add', '-A');
    git(
      '-c',
      'user.name=Workflow Test',
      '-c',
      'user.email=test@example.invalid',
      'commit',
      '--quiet',
      '--no-gpg-sign',
      '-m',
      message
    );
    return git('rev-parse', 'HEAD');
  };
  const apiPath = join(cwd, 'packages/example/src/nested/entry.ts');
  const outputPath = join(cwd, '.git', 'action-output');
  const detect = (base, head) => {
    writeFileSync(outputPath, '');
    const result = spawnSync('bash', ['-e', '-c', script], {
      cwd,
      env: { ...process.env, BASE_SHA: base, HEAD_SHA: head, GITHUB_OUTPUT: outputPath },
      encoding: 'utf8',
    });
    return { status: result.status, output: readFileSync(outputPath, 'utf8').trim() };
  };
  git('init', '--quiet');
  mkdirSync(join(cwd, 'packages/example/src/nested'), { recursive: true });
  writeFileSync(apiPath, 'initial API');
  const common = commit('Initial commit');
  writeFileSync(apiPath, 'API changed on base');
  const base = commit('Move base forward');

  git('checkout', '--quiet', '--detach', common);
  writeFileSync(join(cwd, 'README.md'), 'Docs-only pull request');
  const docs = commit('Update docs');
  assert.deepEqual(detect(base, docs), { status: 0, output: 'relevant=false' });

  rmSync(apiPath);
  const removed = commit('Remove API file');
  assert.deepEqual(detect(base, removed), { status: 0, output: 'relevant=true' });
  const missing = detect('not-a-revision', docs);
  assert.notEqual(missing.status, 0);
  assert.equal(missing.output, '');
});
