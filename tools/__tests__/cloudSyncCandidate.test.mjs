import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import yaml from 'js-yaml';
import {
  applyCloudArtifactPins,
  cloudSyncBranchName,
  createCloudArtifactManifest,
} from '../lib/cloudSyncCandidate.mjs';

const sourceSha = '0123456789abcdef0123456789abcdef01234567';
const root = new URL('../..', import.meta.url);
const source = readFileSync(new URL('.github/workflows/cloud-sync-candidate.yml', root), 'utf8');
const workflow = yaml.load(source);
const step = (id) => workflow.jobs.prepare.steps.find((entry) => entry.id === id);
const artifacts = [
  {
    package: '@t3x-dev/core',
    version: '1.3.0',
    file: 't3x-dev-core-1.3.0.tgz',
    sha256: 'abc123',
  },
  {
    package: '@t3x-dev/transition',
    version: '0.1.0',
    file: 't3x-dev-transition-0.1.0.tgz',
    sha256: 'def456',
  },
];

test('builds an exact Core artifact manifest', () => {
  assert.deepEqual(
    createCloudArtifactManifest({
      sourceSha,
      generatedAt: '2026-08-26T00:00:00.000Z',
      artifacts,
    }),
    {
      schemaVersion: 1,
      source: {
        repository: 'https://github.com/t3x-dev/t3x-core.git',
        sha: sourceSha,
      },
      generatedAt: '2026-08-26T00:00:00.000Z',
      artifacts,
    }
  );
});

test('updates Cloud overrides and workspace dependency pins without removing unrelated overrides', () => {
  const rootPackage = {
    pnpm: {
      overrides: {
        ajv: '8.20.0',
        '@t3x-dev/old': 'file:vendor/t3x/old.tgz',
      },
    },
  };
  const apiPackage = {
    dependencies: {
      '@t3x-dev/core': '1.2.0',
      hono: '^4.0.0',
    },
  };
  const webPackage = {
    dependencies: {
      '@t3x-dev/transition': '0.0.9',
    },
  };

  applyCloudArtifactPins({
    rootPackage,
    workspacePackages: [apiPackage, webPackage],
    artifacts,
  });

  assert.deepEqual(rootPackage.pnpm.overrides, {
    ajv: '8.20.0',
    '@t3x-dev/core': 'file:vendor/t3x/t3x-dev-core-1.3.0.tgz',
    '@t3x-dev/transition': 'file:vendor/t3x/t3x-dev-transition-0.1.0.tgz',
  });
  assert.equal(apiPackage.dependencies['@t3x-dev/core'], '1.3.0');
  assert.equal(apiPackage.dependencies.hono, '^4.0.0');
  assert.equal(webPackage.dependencies['@t3x-dev/transition'], '0.1.0');
});

test('uses immutable Core SHA sync branch names', () => {
  assert.equal(cloudSyncBranchName(sourceSha), 'sync/core-0123456789ab');
});

test('rejects abbreviated Core SHAs in manifests and branch names', () => {
  assert.throws(
    () =>
      createCloudArtifactManifest({
        sourceSha: '0123456',
        generatedAt: '2026-08-26T00:00:00.000Z',
        artifacts,
      }),
    /full 40-character Git SHA/
  );
  assert.throws(() => cloudSyncBranchName('0123456'), /full 40-character Git SHA/);
});

test('Cloud sync workflow prepares a branch without creating a PR or deploying', () => {
  assert.deepEqual(workflow.on.push.branches, ['dev']);
  assert.equal(workflow.jobs.prepare.if, "github.ref == 'refs/heads/dev'");
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  assert.match(source, /secrets\.CLOUD_SYNC_TOKEN/);
  assert.match(source, /ref: dev/);
  assert.doesNotMatch(source, /ref: main/);
  assert.match(source, /compare\/dev\.\.\./);
  assert.match(source, /corepack pnpm recovery:check/);
  assert.match(
    source,
    /T3X_CORE_ROOT="\$GITHUB_WORKSPACE\/t3x-core" corepack pnpm core:database:check/
  );
  assert.match(source, /git add apps database recovery package\.json pnpm-lock\.yaml vendor\/t3x/);
  assert.match(source, /git push origin/);
  assert.doesNotMatch(source, /gh pr create|pulls\.create|vercel deploy|railway up/i);

  const syncTool = readFileSync(new URL('tools/sync-cloud-candidate.mjs', root), 'utf8');
  assert.match(syncTool, /sync-core-database-contract\.mjs/);
});

test('Cloud credentials stay scoped to the selected repository and Git steps', () => {
  const app = step('cloud_token');
  assert.match(app.uses, /^actions\/create-github-app-token@[a-f0-9]{40}$/);
  assert.equal(app.if, "vars.CLOUD_SYNC_APP_CLIENT_ID != ''");
  assert.deepEqual(app.with, {
    'client-id': `\${{ vars.CLOUD_SYNC_APP_CLIENT_ID }}`,
    'private-key': `\${{ secrets.CLOUD_SYNC_APP_PRIVATE_KEY }}`,
    owner: 't3x-dev',
    repositories: 't3x-cloud',
    'permission-contents': 'write',
  });
  for (const checkout of workflow.jobs.prepare.steps.filter((s) =>
    s.uses?.startsWith('actions/checkout@')
  )) {
    assert.equal(checkout.with['persist-credentials'], false);
  }
  const checkout = step('cloud_checkout');
  assert.equal(checkout.with.repository, 't3x-dev/t3x-cloud');
  assert.equal(checkout.with.ref, 'dev');
  assert.equal(checkout.with.token, step('push').env.GH_TOKEN);
  assert.match(checkout.with.token, /CLOUD_SYNC_APP_CLIENT_ID == '' && secrets\.CLOUD_SYNC_TOKEN/);
  assert.match(checkout.with.token, /steps\.cloud_token\.outputs\.token/);
  assert.equal(workflow.env?.GH_TOKEN, undefined);
  assert.equal(workflow.jobs.prepare.env?.GH_TOKEN, undefined);
});

test('missing Cloud credentials fail before checkout, even with a legacy token in App mode', () => {
  const configured = (USE_APP, HAS_KEY, HAS_TOKEN) =>
    spawnSync('bash', ['-c', step('cloud_settings').run], {
      env: { USE_APP, HAS_KEY, HAS_TOKEN },
    }).status;
  assert.equal(configured('false', 'false', 'true'), 0);
  assert.equal(configured('true', 'true', 'false'), 0);
  assert.equal(configured('false', 'false', 'false'), 1);
  assert.equal(configured('true', 'false', 'true'), 1);
});

test('the push step stops on lookup failure and leaves an existing candidate unchanged', (t) => {
  const temp = mkdtempSync(path.join(tmpdir(), 'cloud-sync-test-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const cwd = path.join(temp, 'checkout');
  const remote = path.join(temp, 'remote.git');
  const output = path.join(temp, 'output');
  mkdirSync(cwd);
  const push = step('push');
  const env = {
    PATH: process.env.PATH,
    HOME: temp,
    ...push.env,
    GH_TOKEN: '',
    CORE_SHA: sourceSha,
    GITHUB_OUTPUT: output,
  };
  const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
  const run = () => spawnSync('bash', ['-c', push.run], { cwd, env, encoding: 'utf8' });
  git('init', '-q', '-b', 'dev');
  assert.equal(
    git('config', '--get-urlmatch', 'credential.helper', 'https://github.com/t3x-dev/t3x-cloud'),
    '!gh auth git-credential'
  );
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.test');
  git('remote', 'add', 'origin', remote);
  for (const name of [
    'apps',
    'database',
    'recovery',
    'package.json',
    'pnpm-lock.yaml',
    'vendor/t3x',
  ]) {
    const file = path.join(cwd, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, 'before');
  }
  git('add', '.');
  git('commit', '-qm', 'fixture');
  writeFileSync(path.join(cwd, 'package.json'), 'after');

  assert.notEqual(run().status, 0);
  assert.equal(git('branch', '--show-current'), 'dev');
  git('init', '-q', '--bare', remote);
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  const ref = `refs/heads/${cloudSyncBranchName(sourceSha)}`;
  const head = git('ls-remote', 'origin', ref);
  assert.equal(head.split('\t')[0], git('rev-parse', 'HEAD'));
  assert.match(readFileSync(output, 'utf8'), /created=true/);
  writeFileSync(path.join(cwd, 'package.json'), 'later');
  assert.equal(run().status, 0);
  assert.equal(git('ls-remote', 'origin', ref), head);
  assert.match(readFileSync(output, 'utf8'), /created=false/);
});
