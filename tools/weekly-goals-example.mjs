import assert from 'node:assert/strict';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { commitLinkedExample } from './lib/commit-linked-example.mjs';
import { toContent } from './official-projects.mjs';

const { values } = parseArgs({
  options: {
    api: { type: 'string' },
    namespace: { type: 'string' },
    receipt: { type: 'string' },
  },
});
if (!values.api || !values.namespace || !values.receipt || !process.env.T3X_TOKEN)
  throw new Error('Set T3X_TOKEN and supply --api, --namespace and --receipt.');
const url = new URL(values.api);
if (
  url.search ||
  url.hash ||
  url.username ||
  url.password ||
  !url.pathname.match(/\/api\/v1\/?$/) ||
  !(
    url.protocol === 'https:' ||
    (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  )
)
  throw new Error(
    'Use an HTTPS API (or localhost) ending in /api/v1 without embedded credentials.'
  );
const api = url.href.replace(/\/$/, '');
const namespace = values.namespace;
const receipt = resolve(values.receipt);
const pack = JSON.parse(
  await readFile(
    new URL('../examples/official-projects/weekly-goals/project.json', import.meta.url),
    'utf8'
  )
);
const canonicalName = namespace + '/' + pack.slug;
const version = '1.0.0';
const marker = 'weekly-goals-public/v1';
const title = 'Week 38 · Weekly goals';
const readme =
  '# Weekly goals\n\n' +
  pack.description +
  '\n\nOpen the published Content snapshot to see which goals were completed in Week 38. The Schema version describes the title, goal and completion fields.\n';
let state = { api, namespace, example: marker, authoring: {} };
try {
  state = JSON.parse(await readFile(receipt, 'utf8'));
  assert.equal(state.api, api, 'Receipt belongs to another API');
  assert.equal(state.namespace, namespace, 'Receipt belongs to another namespace');
  assert.equal(state.example, marker, 'Receipt belongs to another example');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
async function save() {
  const tmp = receipt + '.' + process.pid + '.tmp';
  await writeFile(tmp, JSON.stringify(state, null, 2) + '\n', { mode: 0o600 });
  await rename(tmp, receipt);
}
async function request(method, path, body, guest = false) {
  const response = await fetch(api + path, {
    method,
    redirect: 'error',
    signal: AbortSignal.timeout(60000),
    headers: {
      ...(guest ? {} : { Authorization: 'Bearer ' + process.env.T3X_TOKEN }),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const result = await response.json();
  if (!response.ok || !result.success)
    throw new Error(
      method +
        ' ' +
        path +
        ' (' +
        response.status +
        '): ' +
        (result.error?.message || response.statusText)
    );
  return result.data;
}

await save();
if (!state.projectId) {
  const project = await request('POST', '/projects', {
    namespace,
    name: pack.slug,
    tags: pack.tags,
    metadata: { description: pack.description, example: marker },
  });
  state.projectId = project.project_id;
  await save();
}
const projectPath = '/projects/' + encodeURIComponent(state.projectId);
const project = await request('GET', projectPath);
assert.equal(project.namespace, namespace, 'Project moved outside the publishing space');
assert.equal(project.metadata?.example, marker, 'Receipt no longer identifies this example');
if (!state.publicProject) {
  if (project.visibility === 'private') {
    await request('PUT', projectPath, { repository_profile: { readme, tags: pack.tags } });
    await request('PUT', projectPath + '/visibility', {
      visibility: 'public',
      expected_visibility: 'private',
      confirm_publication: true,
    });
  } else assert.equal(project.visibility, 'public', 'Project visibility changed');
  state.publicProject = true;
  await save();
} else assert.equal(project.visibility, 'public', 'Example was made private; stopping.');

if (!state.workspace) {
  state.workspace = await request('POST', projectPath + '/workspaces', {
    ref: 'main',
    expected_head: null,
    request_id: 'weekly-goals-example-v1',
  });
  await save();
}
const workspaceId = state.workspace.workspace_id;
// A separate workspace holds the fixture used by Schema publication's content-impact check.
if (!state.schemaWorkspace) {
  await request('POST', '/branches', {
    project_id: state.projectId,
    name: 'schema-example',
    parent_branch: 'main',
  });
  state.schemaWorkspace = await request('POST', projectPath + '/workspaces', {
    ref: 'schema-example',
    expected_head: null,
    request_id: 'weekly-goals-schema-workspace-v1',
  });
  await save();
}
if (!state.release) {
  const schemaWs =
    projectPath + '/workspaces/' + encodeURIComponent(state.schemaWorkspace.workspace_id);
  const authoring = schemaWs + '/authoring';
  let draft = await request('GET', authoring);
  const sample = { candidate: pack.initial };
  if (Object.keys(draft.current).length === 0) {
    await request('POST', authoring + '/actions', {
      expected_ref_head: null,
      expected_workspace_revision: draft.workspaceRevision,
      expected_revision: draft.compositionRevision,
      request_id: 'weekly-goals-schema-sample-v1',
      reason: 'Validate the Weekly Goals definition with its initial sample.',
      operations: [{ set: { path: 'candidate', value: pack.initial } }],
    });
    draft = await request('GET', authoring);
  }
  assert.deepEqual(draft.current, sample, 'Preserve existing schema-example edits');
  const compose = schemaWs + '/schema-composition';
  const spec = {
    apiVersion: 't3x.dev/yschema-composition/v2',
    id: 'weekly-goals-example',
    revision: 0,
    status: 'draft',
    modules: [{ ...pack.companionSchema, presentationOrder: 10 }],
  };
  const current = await request('GET', compose);
  const saved =
    current.composition ??
    (
      await request('PUT', compose, {
        composition: spec,
        if_revision: current.workspaceRevision,
      })
    ).composition;
  assert.deepEqual({ ...saved, revision: 0 }, spec, 'Preserve the saved composition');
  const checked = await request('POST', projectPath + '/yschema/compositions/preview', saved);
  const published = await request('POST', compose + '/publish', {
    composition_revision: saved.revision,
    composition_hash: checked.compositionHash,
    visibility: 'community',
    canonical_name: canonicalName,
    version,
    title: 'Weekly goals schema',
    description: pack.description,
    tags: pack.tags,
  });
  state.release = {
    canonicalName: published.canonicalName,
    version: published.version,
    hash: published.artifactHash,
  };
  await save();
}
const release = state.release;
if (!state.commitDigest) {
  state.commitDigest = await commitLinkedExample({
    request,
    projectId: state.projectId,
    workspaceId,
    release,
    demonstration: pack.demonstration.value,
    save,
    state: state.authoring,
  });
  await save();
}
const ref = { canonicalName, version, artifactHash: release.hash };
const metadata = {
  title,
  summary: 'Two goals for Week 38, with one checked off and one still open.',
  tags: pack.tags,
  commitDigest: state.commitDigest,
};
if (!state.snapshotId) {
  const preview = await request('POST', projectPath + '/content-snapshots/preview', metadata);
  assert.equal(preview.publication.sourceProject?.projectId, state.projectId);
  assert.equal(preview.publication.schemaStatus, 'bound');
  assert.deepEqual(preview.publication.schemaRelease, ref);
  const rootKey = preview.publication.body.trees[0]?.key;
  assert.ok(rootKey, 'Content must have a root');
  assert.deepEqual(preview.publication.body, toContent({ [rootKey]: pack.demonstration.value }));
  const record = await request('POST', projectPath + '/content-snapshots', {
    ...metadata,
    previewDigest: preview.previewDigest,
  });
  assert.equal(record.status, 'published', 'The example was withdrawn; stopping.');
  state.snapshotId = record.snapshotId;
  state.bodyHash = preview.publication.bodyHash;
  await save();
}
const guest = (path) => request('GET', '/public/explore/' + path, undefined, true);
const query = new URLSearchParams({ canonicalName, version, expectedHash: release.hash });
const [detail, schema, introduction, schemas, snapshots] = await Promise.all([
  guest('content/' + state.snapshotId),
  guest('schema-release?' + query),
  guest('projects/' + state.projectId),
  guest(
    'catalog?' + new URLSearchParams({ publicSourceProjectId: state.projectId, q: canonicalName })
  ),
  guest('content?' + new URLSearchParams({ projectId: state.projectId, q: title })),
]);
assert.equal(introduction.projectId, state.projectId);
assert.equal(detail.bodyHash, state.bodyHash);
assert.deepEqual(detail.body, toContent({ [detail.body.trees[0].key]: pack.demonstration.value }));
assert.equal(detail.sourceProject?.projectId, state.projectId);
assert.deepEqual(detail.schemaRelease, ref);
assert.equal(schema.artifactHash, release.hash);
assert.ok(schemas.items.some((item) => item.release.hash === release.hash));
assert.ok(snapshots.items.some((item) => item.snapshotId === state.snapshotId));
console.log(
  JSON.stringify(
    {
      project: '/explore/browse?project=' + state.projectId,
      schema: '/explore/schemas/' + canonicalName + '/' + version,
      content: '/explore/content/' + state.snapshotId,
    },
    null,
    2
  )
);
