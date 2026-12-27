import {
  getTransitionRefHead,
  getVerifiedTransitionCommitGraph,
  insertBranch,
  insertProject,
  upsertWorkspaceDraft,
} from '@t3x-dev/storage';
import { normalizeYSchemaObject } from '@t3x-dev/yschema';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  initializeWorkspaceAuthoring,
  publishWorkspaceAuthoringAction,
  readWorkspaceAuthoring,
} from '../lib/workspace-authoring';
import { prepareWorkspaceAuthoringReview } from '../lib/workspace-authoring-review';
import { decideWorkspaceTransition } from '../lib/workspace-transition';
import { setupTestDB } from './setup';

const schemas = vi.hoisted(() => new Map<string, unknown>());
vi.mock('../lib/yschema-registry', async (original) => {
  const actual = await original<typeof import('../lib/yschema-registry')>();
  return {
    ...actual,
    resolveBuiltInYSchema: (name: string, version?: string) =>
      schemas.get(name) ?? actual.resolveBuiltInYSchema(name, version),
  };
});

schemas.set(
  'test/deployment',
  normalizeYSchemaObject({
    yschema: '0.1',
    name: 'test/deployment',
    version: 'v1',
    mode: 'strict',
    nodes: {
      apiVersion: { required: true, value: { const: 'apps/v1' } },
      kind: { required: true, value: { const: 'Deployment' } },
      metadata: { mode: 'free' },
      spec: {
        required: true,
        slots: {
          replicas: { type: 'integer', minimum: 0 },
          selector: { type: 'object' },
          template: { type: 'object' },
        },
      },
    },
  })
);
schemas.set(
  'test/compose',
  normalizeYSchemaObject({
    yschema: '0.1',
    name: 'test/compose',
    version: 'v1',
    mode: 'strict',
    nodes: {
      services: {
        required: true,
        repeated: true,
        requiredSlots: ['image'],
        slots: {
          image: { type: 'string' },
          ports: { type: 'array', items: { type: 'string', pattern: '^[0-9]+:[0-9]+$' } },
        },
      },
    },
  })
);

const actor = { kind: 'human' as const, id: 'human:file-names' };
let setup: Awaited<ReturnType<typeof setupTestDB>>;
let projectId: string;
let sequence = 0;

beforeAll(async () => {
  setup = await setupTestDB();
  projectId = (await insertProject(setup.db, { name: 'File names' })).projectId;
});
afterAll(async () => {
  await setup?.cleanup();
});

async function openWorkspace(workspaceId: string, schema: string) {
  await insertBranch(setup.db, { projectId, name: workspaceId });
  const draft = await upsertWorkspaceDraft(setup.db, {
    project_id: projectId,
    workspace_id: workspaceId,
    title: workspaceId,
    target_branch: workspaceId,
    workspace_state: {
      targetBranch: workspaceId,
      yopsDraft: { operations: [] },
      schemaBindings: [{ canonicalName: schema, version: 'v1', mode: 'pinned' }],
    },
  });
  await initializeWorkspaceAuthoring(setup.db, {
    projectId,
    workspaceId,
    expectedWorkspaceRevision: draft.revision,
    expectedRefHead: null,
    actionId: `init:${workspaceId}`,
    actor,
  });
}

async function edit(workspaceId: string, values: Record<string, unknown>) {
  const view = await readWorkspaceAuthoring(setup.db, { projectId, workspaceId });
  await publishWorkspaceAuthoringAction(setup.db, {
    projectId,
    workspaceId,
    actionId: `edit:${sequence++}`,
    actor,
    channel: 'manual',
    operations: Object.entries(values).map(([path, value]) => ({ set: { path, value } })) as never,
    expectedRevision: view.compositionRevision,
    expectedWorkspaceRevision: view.workspaceRevision,
    expectedRefHead: view.basis.refHead,
  });
}

async function review(workspaceId: string) {
  const view = await readWorkspaceAuthoring(setup.db, { projectId, workspaceId });
  return prepareWorkspaceAuthoringReview({
    db: setup.db,
    projectId,
    workspaceId,
    requestId: `review:${sequence++}`,
    actor,
    expectedRevision: view.compositionRevision,
    expectedWorkspaceRevision: view.workspaceRevision,
    expectedRefHead: view.basis.refHead,
  });
}

async function decide(
  workspaceId: string,
  outcome: 'accepted' | 'overridden',
  decisionReason?: string
) {
  const prepared = await review(workspaceId);
  return decideWorkspaceTransition(setup.db, {
    projectId,
    workspaceId,
    transitionId: prepared.view.transitionId,
    actor,
    policyBinding: null,
    outcome,
    ...(decisionReason ? { decisionReason } : {}),
    precondition: prepared.view.precondition,
  });
}

async function committedState(refName: string) {
  const { head } = await getTransitionRefHead(setup.db, { projectId, refName });
  return (await getVerifiedTransitionCommitGraph(setup.db, projectId, head!))?.state.value;
}

describe('names from real files reach a commit unchanged', () => {
  it('commits a Kubernetes Deployment with apiVersion', async () => {
    const deployment = {
      apiVersion: 'apps/v1',
      kind: 'Deployment',
      metadata: { name: 'my-app', labels: { 'app.kubernetes.io/name': 'my-app' } },
      spec: {
        replicas: 2,
        selector: { matchLabels: { 'app.kubernetes.io/name': 'my-app' } },
        template: { spec: { containers: [{ name: 'web', image: 'nginx:1.27' }] } },
      },
    };
    await openWorkspace('deployment', 'test/deployment');
    await edit('deployment', { deployment });
    expect((await decide('deployment', 'accepted')).commit).toBeTruthy();
    expect(await committedState('deployment')).toEqual({ deployment });

    await edit('deployment', { 'deployment/kind': 'StatefulSet' });
    await expect(decide('deployment', 'accepted')).rejects.toMatchObject({
      failures: [expect.objectContaining({ code: 'VALIDATION_FAILED' })],
    });
  });

  it('edits one hyphenated Compose service by path, and blocks a bad port in it', async () => {
    await openWorkspace('compose', 'test/compose');
    await edit('compose', {
      compose: {
        services: { 'my-app': { image: 'app:1', ports: ['80:80'] }, '2048.game': { image: 'g' } },
      },
    });
    expect((await decide('compose', 'accepted')).commit).toBeTruthy();

    await edit('compose', {
      'compose/services/my-app/image': 'app:2',
      'compose/services/2048.game/image': 'g:2',
    });
    expect((await decide('compose', 'accepted')).commit).toBeTruthy();
    expect(await committedState('compose')).toEqual({
      compose: {
        services: {
          'my-app': { image: 'app:2', ports: ['80:80'] },
          '2048.game': { image: 'g:2' },
        },
      },
    });

    await edit('compose', { 'compose/services/my-app/ports': ['80:http'] });
    await expect(decide('compose', 'accepted')).rejects.toMatchObject({
      failures: [expect.objectContaining({ code: 'VALIDATION_FAILED' })],
    });
  });
});
