import assert from 'node:assert/strict';
import { test } from 'node:test';
import { importProjects, loadProjects, toContent } from '../official-projects.mjs';

test('official examples retain their complete values through node conversion', async () => {
  const fromNode = (n) =>
    Object.fromEntries([
      ...Object.entries(n.slots),
      ...n.children.map((c) => [c.key, fromNode(c)]),
    ]);
  const projects = await loadProjects();
  assert.equal(projects.length, 30);
  for (const project of projects) {
    for (const value of [project.initial, project.demonstration.value]) {
      const restored = Object.fromEntries(toContent(value).trees.map((n) => [n.key, fromNode(n)]));
      assert.deepEqual(restored, value);
    }
    assert.notDeepEqual(project.initial, project.demonstration.value);
    assert.match(project.presentation.readme, /sample content/);
    const png = Buffer.from(project.presentation.resources[0].base64, 'base64');
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(png.readUInt32BE(16), 256);
    assert.equal(png.readUInt32BE(20), 256);
  }
});

test('rejects unsupported native roots instead of silently dropping their data', () => {
  for (const value of [null, [], 'scalar', { name: 'CI', jobs: {} }, { on: ['push'] }])
    assert.throws(() => toContent(value), /mapping/);
});

test('refuses an existing canonical name on a later page before writing', async () => {
  const pack = (await loadProjects()).filter((p) => p.slug === 'weekly-goals');
  const calls = [];
  const request = async (path) => {
    calls.push(path);
    if (path === '/namespaces/t3x-dev') return { kind: 'organization', slug: 't3x-dev' };
    if (path.endsWith('offset=0')) return { projects: Array(100).fill({ name: 'Other' }) };
    if (path.endsWith('offset=100')) return { projects: [{ name: 'weekly-GOALS' }] };
    assert.fail(path);
  };
  await assert.rejects(
    importProjects(pack, { projects: {} }, request, assert.fail),
    /already exists/
  );
  assert.equal(calls.length, 3);
});

test('initializes the repository profile and resumes without rewriting profiles or commits', async () => {
  const project = (await loadProjects()).find((p) => p.slug === 'weekly-goals');
  const receipt = { namespace: 't3x-dev', projects: {} };
  const profile = { readme: '', tags: [] };
  const writes = [];
  let repository;
  let head = null;
  const request = async (path, body, method) => {
    if (body) writes.push(path);
    if (path === '/namespaces/t3x-dev') return { kind: 'organization', slug: 't3x-dev' };
    if (path.startsWith('/projects?')) return { projects: repository ? [repository] : [] };
    if (path === '/projects') {
      assert.equal(body.name, 'Weekly-goals');
      repository = { ...body, repository_profile: profile, project_id: 'p' };
      return repository;
    }
    if (path === '/projects/p') {
      if (body) {
        assert.equal(method, 'PUT');
        Object.assign(profile, body.repository_profile);
      }
      return repository;
    }
    if (path.endsWith('/presentation-authoring')) return { head };
    if (path === '/commits') {
      assert.equal(body.expected_head, head);
      head = head ? 'second' : 'first';
      return { commit: { digest: head } };
    }
    if (path === `/projects/p/commits/${head}/presentation`) return {};
    assert.fail(path);
  };
  await importProjects([project], receipt, request, () => {});
  assert.deepEqual(profile, { readme: project.presentation.readme, tags: project.tags });
  assert.deepEqual(writes, [
    '/projects',
    '/projects/p',
    '/commits',
    '/projects/p/commits/first/presentation',
    '/commits',
    '/projects/p/commits/second/presentation',
  ]);
  writes.length = 0;
  profile.readme = 'Edited by the owner';
  // Receipts from the prior importer have no profile marker.
  delete receipt.projects[project.slug].profile;
  await importProjects([project], receipt, request, () => {});
  assert.deepEqual(writes, []);
  assert.equal(profile.readme, 'Edited by the owner');
  assert.equal(receipt.projects[project.slug].profile, true);
});
