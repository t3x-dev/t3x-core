import { PortableArtifactSchema } from '@t3x-dev/api-client';
import type { ApiKey } from '@t3x-dev/core';
import * as storage from '@t3x-dev/storage';
import {
  type AnyDB,
  findProjectOrigin,
  findWorkspaceDraft,
  findWrittenFieldOrder,
  getTransitionRefHead,
  getVerifiedTransitionCommitGraph,
  insertPersonalNamespace,
  permanentDeleteProject,
  projectGrants,
  projects,
  saveWrittenFieldOrder,
  users,
} from '@t3x-dev/storage';
import { normalizeYSchemaObject } from '@t3x-dev/yschema';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createBranchWorkspace } from '../lib/branch-workspace';
import { schemaEcosystemStarters } from '../lib/schema-ecosystem-starters';
import { featuredSchemaStarters } from '../lib/schema-featured-starters';
import {
  publishWorkspaceAuthoringAction,
  readWorkspaceAuthoring,
} from '../lib/workspace-authoring';
import { prepareWorkspaceAuthoringReview } from '../lib/workspace-authoring-review';
import { readCommittedSchemaBinding } from '../lib/workspace-schema-review';
import { ensureBuiltInYSchemaArtifacts } from '../lib/yschema-artifact-registry';
import { authMiddleware } from '../middleware/auth';
import { commitRoutes } from '../routes/commits.openapi';
import { exploreRoutes } from '../routes/explore.openapi';
import { projectFileRoutes } from '../routes/project-files.openapi';
import { projectRoutes } from '../routes/projects.openapi';
import { shareRoutes } from '../routes/share.openapi';
import type { AppEnv } from '../types';
import { setupTestDB } from './setup';

let db: AnyDB;
vi.mock('../lib/db', () => ({ getDB: async () => db }));

describe('starting a project from something public', () => {
  let cleanup: () => Promise<void>;
  const originalAuth = process.env.AUTH_DISABLED;
  const owner = 'user_template';
  const checklist = schemaEcosystemStarters.find(
    ({ canonicalName }) => canonicalName === 't3x/care-checklist'
  )!;

  function signedIn(userId: string) {
    const client = new Hono();
    const apiKey: ApiKey = {
      id: `ak_${userId}`,
      user_id: userId,
      project_id: null,
      principal_kind: 'human',
      transition_scopes: [],
      key_prefix: 'test',
      name: 'test',
    };
    client.use('*', async (c, next) => {
      c.set('apiKey', apiKey);
      return next();
    });
    client.route('/', exploreRoutes);
    return client;
  }
  const app = signedIn(owner);
  app.route('/', projectRoutes);
  app.route('/', projectFileRoutes);
  app.route('/', commitRoutes);
  app.route('/', shareRoutes);

  async function create(name: string, template: Record<string, unknown>, more = {}) {
    const response = await app.request('/v1/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, template, ...more }),
    });
    return { status: response.status, ...(await response.json()) };
  }
  async function committed(projectId: string) {
    const { head } = await getTransitionRefHead(db, { projectId, refName: 'main' });
    const graph = await getVerifiedTransitionCommitGraph(db, projectId, head!);
    return { head, graph: graph!, schema: await readCommittedSchemaBinding(db, projectId, head!) };
  }

  beforeAll(async () => {
    process.env.AUTH_DISABLED = 'false';
    ({ db, cleanup } = await setupTestDB());
    await db.insert(users).values([{ id: owner }]);
    await insertPersonalNamespace(db, { slug: 'template-owner', ownerUserId: owner });
    await ensureBuiltInYSchemaArtifacts(db);
  });
  afterAll(async () => {
    if (originalAuth === undefined) delete process.env.AUTH_DISABLED;
    else process.env.AUTH_DISABLED = originalAuth;
    await cleanup?.();
  });

  it('gives every part of a project with a schema its own lasting address', async () => {
    const { data } = await create('Our-addresses', {
      name: checklist.canonicalName,
      version: checklist.version,
      with_content: true,
    });
    const { head } = await committed(data.project_id);
    const read = async (path: string) => {
      const query = new URLSearchParams({ path, commit: head! });
      const response = await app.request(`/v1/projects/${data.project_id}/file?${query}`);
      return { status: response.status, data: (await response.json()).data };
    };
    const path = 'care_checklist/items';
    expect(await read(path)).toEqual({
      status: 200,
      data: { path, moved: false, commit: head, value: checklist.starter.items },
    });
    expect((await read('care_checklist/missing')).status).toBe(404);
  });

  it('exports a version together with the schema it was committed under', async () => {
    const template = { name: checklist.canonicalName, version: checklist.version };
    const { data } = await create('Our-bundle', { ...template, with_content: true });
    const { head, schema } = await committed(data.project_id);
    const read = (extra = '') =>
      app.request(
        `/v1/commits/${encodeURIComponent(head!)}/export?project_id=${data.project_id}&format=bundle${extra}`
      );
    const response = await read();
    expect(response.status).toBe(200);
    const file = PortableArtifactSchema.parse((await response.json()).data);
    expect(file.sourceCommit.digest).toBe(head);
    expect(JSON.parse(file.content)).toMatchObject({
      sourceCommit: { digest: head },
      schemaSnapshot: { schemaHash: schema!.schemaHash, definition: schema!.definition },
    });
    expect(file.content).toContain('care_checklist');
    expect((await read('&scope=document')).status).toBe(400);
    expect((await read(`&state_digest=sha256:${'a'.repeat(64)}`)).status).toBe(409);
  });

  it('gives every file of a template its own lasting address', async () => {
    const meeting = schemaEcosystemStarters.find(
      ({ canonicalName }) => canonicalName === 't3x/weekly-meeting'
    )!;
    const { data } = await create('Our-meeting', {
      name: meeting.canonicalName,
      version: meeting.version,
      with_content: true,
    });
    const { head } = await committed(data.project_id);
    const read = async (path: string) => {
      const query = new URLSearchParams({ path, commit: head! });
      const response = await app.request(`/v1/projects/${data.project_id}/file?${query}`);
      return { status: response.status, data: (await response.json()).data };
    };
    const path = 'weekly_meeting/weeks/2027-w01.yaml';
    expect(await read(path)).toEqual({
      status: 200,
      data: {
        path,
        moved: false,
        commit: head,
        value: (meeting.starter.weeks as Record<string, unknown>)['2027-w01.yaml'],
      },
    });
    expect((await read('weekly_meeting/weeks/2027-w99.yaml')).status).toBe(404);
  });

  it('keeps the fields of every finished template in the order they were written', async () => {
    for (const { canonicalName, version, starter } of featuredSchemaStarters) {
      const slug = canonicalName.slice(canonicalName.indexOf('/') + 1);
      const { data } = await create(`Order-${slug}`, {
        name: canonicalName,
        version,
        with_content: true,
      });
      for (const [name, value] of Object.entries(starter)) {
        const path = `${slug.replaceAll('-', '_')}/${name}`;
        const response = await app.request(
          `/v1/projects/${data.project_id}/file?${new URLSearchParams({ path })}`
        );
        const shown = (await response.json()).data?.value;
        expect(JSON.stringify(shown), path).toBe(JSON.stringify(value));
      }
    }
  });

  it('writes pages, public links and Markdown in that order too', async () => {
    const trip = featuredSchemaStarters.find((one) => one.canonicalName === 't3x/trip-plan')!;
    const { data } = await create('Order-on-pages', {
      name: trip.canonicalName,
      version: trip.version,
      with_content: true,
    });
    const { head } = await committed(data.project_id);
    const files = await Promise.all(
      ['html', 'markdown'].map(async (format) => {
        const query = new URLSearchParams({ project_id: data.project_id, format });
        const response = await app.request(
          `/v1/commits/${encodeURIComponent(head!)}/export?${query}`
        );
        return (await response.json()).data.content as string;
      })
    );
    const link = await app.request('/v1/share', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entity_type: 'commit', entity_id: head, project_id: data.project_id }),
    });
    const { token } = (await link.json()).data;
    files.push((await (await app.request(`/v1/share/${token}`)).json()).data.page);
    for (const file of files) {
      const [start, end] = [file.search(/\bstart\b/i), file.search(/\bend\b/i)];
      expect(start).toBeGreaterThan(0);
      expect(start).toBeLessThan(end);
    }
  });

  it('starts with the finished example, its rules and a checkpoint', async () => {
    const { status, data, error } = await create('Our-checklist', {
      name: checklist.canonicalName,
      version: checklist.version,
      with_content: true,
    });
    expect({ status, error }).toEqual({ status: 201, error: undefined });
    const { head, graph, schema } = await committed(data.project_id);
    expect(graph.proposal.actor).toEqual({ kind: 'human', id: `user:${owner}` });
    expect(graph.commit.parents).toEqual([]);
    expect(schema).toMatchObject({
      status: 'bound',
      bindings: [{ rootKey: 'care_checklist', schemaName: 't3x/care-checklist' }],
    });
    expect(normalizeYSchemaObject(schema!.definition).nodes).toMatchObject(
      Object.fromEntries(Object.keys(checklist.contribution.nodes!).map((key) => [key, {}]))
    );
    expect(await findProjectOrigin(db, data.project_id)).toMatchObject({
      sourceKind: 'template',
      sourceName: 't3x/care-checklist',
      sourceVersion: checklist.version,
      withContent: true,
      checkpointCommit: head,
    });
    const read = await (await app.request(`/v1/projects/${data.project_id}`)).json();
    expect(read.data.started_from).toEqual({
      kind: 'template',
      name: 't3x/care-checklist',
      version: checklist.version,
      title: 'Care checklist',
      with_content: true,
      checkpoint_commit: head,
    });
    // The person's own Workspace is open on that commit, with nothing left to review.
    expect(
      await readWorkspaceAuthoring(db, {
        projectId: data.project_id,
        workspaceId: `workspace_branch:main:human:${owner}`,
      })
    ).toMatchObject({ basis: { refHead: head }, compositionRevision: 0 });
  });

  it('keeps the order of the sections and brings the introduction along', async () => {
    const trip = schemaEcosystemStarters.find(
      ({ canonicalName }) => canonicalName === 't3x/trip-plan'
    )!;
    const template = { name: trip.canonicalName, version: '1.0.0', with_content: true };
    const { data } = await create('Our-trip', template);
    const { graph } = await committed(data.project_id);
    const root = (graph.state.value as { content: { trees: { children: { key: string }[] }[] } })
      .content.trees[0]!;
    expect(root.children.map(({ key }) => key)).toEqual(Object.keys(trip.starter));
    expect(data).toMatchObject({
      metadata: { description: trip.description },
      repository_profile: { readme: trip.readme, tags: ['planning', 'travel'] },
    });
    const own = await create('Our-other-trip', template, {
      metadata: { description: 'Two weeks in May' },
      tags: ['family'],
    });
    expect(own.data).toMatchObject({
      metadata: { description: 'Two weeks in May' },
      repository_profile: { readme: trip.readme, tags: ['family'] },
    });
  });

  it('goes on like any other project: the next change is checked, and a branch keeps the rules', async () => {
    const { data } = await create('Goes-on', {
      name: checklist.canonicalName,
      version: checklist.version,
      with_content: true,
    });
    const scope = {
      projectId: data.project_id,
      workspaceId: `workspace_branch:main:human:${owner}`,
    };
    const actor = { kind: 'human' as const, id: `user:${owner}` };
    const item = `content/trees/[key=care_checklist]/children/[key=items]/children/[key=walk]/slots`;
    const change = async (id: string, value: Record<string, unknown>) => {
      const before = await readWorkspaceAuthoring(db, scope);
      const at = {
        expectedRevision: before.compositionRevision,
        expectedWorkspaceRevision: before.workspaceRevision,
        expectedRefHead: before.basis.refHead,
      };
      await publishWorkspaceAuthoringAction(db, {
        ...scope,
        ...at,
        actionId: id,
        actor,
        channel: 'manual',
        operations: [{ set: { path: item, value: value as never } }],
      });
      const next = await readWorkspaceAuthoring(db, scope);
      const { view } = await prepareWorkspaceAuthoringReview({
        ...scope,
        ...at,
        db,
        requestId: id,
        actor,
        expectedRevision: next.compositionRevision,
        expectedWorkspaceRevision: next.workspaceRevision,
      });
      return view.transition.checks.validation.runs.map(({ predicate }) => predicate.outcome);
    };
    expect(await change('good', { task: 'Walk twice', done: true })).toEqual(['passed']);
    expect(await change('bad', { task: 'Walk twice', done: 'maybe' })).toEqual(['failed']);
    const branch = await createBranchWorkspace(db, {
      projectId: data.project_id,
      name: 'weekend',
      parentBranch: 'main',
    });
    const copy = await findWorkspaceDraft(db, data.project_id, `workspace_branch:${branch.name}`);
    expect(copy?.workspace_state?.schemaBindings).toMatchObject([{ rootKey: 'care_checklist' }]);
  });

  it('starts empty with the same rules', async () => {
    const { status, data } = await create('Only-structure', {
      name: checklist.canonicalName,
      version: checklist.version,
      with_content: false,
    });
    expect(status).toBe(201);
    const { head, graph, schema } = await committed(data.project_id);
    expect(graph.state.value).toEqual({});
    expect(schema).toMatchObject({ status: 'bound' });
    expect(await findProjectOrigin(db, data.project_id)).toMatchObject({
      withContent: false,
      checkpointCommit: head,
    });
  });

  it.each(
    schemaEcosystemStarters.map((item) => [item.canonicalName, item.version])
  )('%s passes its own checks', async (name, version) => {
    const slug = name.split('/')[1];
    const { status, error } = await create(`all-${slug}`, { name, version, with_content: true });
    expect({ status, error }).toEqual({ status: 201, error: undefined });
  });

  const visit = async (path: string) => {
    const response = await app.request(`/v1/public/explore/repositories/${path}`);
    return { status: response.status, ...(await response.json()) };
  };
  const copy = async (name: string, projectId: string, withContent = true) => {
    const response = await app.request('/v1/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, copy: { project_id: projectId, with_content: withContent } }),
    });
    return { status: response.status, ...(await response.json()) };
  };

  it('shows a template as a public project at its own address', async () => {
    const { status, data } = await visit('t3x/care-checklist');
    expect(status).toBe(200);
    expect(data.project).toMatchObject({ namespace: 't3x', name: 'care-checklist', fields: 6 });
    expect(data.values.content.trees[0].key).toBe('care_checklist');
    expect(data.values.schema.definition.nodes).toHaveProperty('items');
    expect(data.values.commits).toMatchObject([{ message: 'Version 1.0.0', who: 't3x' }]);
    expect(data.use).toMatchObject({ kind: 'template', content: true, structure: true });
    expect((await visit('t3x/care-checklist?values=false')).data).toMatchObject({
      values: null,
      use: null,
    });
    expect((await visit('t3x/nothing-here')).status).toBe(404);
  });

  it('keeps the public reading identical as a reader gains and loses repository access', async () => {
    const { data } = await create('Reading', {
      name: checklist.canonicalName,
      version: checklist.version,
      with_content: true,
    });
    const projectId = data.project_id;
    const project = await storage.findProjectById(db, projectId);
    const publish = (publicReading: 'introduction' | 'values') =>
      db
        .update(projects)
        .set({ visibility: 'public', publicReading })
        .where(eq(projects.projectId, projectId));
    const anonymous = new Hono<AppEnv>();
    anonymous.use('*', authMiddleware);
    anonymous.route('/api', exploreRoutes);
    const user = 'outside-reader';
    const reader = signedIn(user);
    const path = '/v1/public/explore/repositories/template-owner/Reading';
    const publicView = async () => (await reader.request(path)).json();
    const access = async () =>
      (await (await reader.request(`/v1/explore/projects/${projectId}`)).json()).data;
    await publish('introduction');
    expect(await publicView()).toMatchObject({ data: { values: null, use: null } });
    await publish('values');
    const response = await anonymous.request('/api' + path);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    const shared = await response.json();
    expect(shared.data.values.content.trees[0].key).toBe('care_checklist');
    expect(shared.data.project.repositoryPath).toBeNull();
    expect(await publicView()).toEqual(shared);
    expect((await access()).repositoryPath).toBeNull();

    const grantId = 'public-reader';
    await db.insert(projectGrants).values({
      grantId,
      projectId,
      namespaceId: project!.namespaceId!,
      principalKind: 'human',
      principalId: user,
      role: 'viewer',
      status: 'active',
    });
    const grant = eq(projectGrants.grantId, grantId);
    for (const role of ['viewer', 'editor', 'admin'] as const) {
      await db.update(projectGrants).set({ role }).where(grant);
      expect((await access()).repositoryPath).toBe(`/project/${projectId}`);
      expect(await publicView()).toEqual(shared);
    }
    await db.update(projectGrants).set({ status: 'revoked', revokedAt: new Date() }).where(grant);
    expect((await access()).repositoryPath).toBeNull();
    expect(await publicView()).toEqual(shared);
    await publish('introduction');
    expect(await publicView()).toMatchObject({ data: { values: null, use: null } });
    await db
      .update(projects)
      .set({ visibility: 'unlisted' })
      .where(eq(projects.projectId, projectId));
    expect((await anonymous.request('/api' + path)).status).toBe(404);
    expect((await reader.request(path)).status).toBe(404);
  });

  it('reads public fields, schema and history from the same main even when the ref moves', async () => {
    const { data: source } = await create('Changing', {
      name: checklist.canonicalName,
      version: checklist.version,
      with_content: true,
    });
    const id = source.project_id;
    const share = (visibility: 'private' | 'public') =>
      db
        .update(projects)
        .set({ visibility, publicReading: visibility === 'public' ? 'values' : 'introduction' })
        .where(eq(projects.projectId, id));
    await share('public');
    const head = await getTransitionRefHead(db, { projectId: id, refName: 'main' });
    // A second lookup by name would see another main.
    const ref = vi
      .spyOn(storage, 'getTransitionRefHead')
      .mockResolvedValueOnce(head)
      .mockResolvedValue({ format: 'empty', head: null, refName: 'main' });
    try {
      const result = await visit('template-owner/Changing');
      expect(result.status).toBe(200);
      expect(result.data.values.content.trees[0].key).toBe('care_checklist');
      expect(result.data.values.schema.definition.nodes).toHaveProperty('items');
      expect(result.data.values.commits[0]?.hash).toBe(head.head);
      expect(result.data.project.updatedAt).toBe(result.data.values.commits[0].at);
      expect(result.data.project.fields).toBe(6);
      expect(ref).toHaveBeenCalledTimes(1);
    } finally {
      ref.mockRestore();
    }
    await share('private');
    expect(await visit('template-owner/Changing')).toEqual(await visit('template-owner/Missing'));
    expect((await copy('Revoked-copy', id)).status).toBe(404);
  });

  it('does not return a public read or finish a copy after sharing is withdrawn during the read', async () => {
    const { data: source } = await create('Withdrawing', {
      name: checklist.canonicalName,
      version: checklist.version,
      with_content: true,
    });
    const id = source.project_id;
    const head = await getTransitionRefHead(db, { projectId: id, refName: 'main' });
    const setSharing = (
      visibility: 'public' | 'private',
      publicReading: 'values' | 'introduction'
    ) => db.update(projects).set({ visibility, publicReading }).where(eq(projects.projectId, id));
    const ref = vi.spyOn(storage, 'getTransitionRefHead');
    async function withdrawDuringRead(visibility: 'private' | 'public') {
      await setSharing('public', 'values');
      ref.mockImplementationOnce(async () => {
        await setSharing(visibility, 'introduction');
        return head;
      });
    }
    try {
      await withdrawDuringRead('public');
      expect((await visit('template-owner/Withdrawing')).data).toMatchObject({
        values: null,
        use: null,
      });
      await withdrawDuringRead('private');
      expect(await visit('template-owner/Withdrawing')).toEqual(
        await visit('template-owner/Missing')
      );
      await withdrawDuringRead('private');
      expect((await copy('Withdrawn-copy', id)).status).toBe(404);
      // The target name is still free because the denied operation rolled back.
      await setSharing('public', 'values');
      expect((await copy('Withdrawn-copy', id)).status).toBe(201);
    } finally {
      ref.mockRestore();
    }
  });

  it('uses any public project the same way, and only what its page shows', async () => {
    const { data: source } = await create('Shared', {
      name: checklist.canonicalName,
      version: checklist.version,
      with_content: true,
    });
    const share = (values: Partial<typeof projects.$inferInsert>) =>
      db.update(projects).set(values).where(eq(projects.projectId, source.project_id));

    expect((await copy('From-private', source.project_id)).status).toBe(404);
    await share({ visibility: 'public', publicReading: 'introduction' });
    expect((await visit('template-owner/Shared')).data.use).toBeNull();
    expect((await copy('From-introduction', source.project_id)).status).toBe(404);

    await share({ publicReading: 'values' });
    expect((await visit('template-owner/Shared')).data.use).toEqual({
      kind: 'project',
      projectId: source.project_id,
      content: true,
      structure: true,
    });
    // Someone wrote these names in another order. One of them is in no shared value.
    const written = [['care_checklist', [['unshared_name'], ['zones'], ['items']]]];
    await saveWrittenFieldOrder(db, source.project_id, written);
    const made = await copy('Mine', source.project_id);
    const taken = JSON.stringify(await findWrittenFieldOrder(db, made.data.project_id));
    expect(taken).toContain('items');
    expect(taken).not.toContain('unshared_name');
    expect(made).toMatchObject({ status: 201, data: { visibility: 'private' } });
    const before = await committed(source.project_id);
    const after = await committed(made.data.project_id);
    expect(after.graph.state.value).toEqual(before.graph.state.value);
    expect(after.schema).toMatchObject({
      status: 'bound',
      bindings: [{ rootKey: 'care_checklist' }],
    });
    expect(await findProjectOrigin(db, made.data.project_id)).toMatchObject({
      sourceKind: 'project',
      sourceName: 'template-owner/Shared',
      sourceVersion: before.head,
      checkpointCommit: after.head,
    });

    const empty = await copy('Mine-empty', source.project_id, false);
    expect(empty.status).toBe(201);
    expect((await committed(empty.data.project_id)).schema?.status).toBe('bound');
    expect(await findWrittenFieldOrder(db, empty.data.project_id)).toBeNull();
  });

  it('creates nothing when the template cannot be used', async () => {
    const before = await db.select().from(projects);
    const template = { name: checklist.canonicalName, version: checklist.version };
    const missing = await create('Missing', { ...template, version: '9.9.9', with_content: true });
    expect(missing.status).toBe(404);
    const changed = await create('Changed', { ...template, hash: 'sha256:0', with_content: true });
    expect(changed.status).toBe(404);
    const noExample = await create('No-example', {
      name: 't3x/document',
      version: 'v1',
      with_content: true,
    });
    expect(noExample.status).toBe(400);
    const both = await create('Both', { ...template, with_content: true }, { starter: 'prd-v1' });
    expect(both.status).toBe(400);
    expect(await db.select().from(projects)).toHaveLength(before.length);
  });

  it('forgets the checkpoint only when the project is deleted for good', async () => {
    const { data } = await create('Short-lived', {
      name: checklist.canonicalName,
      version: checklist.version,
      with_content: true,
    });
    await permanentDeleteProject(db, data.project_id);
    expect(await findProjectOrigin(db, data.project_id)).toBeNull();
  });
});
