import type { ApiKey } from '@t3x-dev/core';
import {
  type AnyDB,
  findProjectOrigin,
  findWorkspaceDraft,
  getTransitionRefHead,
  getVerifiedTransitionCommitGraph,
  insertPersonalNamespace,
  permanentDeleteProject,
  projects,
  users,
} from '@t3x-dev/storage';
import { normalizeYSchemaObject } from '@t3x-dev/yschema';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createBranchWorkspace } from '../lib/branch-workspace';
import { schemaEcosystemStarters } from '../lib/schema-ecosystem-starters';
import {
  publishWorkspaceAuthoringAction,
  readWorkspaceAuthoring,
} from '../lib/workspace-authoring';
import { prepareWorkspaceAuthoringReview } from '../lib/workspace-authoring-review';
import { readCommittedSchemaBinding } from '../lib/workspace-schema-review';
import { ensureBuiltInYSchemaArtifacts } from '../lib/yschema-artifact-registry';
import { projectRoutes } from '../routes/projects.openapi';
import { setupTestDB } from './setup';

let db: AnyDB;
vi.mock('../lib/db', () => ({ getDB: async () => db }));

describe('starting a project from a template', () => {
  let cleanup: () => Promise<void>;
  const originalAuth = process.env.AUTH_DISABLED;
  const owner = 'user_template';
  const checklist = schemaEcosystemStarters.find(
    ({ canonicalName }) => canonicalName === 't3x/care-checklist'
  )!;

  const app = new Hono();
  app.use('*', async (c, next) => {
    const apiKey: ApiKey = {
      id: `ak_${owner}`,
      user_id: owner,
      project_id: null,
      principal_kind: 'human',
      transition_scopes: [],
      key_prefix: 'test',
      name: 'test',
    };
    c.set('apiKey', apiKey);
    return next();
  });
  app.route('/', projectRoutes);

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
      templateName: 't3x/care-checklist',
      templateVersion: checklist.version,
      withContent: true,
      checkpointCommit: head,
    });
    const read = await (await app.request(`/v1/projects/${data.project_id}`)).json();
    expect(read.data.started_from).toEqual({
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
