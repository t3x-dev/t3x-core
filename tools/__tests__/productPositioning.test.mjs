import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../../', import.meta.url);

function readText(path) {
  return readFileSync(new URL(path, root), 'utf8');
}

test('root README gives the idea and leaves technical detail to the developer page', () => {
  const readme = readText('README.md');
  const { scripts: rootScripts } = JSON.parse(readText('package.json'));

  assert.match(readme, /Say what should change\. Stay in control of what does\./);
  assert.match(readme, /If it keeps changing, use T3X\./);
  assert.match(readme, /change engine/);
  assert.match(readme, /## When to use T3X/);
  // Say so in the README until infrastructure support ships.
  assert.match(
    readme,
    /Docker Compose support is partial today, and Kubernetes\s+support is not available yet/
  );
  assert.match(readme, /\(docs\/developers\.md\)/);
  assert.match(readme, /## Run it on your computer/);
  for (const script of readme.match(/pnpm dev:\w+/g) ?? []) {
    assert.ok(
      rootScripts[script.slice('pnpm '.length)],
      `README.md uses missing script: ${script}`
    );
  }
  assert.doesNotMatch(readme, /YOps|YSchema|deterministic/);
});

test('the developer page states coverage without exposing internal architecture', () => {
  const page = readText('docs/developers.md');

  // Kubernetes and full Compose coverage are goals, not shipped behavior.
  assert.match(page, /\| Kubernetes manifests \| Not yet \|/);
  assert.match(page, /does not validate items inside lists/i);
  assert.match(page, /remain internal\s+or preview surfaces and may change/);
  assert.doesNotMatch(page, /State, Effect, Statement, and CommitV2/);
  assert.doesNotMatch(page, /Result = Replay\(Base, DefinitionOf\(Effect\)\)/);
  assert.doesNotMatch(page, /Git for structured AI work/);
  assert.doesNotMatch(page, /T3X is a standalone engine for YAML-structured context/);
});

test('docs README starts from the plain product frame', () => {
  const docsReadme = readText('docs/README.md');

  assert.match(docsReadme, /version control for structured state/i);
  assert.match(docsReadme, /review,\s+validate, and commit changes/i);
  assert.doesNotMatch(docsReadme, /Result = Replay\(Base, DefinitionOf\(Effect\)\)/);
  assert.doesNotMatch(docsReadme, /Propose -> Verify\* -> Decide -> Commit\?/);
});

test('public first-impression surfaces avoid the retired meaning-first frame', () => {
  const surfaces = [
    'README.md',
    'docs/README.md',
    'docs/developers.md',
    'apps/cli/README.md',
    'apps/local/README.md',
    'apps/web/README.md',
    'packages/yops/README.md',
    'apps/web/src/app/page.tsx',
    'apps/web/src/app/onboarding/namespace/page.tsx',
    'apps/web/src/components/onboarding/PersonalNamespaceOnboarding.tsx',
    'apps/web/src/components/workspaces/WorkspaceComposeReviewSurface.tsx',
    'tools/screenshot-demo.mjs',
  ];
  const oldPhrases = [
    /GitHub for structured meaning/i,
    /Git for Meaning/i,
    /structured meaning/i,
    /Source -> Meaning -> Commit/i,
    /source becomes meaning/i,
    /applied meaning/i,
    /reviewed meaning/i,
    /semantic tree content/i,
    /What should T3X make sense of\?/i,
    /semantic version control for AI conversations/i,
    /semantic version control system/i,
  ];

  for (const surface of surfaces) {
    const text = readText(surface);
    for (const phrase of oldPhrases) {
      assert.doesNotMatch(text, phrase, `${surface} still contains ${phrase}`);
    }
  }
});

test('release policy documents the public alpha package surface', () => {
  const releaseFlow = readText('.github/release-flow.md');

  assert.match(releaseFlow, /public alpha/i);
  assert.doesNotMatch(releaseFlow, /restricted alpha/i);
});
