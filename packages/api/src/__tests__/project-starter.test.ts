import type { ApiKey } from '@t3x-dev/core';
import {
  type AnyDB,
  findProjectListDetails,
  getTransitionRefHead,
  getVerifiedTransitionCommitGraph,
  insertPersonalNamespace,
  projects,
  users,
} from '@t3x-dev/storage';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { changedPaths } from '../lib/commit-reading';
import { ProjectLifecyclePolicyDeniedError } from '../lib/project-lifecycle-policy';
import { createPrdStarterContent } from '../lib/project-starter';
import {
  commitRepositoryYOpsState,
  createRepositoryYOpsStateFromSemanticContent,
  decodeRepositorySemanticContentState,
} from '../lib/repository-state-transition';
import { projectReviewsRoutes } from '../routes/project-reviews.openapi';
import { projectRoutes } from '../routes/projects.openapi';
import { setupTestDB } from './setup';

let mockDB: AnyDB;
vi.mock('../lib/db', () => ({ getDB: async () => mockDB }));

describe('private no-AI PRD starter', () => {
  let cleanup: () => Promise<void>;
  const originalAuth = process.env.AUTH_DISABLED;
  const owner = 'user_prd_starter';

  function appFor(userId = owner, denyCapacity = false, kind: 'human' | 'agent' = 'human') {
    const app = new Hono();
    app.use('*', async (c, next) => {
      const apiKey: ApiKey = {
        id: `ak_${userId}`,
        user_id: userId,
        project_id: null,
        principal_kind: kind,
        transition_scopes: [],
        key_prefix: 'test',
        name: 'test',
      };
      c.set('apiKey', apiKey);
      if (denyCapacity)
        c.set('projectLifecyclePolicy', {
          execute: async () => {
            throw new ProjectLifecyclePolicyDeniedError('CAPACITY_DENIED', 'Full', 409);
          },
        });
      return next();
    });
    app.route('/', projectRoutes);
    app.route('/', projectReviewsRoutes);
    return app;
  }

  function create(app: Hono, body: Record<string, unknown> = {}) {
    return app.request('/v1/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'My PRD', starter: 'prd-v1', ...body }),
    });
  }

  beforeAll(async () => {
    process.env.AUTH_DISABLED = 'false';
    const setup = await setupTestDB();
    mockDB = setup.db;
    cleanup = setup.cleanup;
    await mockDB.insert(users).values([{ id: owner }, { id: 'user_other_starter' }]);
    await insertPersonalNamespace(mockDB, { slug: 'prd-starter-owner', ownerUserId: owner });
    await insertPersonalNamespace(mockDB, {
      slug: 'prd-starter-other',
      ownerUserId: 'user_other_starter',
    });
  });
  afterAll(async () => {
    if (originalAuth === undefined) delete process.env.AUTH_DISABLED;
    else process.env.AUTH_DISABLED = originalAuth;
    await cleanup?.();
  });

  it('creates a private project with a verified, human-authored canonical initial commit', async () => {
    for (const forged of [{ visibility: 'public' }, { actor: { id: 'forged' } }])
      expect((await create(appFor(), forged)).status).toBe(400);
    const response = await create(appFor());
    expect(response.status).toBe(201);
    const { data } = await response.json();
    expect(data.visibility).toBe('private');
    const head = await getTransitionRefHead(mockDB, {
      projectId: data.project_id,
      refName: 'main',
    });
    expect(head.format).toBe('transition_v2');
    expect(head.head).not.toBeNull();
    const graph = await getVerifiedTransitionCommitGraph(mockDB, data.project_id, head.head!);
    expect(graph).not.toBeNull();
    expect(graph!.proposal.actor).toEqual({ kind: 'human', id: `user:${owner}` });
    const content = decodeRepositorySemanticContentState(graph!.state);
    expect(content).toEqual(createPrdStarterContent('My-PRD'));
    expect(content?.trees[0]?.children?.[0]?.slots?.audience).toBe('');
    expect(graph!.commit.parents).toEqual([]);
  });

  it('preserves empty project creation when no starter is requested', async () => {
    const response = await create(appFor(), { name: 'Empty-project', starter: undefined });
    expect(response.status).toBe(201);
    const { data } = await response.json();
    expect(
      (await getTransitionRefHead(mockDB, { projectId: data.project_id, refName: 'main' })).head
    ).toBeNull();
  });

  it('lists what changed last, and tells an empty project from one that was not read', async () => {
    const list = async (query = '') =>
      (await (await appFor().request(`/v1/projects?cursor=${query}`)).json()).data.items as {
        name: string;
        last_change?: { message: string | null; at: string } | null;
      }[];
    const named = (items: Awaited<ReturnType<typeof list>>, name: string) =>
      items.find((item) => item.name === name);
    const items = await list();
    expect(named(items, 'My-PRD')?.last_change).toEqual({
      message: expect.stringMatching(/\S/),
      at: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/),
    });
    expect(named(items, 'Empty-project')?.last_change).toBeNull();
    expect(named(await list('&include_counts=false'), 'My-PRD')).not.toHaveProperty('last_change');
  });

  it('counts open reviews only across the repositories the caller can list', async () => {
    const read = async (query = '', userId = owner) => {
      const response = await appFor(userId).request(`/v1/open-reviews${query}`);
      return { status: response.status, data: (await response.json()).data };
    };
    expect(await read()).toEqual({ status: 200, data: { total: 2, projects: [] } });
    expect(await read('?namespace=prd-starter-owner')).toMatchObject({ data: { total: 2 } });
    expect(await read('', 'user_other_starter')).toMatchObject({ data: { total: 0 } });
    expect((await read('?namespace=prd-starter-owner', 'user_other_starter')).status).toBe(403);
    expect((await read('?namespace=no-such-name')).status).toBe(404);
    expect(await read('/waiting')).toEqual({ status: 200, data: { total: 0, reviews: [] } });
    expect((await read('/waiting?namespace=prd-starter-owner', 'user_other_starter')).status).toBe(
      403
    );
  });

  it('rejects unknown starters before mutation', async () => {
    const before = await mockDB.select().from(projects);
    expect((await create(appFor(), { starter: 'remote-url' })).status).toBe(400);
    expect(await mockDB.select().from(projects)).toHaveLength(before.length);
  });

  it('cannot bypass namespace ownership, machine creation denial, or hosted capacity', async () => {
    const before = await mockDB.select().from(projects);
    expect((await create(appFor(), { namespace: 'prd-starter-other' })).status).toBe(403);
    expect((await create(appFor(owner, false, 'agent'))).status).toBe(403);
    expect((await create(appFor(owner, true))).status).toBe(409);
    expect(await mockDB.select().from(projects)).toHaveLength(before.length);
  });

  it('rolls back the project if initial Transition persistence fails', async () => {
    const before = await mockDB.select().from(projects);
    const writer = await import('../lib/repository-state-transition');
    const fail = vi
      .spyOn(writer, 'commitRepositoryYOpsState')
      .mockRejectedValueOnce(new Error('storage unavailable'));
    try {
      expect((await create(appFor(), { name: 'Rollback-project' })).status).toBe(500);
      expect(await mockDB.select().from(projects)).toHaveLength(before.length);
    } finally {
      fail.mockRestore();
    }
  });

  it('reads the edits of the newest commit only when it has no message', async () => {
    const { data } = await (await create(appFor(), { name: 'Unnamed-change' })).json();
    const ref = { projectId: data.project_id, refName: 'main' };
    const details = async () =>
      (await findProjectListDetails(mockDB, [ref.projectId], true)).get(ref.projectId)?.lastChange;
    expect(await details()).toMatchObject({ message: expect.any(String), operations: null });

    const content = createPrdStarterContent('Unnamed-change');
    content.trees[0]!.children[0]!.slots.audience = 'Small teams';
    await commitRepositoryYOpsState({
      db: mockDB,
      ...ref,
      expectedHead: (await getTransitionRefHead(mockDB, ref)).head,
      target: createRepositoryYOpsStateFromSemanticContent(content),
      actor: { kind: 'agent', id: 'agent:api-key:ak_test' },
    });
    const { head } = await getTransitionRefHead(mockDB, ref);
    const graph = await getVerifiedTransitionCommitGraph(mockDB, ref.projectId, head!);
    expect(await details()).toMatchObject({
      message: null,
      operations: graph!.effect.operations,
    });
  });

  it('gives no places when they would not tell the whole change', () => {
    const set = (path: string) => ({ set: { path, value: 1 } });
    expect(changedPaths([set('a/b'), { assert: { path: 'c' } }, set('a/b')])).toEqual(['a/b']);
    expect(changedPaths([set('a'), { clone: { from: 'a', to: 'b' } }])).toBeUndefined();
    expect(changedPaths([set('content')])).toBeUndefined();
    expect(changedPaths([{ schema: 'merge', decisions: {} }])).toBeUndefined();
    expect(changedPaths(Array.from({ length: 51 }, (_, i) => set(`a/${i}`)))).toBeUndefined();
  });
});
