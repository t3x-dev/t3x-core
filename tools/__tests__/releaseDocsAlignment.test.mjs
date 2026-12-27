import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { findVersionProblems } from '../lib/readmeVersions.mjs';
import { validateReleaseDocsAlignment } from '../lib/releaseDocsAlignment.mjs';

test('release-facing docs stay aligned with package versions and release surface', async () => {
  const result = await validateReleaseDocsAlignment();
  const packageJson = JSON.parse(await readFile('apps/local/package.json', 'utf8'));

  assert.deepEqual(result.errors, []);
  assert.equal(result.expectedVersion, packageJson.version);
});

test('product pages left behind by a product or package release are reported', async () => {
  const readme = await readFile('README.md', 'utf8');
  const developerPage = await readFile('docs/developers.md', 'utf8');
  const { version: productVersion } = JSON.parse(
    await readFile('release/product-version.json', 'utf8')
  );
  const yops = JSON.parse(await readFile('packages/yops/package.json', 'utf8'));
  const problems = (overrides) =>
    findVersionProblems({
      readme,
      developerPage,
      productVersion,
      packages: [{ name: yops.name, version: yops.version }],
      ...overrides,
    }).join('\n');

  assert.equal(problems(), '');
  assert.match(problems({ productVersion: '99.0.0' }), /README\.md does not match T3X v99/);
  assert.match(problems({ productVersion: '99.0.0' }), /developers\.md does not match T3X v99/);
  assert.match(
    problems({ packages: [{ name: yops.name, version: '99.0.0' }] }),
    /developers\.md does not match/
  );
  assert.match(
    problems({ packages: [{ name: '@t3x-dev/unlisted', version: '1.0.0' }] }),
    /must give a version for @t3x-dev\/unlisted/
  );
});
