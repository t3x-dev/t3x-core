import assert from 'node:assert/strict';
import test from 'node:test';
import { initializeWeeklyGoalsExample } from '../weekly-goals-example.mjs';

const api = 'https://example.test/api/v1';
const namespace = 'example-studio';
const slug = 'weekly-goals';
const marker = 'weekly-goals-public/v1';
const addressPath = '/repositories/' + namespace + '/' + slug;
const projectPath = '/projects/proj_weekly';

function success(data) {
  return Response.json({ success: true, data });
}

function failure(status, code) {
  return Response.json({ success: false, error: { code, message: code } }, { status });
}

function installer(initialReceipt = null) {
  let receipt = initialReceipt;
  return {
    run: () =>
      initializeWeeklyGoalsExample({
        api,
        namespace,
        token: 'test-token',
        readReceipt: () => structuredClone(receipt),
        writeReceipt: (state) => {
          receipt = structuredClone(state);
        },
      }),
    receipt: () => receipt,
  };
}

test('recovers its project after the create response is lost', async (t) => {
  const install = installer();
  let project;
  let creates = 0;
  const writes = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const path = url.slice(api.length);
    if (init.method !== 'GET') writes.push([init.method, path]);
    if (path === addressPath)
      return project ? success({ project_id: project.project_id }) : failure(404, 'NOT_FOUND');
    if (path === '/projects' && init.method === 'POST') {
      creates++;
      const body = JSON.parse(init.body);
      assert.ok(install.receipt().creationId);
      assert.equal(body.metadata.exampleCreationId, install.receipt().creationId);
      assert.equal(body.initialize_readme, true);
      assert.ok(body.tags.includes('planning'));
      project = { ...body, project_id: 'proj_weekly', visibility: 'private' };
      throw new Error('lost create response');
    }
    if (path === projectPath && init.method === 'GET') return success(project);
    if (path === projectPath + '/visibility' && init.method === 'PUT') {
      assert.equal(install.receipt().publicationRequested, true);
      throw new Error('reached visibility update');
    }
    assert.fail('Unexpected request: ' + init.method + ' ' + path);
  });
  await assert.rejects(install.run(), /lost create response/);
  assert.equal(install.receipt().projectId, undefined);
  await assert.rejects(install.run(), /reached visibility update/);
  assert.equal(creates, 1);
  assert.equal(install.receipt().projectId, project.project_id);
  assert.deepEqual(writes, [
    ['POST', '/projects'],
    ['PUT', projectPath + '/visibility'],
  ]);
});

test('does not republish after a lost visibility response and a later change to private', async (t) => {
  const install = installer({
    api,
    namespace,
    example: marker,
    projectId: 'proj_weekly',
    publicationRequested: false,
  });
  let visibility = 'private';
  let attempts = 0;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url === api + projectPath && init.method === 'GET')
      return success({
        project_id: 'proj_weekly',
        namespace,
        name: slug,
        visibility,
        metadata: { example: marker },
      });
    assert.equal(url, api + projectPath + '/visibility');
    assert.equal(init.method, 'PUT');
    attempts++;
    assert.equal(install.receipt().publicationRequested, true);
    visibility = 'public';
    throw new Error('lost visibility response');
  });
  await assert.rejects(install.run(), /lost visibility response/);
  assert.equal(visibility, 'public');
  visibility = 'private';
  await assert.rejects(install.run(), /publication may already have been requested/);
  assert.equal(attempts, 1);
  assert.equal(visibility, 'private');
});

test('resumes when the requested visibility change succeeded and the project is public', async (t) => {
  const install = installer({
    api,
    namespace,
    example: marker,
    projectId: 'proj_weekly',
    publicationRequested: true,
  });
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url === api + projectPath && init.method === 'GET')
      return success({
        project_id: 'proj_weekly',
        namespace,
        name: slug,
        visibility: 'public',
        metadata: { example: marker },
      });
    assert.equal(url, api + projectPath + '/workspaces');
    assert.equal(init.method, 'POST');
    throw new Error('reached workspace setup');
  });
  await assert.rejects(install.run(), /reached workspace setup/);
  assert.equal(install.receipt().publicProject, true);
});

test('old receipts with an uncertain publication keep a private project private', async (t) => {
  const install = installer({ api, namespace, example: marker, projectId: 'proj_weekly' });
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, api + projectPath);
    assert.equal(init.method, 'GET');
    return success({
      project_id: 'proj_weekly',
      namespace,
      name: slug,
      visibility: 'private',
      metadata: { example: marker },
    });
  });
  await assert.rejects(install.run(), /publication may already have been requested/);
});

test('refuses a user repository carrying the same name and generic example marker', async (t) => {
  const install = installer();
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(init.method, 'GET');
    if (url === api + addressPath) return success({ project_id: 'proj_weekly' });
    assert.equal(url, api + projectPath);
    return success({
      project_id: 'proj_weekly',
      namespace,
      name: slug,
      metadata: { example: marker },
    });
  });
  await assert.rejects(install.run(), /does not belong to this installation/);
  assert.equal(install.receipt().projectId, undefined);
});

test('existing receipts still use the recorded identity and preserve later privacy changes', async (t) => {
  const install = installer({
    api,
    namespace,
    example: marker,
    projectId: 'proj_weekly',
    publicProject: true,
  });
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(init.method, 'GET');
    assert.equal(url, api + projectPath);
    return success({
      project_id: 'proj_weekly',
      namespace,
      name: slug,
      visibility: 'private',
      metadata: { example: marker },
    });
  });
  await assert.rejects(install.run(), /made private/);
});
