import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { validateReleaseSurface } from '../lib/releaseSurface.mjs';

const root = new URL('../..', import.meta.url);

function readText(relativePath) {
  return readFileSync(new URL(relativePath, root), 'utf8');
}

test('release surface declares the public alpha npm packages and active release train subset', () => {
  const result = validateReleaseSurface({ rootDir: root });

  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.npmPublishPackages, [
    '@t3x-dev/local',
    '@t3x-dev/yops',
    '@t3x-dev/transition',
    '@t3x-dev/yschema',
  ]);
  assert.deepEqual(result.releaseTrainPackages, [
    '@t3x-dev/yops',
    '@t3x-dev/transition',
    '@t3x-dev/yschema',
  ]);
  assert.deepEqual(result.pausedReleaseTrainPackages, ['@t3x-dev/local']);
  assert.deepEqual(result.releaseMarkdownNpmPackages, [
    '@t3x-dev/local',
    '@t3x-dev/yops',
    '@t3x-dev/transition',
    '@t3x-dev/yschema',
  ]);
  assert.equal(result.packagesByName.get('@t3x-dev/local')?.publish_state, 'applied');
  assert.equal(result.packagesByName.get('@t3x-dev/yops')?.publish_state, 'applied');
  assert.equal(result.packagesByName.get('@t3x-dev/transition')?.publish_state, 'applied');
  assert.equal(result.packagesByName.get('@t3x-dev/yschema')?.publish_state, 'applied');
  assert.equal(result.packagesByName.get('@t3x-dev/local')?.release_train, 'paused');
});

test('release surface keeps non-promoted packages restricted', () => {
  const result = validateReleaseSurface({ rootDir: root });

  assert.deepEqual(result.errors, []);
  assert.equal(result.packagesByName.get('@t3x-dev/local')?.access, 'public');
  assert.equal(result.packagesByName.get('@t3x-dev/yops')?.access, 'public');
  assert.equal(result.packagesByName.get('@t3x-dev/transition')?.access, 'public');
  assert.equal(result.packagesByName.get('@t3x-dev/transition')?.npm_publish, true);
  assert.equal(result.packagesByName.get('@t3x-dev/transition')?.stability_tier, 'alpha');
  assert.equal(result.packagesByName.get('@t3x-dev/yschema')?.access, 'public');
  assert.equal(result.packagesByName.get('@t3x-dev/core')?.access, 'restricted');
  assert.equal(result.packagesByName.get('@t3x-dev/api-client')?.access, 'restricted');
  assert.equal(result.packagesByName.get('@t3x-dev/cli')?.access, 'restricted');
  assert.equal(result.packagesByName.get('@t3x-dev/mcp')?.access, 'restricted');
});

test('the developer page mirrors the public alpha surface instead of the old broad package list', () => {
  const page = readText('docs/developers.md');

  assert.match(page, /Its published npm surface is intentionally narrow/);
  assert.match(
    page,
    /\| \[`@t3x-dev\/local`\]\(\.\.\/apps\/local\/\) \| public alpha, release-train paused \|/
  );
  assert.match(page, /\| \[`@t3x-dev\/yops`\]\(\.\.\/packages\/yops\/\) \| public alpha \|/);
  assert.match(
    page,
    /\| \[`@t3x-dev\/transition`\]\(\.\.\/packages\/transition\/\) \| public alpha \|/
  );
  assert.match(page, /\| \[`@t3x-dev\/yschema`\]\(\.\.\/packages\/yschema\/\) \| public alpha \|/);
  assert.match(page, /npx -p @t3x-dev\/local t3x-local/);
  assert.doesNotMatch(page, /npx -p @t3x-dev\/local t3x-local start/);
  assert.doesNotMatch(page, /public npm surface is centered on `@t3x-dev\/core`/);
});

test('CODEOWNERS protects release surface files', () => {
  const codeowners = readText('.github/CODEOWNERS');

  assert.match(codeowners, /^RELEASE\.md\s+@etht3x$/m);
  assert.match(codeowners, /^docs\/stability\.md\s+@etht3x$/m);
  assert.match(codeowners, /^release\/surface\.yaml\s+@etht3x$/m);
  assert.match(codeowners, /^release\/surface\.schema\.json\s+@etht3x$/m);
  assert.match(codeowners, /^docs\/release\/\s+@etht3x$/m);
  assert.match(codeowners, /^docs\/contributing\/branch-protection\.md\s+@etht3x$/m);
});

test('release surface requires README files for readme_required packages', () => {
  const rootDir = makeTempReleaseRoot({
    readme: null,
  });

  const result = validateReleaseSurface({ rootDir });

  assert.deepEqual(result.errors, [
    '@t3x-dev/sample requires a README at packages/sample/README.md',
  ]);
});

test('release surface reports package README missing required sections case-insensitively', () => {
  const rootDir = makeTempReleaseRoot({
    readme: `# Sample

## WHAT

Sample package.

## install

\`\`\`bash
npm install @t3x-dev/sample
\`\`\`
`,
  });

  const result = validateReleaseSurface({ rootDir });

  assert.deepEqual(result.errors, [
    '@t3x-dev/sample README missing required sections: why, sample',
  ]);
});

test('release surface warns for pending access mismatches', () => {
  const rootDir = makeTempReleaseRoot({
    entry: {
      publish_state: 'pending',
      access: 'public',
    },
    packageJson: {
      publishConfig: {
        access: 'restricted',
      },
    },
  });

  const result = validateReleaseSurface({ rootDir });

  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings, [
    '@t3x-dev/sample publishConfig.access is restricted, pending target is public',
  ]);
});

test('release surface fails for applied access mismatches', () => {
  const rootDir = makeTempReleaseRoot({
    entry: {
      publish_state: 'applied',
      access: 'public',
    },
    packageJson: {
      publishConfig: {
        access: 'restricted',
      },
    },
  });

  const result = validateReleaseSurface({ rootDir });

  assert.deepEqual(result.errors, [
    '@t3x-dev/sample publishConfig.access is restricted, expected public because publish_state is applied',
  ]);
});

function makeTempReleaseRoot({ entry = {}, packageJson = {}, readme = defaultReadme() } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 't3x-release-surface-'));
  const packageDir = join(dir, 'packages/sample');
  mkdirSync(packageDir, { recursive: true });
  mkdirSync(join(dir, 'release'), { recursive: true });

  const packageName = '@t3x-dev/sample';
  const surfaceEntry = {
    name: packageName,
    path: 'packages/sample',
    access: 'restricted',
    publish_state: 'applied',
    npm_publish: true,
    release_train: 'active',
    stability_tier: 'alpha',
    readme_required: true,
    api_extractor: false,
    why: 'Fixture package.',
    ...entry,
  };

  writeFileSync(
    join(packageDir, 'package.json'),
    `${JSON.stringify(
      {
        name: packageName,
        publishConfig: {
          access: 'restricted',
        },
        ...packageJson,
      },
      null,
      2
    )}\n`
  );

  if (readme !== null) {
    writeFileSync(join(packageDir, 'README.md'), readme);
  }

  writeFileSync(
    join(dir, 'release/surface.yaml'),
    `version: 1
packages:
  - name: "${surfaceEntry.name}"
    path: ${surfaceEntry.path}
    access: ${surfaceEntry.access}
    publish_state: ${surfaceEntry.publish_state}
    npm_publish: ${surfaceEntry.npm_publish}
    release_train: ${surfaceEntry.release_train}
    stability_tier: ${surfaceEntry.stability_tier}
    readme_required: ${surfaceEntry.readme_required}
    api_extractor: ${surfaceEntry.api_extractor}
    why: ${surfaceEntry.why}
`
  );
  writeFileSync(
    join(dir, 'RELEASE.md'),
    `# Release

## NPM Release Packages

| Package | Path | Access | Tier | Publish State | Release Train | Why Published |
|---|---|---|---|---|---|---|
| \`${packageName}\` | \`packages/sample\` | restricted | alpha | applied | active | Fixture package. |
`
  );

  return pathToFileURL(`${dir}/`);
}

function defaultReadme() {
  return `# Sample

## What

Sample package.

## Why

It is used by release surface tests.

## Install

\`\`\`bash
npm install @t3x-dev/sample
\`\`\`

## Sample

\`\`\`bash
node sample.js
\`\`\`
`;
}
