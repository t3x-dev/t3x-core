import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  planProductDisplayVersionSync,
  syncProductDisplayVersions,
} from '../sync-product-display-versions.mjs';

const releaseSurface = {
  packages: [
    {
      access: 'public',
      name: '@t3x-dev/local',
      npm_publish: true,
      path: 'apps/local',
      stability_tier: 'alpha',
    },
    {
      access: 'public',
      name: '@t3x-dev/yops',
      npm_publish: true,
      path: 'packages/yops',
      stability_tier: 'alpha',
    },
    {
      access: 'public',
      name: '@t3x-dev/transition',
      npm_publish: true,
      path: 'packages/transition',
      stability_tier: 'alpha',
    },
    {
      access: 'public',
      name: '@t3x-dev/yschema',
      npm_publish: true,
      path: 'packages/yschema',
      stability_tier: 'alpha',
    },
  ],
};

test('syncProductDisplayVersions updates changed internal workspace source versions', () => {
  const repoRoot = makeTempRoot();

  writePackageJson(repoRoot, 'apps/local', '@t3x-dev/local', '1.0.0');
  writePackageJson(repoRoot, 'packages/yops', '@t3x-dev/yops', '1.1.0');
  writePackageJson(repoRoot, 'packages/transition', '@t3x-dev/transition', '0.1.0');
  writePackageJson(repoRoot, 'packages/yschema', '@t3x-dev/yschema', '1.1.0');
  writePackageJson(repoRoot, 'packages/core', '@t3x-dev/core', '1.0.1');
  writePackageJson(repoRoot, 'apps/web', 't3x-webui', '0.1.0', { private: true });
  writeJson(join(repoRoot, 'release', 'product-version.json'), { version: '1.0.0' });
  writeFileSync(
    join(repoRoot, 'README.md'),
    '<img src="https://img.shields.io/badge/alpha-v1.0.0%20public-3a3e46" alt="public alpha v1.0.0" />\n',
    'utf8'
  );

  const changes = syncProductDisplayVersions({
    changedWorkspacePackagePaths: new Set(['packages/core/package.json']),
    releaseSurface,
    rootDir: repoRoot,
    version: '1.1.0',
  });

  assert.deepEqual(
    changes.map((change) => change.relativePath),
    ['release/product-version.json', 'README.md', 'packages/core/package.json']
  );
  assert.equal(readPackageVersion(repoRoot, 'apps/local'), '1.0.0');
  assert.equal(readPackageVersion(repoRoot, 'packages/yops'), '1.1.0');
  assert.equal(readPackageVersion(repoRoot, 'packages/transition'), '0.1.0');
  assert.equal(readPackageVersion(repoRoot, 'packages/yschema'), '1.1.0');
  assert.equal(readPackageVersion(repoRoot, 'apps/web'), '0.1.0');
  assert.equal(readPackageVersion(repoRoot, 'packages/core'), '1.1.0');
  assert.equal(
    JSON.parse(readFileSync(join(repoRoot, 'release/product-version.json'))).version,
    '1.1.0'
  );
  assert.match(readFileSync(join(repoRoot, 'README.md'), 'utf8'), /alpha-v1\.1\.0/);
});

test('syncProductDisplayVersions can intentionally update all internal workspace source versions', () => {
  const repoRoot = makeTempRoot();

  writePackageJson(repoRoot, 'packages/yops', '@t3x-dev/yops', '1.1.0');
  writePackageJson(repoRoot, 'packages/core', '@t3x-dev/core', '1.0.1');
  writePackageJson(repoRoot, 'apps/web', 't3x-webui', '0.1.0', { private: true });
  writeFileSync(
    join(repoRoot, 'README.md'),
    '<img src="https://img.shields.io/badge/alpha-v1.0.0%20public-3a3e46" alt="public alpha v1.0.0" />\n',
    'utf8'
  );

  const changes = syncProductDisplayVersions({
    releaseSurface,
    rootDir: repoRoot,
    version: '1.1.0',
    workspaceSourceScope: 'all',
  });

  assert.deepEqual(
    changes.map((change) => change.relativePath),
    [
      'release/product-version.json',
      'README.md',
      'apps/web/package.json',
      'packages/core/package.json',
    ]
  );
  assert.equal(readPackageVersion(repoRoot, 'packages/yops'), '1.1.0');
  assert.equal(readPackageVersion(repoRoot, 'apps/web'), '1.1.0');
  assert.equal(readPackageVersion(repoRoot, 'packages/core'), '1.1.0');
  assert.match(readFileSync(join(repoRoot, 'README.md'), 'utf8'), /alpha-v1\.1\.0/);
});

test('syncProductDisplayVersions updates changed public package README release status', () => {
  const repoRoot = makeTempRoot();

  writePackageJson(repoRoot, 'packages/yops', '@t3x-dev/yops', '1.2.0');
  writePackageJson(repoRoot, 'packages/yschema', '@t3x-dev/yschema', '1.2.0');
  writePackageReadme(
    repoRoot,
    'packages/yops',
    '`@t3x-dev/yops@1.1.1` is part of the public T3X alpha release surface.'
  );
  writePackageReadme(
    repoRoot,
    'packages/yschema',
    '`@t3x-dev/yschema@1.1.0` is part of the public T3X alpha release surface.'
  );

  const changes = syncProductDisplayVersions({
    changedWorkspacePackagePaths: new Set([
      'packages/yops/package.json',
      'packages/yschema/package.json',
    ]),
    releaseSurface,
    rootDir: repoRoot,
    version: '1.3.0',
  });

  assert.deepEqual(
    changes.map((change) => change.relativePath),
    ['release/product-version.json', 'packages/yops/README.md', 'packages/yschema/README.md']
  );
  assert.match(
    readFileSync(join(repoRoot, 'packages/yops/README.md'), 'utf8'),
    /`@t3x-dev\/yops@1\.2\.0` is part of the public T3X alpha release surface\./
  );
  assert.match(
    readFileSync(join(repoRoot, 'packages/yschema/README.md'), 'utf8'),
    /`@t3x-dev\/yschema@1\.2\.0` is part of the public T3X alpha release surface\./
  );
});

test('syncProductDisplayVersions maps product pages to the product and package versions', () => {
  const repoRoot = makeTempRoot();
  const readmePath = join(repoRoot, 'README.md');
  const developerPagePath = join(repoRoot, 'docs/developers.md');
  const releaseLink =
    '[**T3X v1.2.0**](https://github.com/t3x-dev/t3x-core/releases/tag/t3x-v1.2.0)';

  writePackageJson(repoRoot, 'apps/local', '@t3x-dev/local', '1.0.0');
  writePackageJson(repoRoot, 'packages/yops', '@t3x-dev/yops', '1.2.1');
  mkdirSync(join(repoRoot, 'docs'));
  writeFileSync(
    readmePath,
    `<img src="https://img.shields.io/badge/alpha-v1.2.0%20public-3a3e46" alt="public alpha v1.2.0" />\n${releaseLink}\n`,
    'utf8'
  );
  writeFileSync(
    developerPagePath,
    [
      releaseLink,
      '| [`@t3x-dev/local`](../apps/local/) | public alpha | 0.9.0 | Run locally |',
      '| [`@t3x-dev/yops`](../packages/yops/) | public alpha | 1.1.0 | Change YAML |',
      '',
    ].join('\n'),
    'utf8'
  );
  const sync = () =>
    syncProductDisplayVersions({
      changedWorkspacePackagePaths: new Set(),
      releaseSurface,
      rootDir: repoRoot,
      version: '1.3.0',
    }).map((change) => change.relativePath);

  assert.deepEqual(sync(), ['release/product-version.json', 'README.md', 'docs/developers.md']);
  const readme = readFileSync(readmePath, 'utf8');
  const developerPage = readFileSync(developerPagePath, 'utf8');
  assert.match(readme, /alpha-v1\.3\.0%20public-3a3e46" alt="public alpha v1\.3\.0"/);
  for (const text of [readme, developerPage]) {
    assert.match(text, /\[\*\*T3X v1\.3\.0\*\*\]\([^)]+\/t3x-v1\.3\.0\)/);
  }
  assert.match(developerPage, /\| public alpha \| 1\.0\.0 \| Run locally \|/);
  assert.match(developerPage, /\| public alpha \| 1\.2\.1 \| Change YAML \|/);
  assert.deepEqual(sync(), []);
});

test('planProductDisplayVersionSync is read-only', () => {
  const repoRoot = makeTempRoot();
  writePackageJson(repoRoot, 'packages/core', '@t3x-dev/core', '1.0.1');
  writeFileSync(
    join(repoRoot, 'README.md'),
    '<img src="https://img.shields.io/badge/alpha-v1.0.0%20public-3a3e46" alt="public alpha v1.0.0" />\n',
    'utf8'
  );

  const changes = planProductDisplayVersionSync({
    changedWorkspacePackagePaths: new Set(['packages/core/package.json']),
    releaseSurface,
    rootDir: repoRoot,
    version: '1.1.0',
  });

  assert.equal(changes.length, 3);
  assert.equal(readPackageVersion(repoRoot, 'packages/core'), '1.0.1');
  assert.match(readFileSync(join(repoRoot, 'README.md'), 'utf8'), /alpha-v1\.0\.0/);
});

function makeTempRoot() {
  const repoRoot = mkdtempSync(join(tmpdir(), 't3x-product-display-versions-'));
  mkdirSync(join(repoRoot, 'release'), { recursive: true });
  return repoRoot;
}

function writePackageJson(repoRoot, packagePath, name, version, extra = {}) {
  const packageDir = join(repoRoot, packagePath);
  mkdirSync(packageDir, { recursive: true });
  writeJson(join(packageDir, 'package.json'), {
    name,
    version,
    ...extra,
  });
}

function writePackageReadme(repoRoot, packagePath, releaseStatusSentence) {
  const packageDir = join(repoRoot, packagePath);
  mkdirSync(packageDir, { recursive: true });
  writeFileSync(
    join(packageDir, 'README.md'),
    `# ${packagePath}\n\n## Release status\n\n${releaseStatusSentence}\n`,
    'utf8'
  );
}

function readPackageVersion(repoRoot, packagePath) {
  return JSON.parse(readFileSync(join(repoRoot, packagePath, 'package.json'), 'utf8')).version;
}

function writeJson(filePath, value) {
  mkdirSync(join(filePath, '..'), { recursive: true });
  writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}
