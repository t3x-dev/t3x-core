import { yvalueToTrees } from '@t3x-dev/core';
import type { AnyDB } from '@t3x-dev/storage';
import {
  createApiKey,
  createMaterial,
  createPostgresCollaborationLifecycleUnitOfWork,
  createUser,
  findBranchByName,
  findWorkspaceDraft,
  insertBranch,
  insertProject,
} from '@t3x-dev/storage';
import { t3xPrdP0Fixtures } from '@t3x-dev/yschema';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestRateLimitStore, setupTestDB } from './setup';

let testDb: AnyDB;
vi.mock('../lib/db', () => ({
  getDB: vi.fn(() => Promise.resolve(testDb)),
  closeDB: vi.fn(() => Promise.resolve()),
}));

import { createApp } from '../app';
import { sharedDraftActions } from '../lib/review-page';

const keys = {
  author: 't3xk_shared_review_author_0123456789ab',
  editor: 't3xk_shared_review_editor_0123456789ab',
  viewer: 't3xk_shared_review_viewer_0123456789ab',
  stranger: 't3xk_shared_review_stranger_0123456789',
};
type Person = keyof typeof keys;
const scopes = [
  'transition:inspect',
  'transition:propose',
  'transition:decide:accept',
  'transition:decide:reject',
  'transition:commit:create',
  'transition:ref:advance',
] as const;

describe("someone else's Review", () => {
  const originalAuthDisabled = process.env.AUTH_DISABLED;
  const { app } = createApp({ skipLocalAuth: true, rateLimitStore: createTestRateLimitStore() });
  let cleanup: () => Promise<void>;
  let projectId: string;

  const call = async (person: Person, path: string, body?: unknown) => {
    const response = await app.request(`/api/v1/projects/${projectId}/workspaces/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${keys[person]}`, 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: response.status, body: await response.json() };
  };

  /** The author saves a private Draft on its own branch and prepares one Review of it. */
  const prepare = async (name: string) => {
    await insertBranch(testDb, { projectId, name });
    const material = await createMaterial(testDb, {
      project_id: projectId,
      source_type: 'document',
      title: 'Private source',
      content_text: 'Private source text',
      content_hash: `sha256:${name}`,
    });
    const saved = await app.request(`/api/v1/projects/${projectId}/workspaces/${name}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${keys.author}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        workspace: {
          id: name,
          projectId,
          title: 'Private title',
          status: 'draft',
          targetBranch: name,
          sourceBundle: [
            {
              id: `material:${material.id}`,
              type: 'document',
              materialId: material.id,
              contentHash: material.content_hash,
            },
          ],
          schemaBindings: [
            {
              canonicalName: 't3x/prd',
              version: t3xPrdP0Fixtures.normalizedYSchema.version,
              mode: 'pinned',
            },
          ],
          yopsDraft: { id: `draft:${name}`, operations: [] },
          outputTargets: [],
        },
      }),
    });
    expect(saved.status, await saved.clone().text()).toBe(200);
    const reviewed = await call('author', `${name}/transition/review`, {
      content: {
        trees: yvalueToTrees({ prd: structuredClone(t3xPrdP0Fixtures.validCandidateTree) }),
        relations: [],
      },
    });
    expect(reviewed.status, JSON.stringify(reviewed.body)).toBe(200);
    const { transition_id, precondition, review_snapshot } = reviewed.body.data;
    return {
      fixed: `${name}/transition/review-snapshots/${review_snapshot.snapshotId}`,
      latest: `${name}/transition/review-snapshots/latest?transition_id=${transition_id}`,
      decide: (outcome: string) => ({ transition_id, outcome, precondition }),
    };
  };

  beforeAll(async () => {
    const setup = await setupTestDB();
    testDb = setup.db;
    cleanup = setup.cleanup;
    const ids = {} as Record<Person, string>;
    for (const person of Object.keys(keys) as Person[]) {
      const user = await createUser(testDb, { email: `${person}@example.test`, name: person });
      ids[person] = user.id;
      await createApiKey(testDb, {
        name: person,
        userId: user.id,
        keyValue: keys[person],
        transitionScopes: [...scopes],
      });
    }
    const project = await insertProject(testDb, { name: 'Shared review', ownerId: ids.author });
    projectId = project.projectId;
    for (const role of ['editor', 'viewer'] as const)
      await createPostgresCollaborationLifecycleUnitOfWork(testDb).transaction((tx) =>
        tx.upsertProjectGrant({
          namespaceId: project.namespaceId!,
          projectId,
          principal: { kind: 'human', principal_id: ids[role] },
          role,
          expiresAt: null,
        })
      );
  });
  beforeEach(() => {
    process.env.AUTH_DISABLED = 'false';
  });
  afterAll(async () => {
    if (originalAuthDisabled === undefined) delete process.env.AUTH_DISABLED;
    else process.env.AUTH_DISABLED = originalAuthDisabled;
    await cleanup();
  });

  it('lets another editor read and approve the fixed Review, and nothing else', async () => {
    const review = await prepare('approve');
    const read = await call('editor', review.fixed);
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    expect(read.body.data).toMatchObject({
      shared: true,
      can_request_accept: true,
      can_request_reject: true,
    });
    expect((await call('editor', review.latest)).body.data.shared).toBe(true);
    expect((await call('author', review.fixed)).body.data.shared).toBeUndefined();

    for (const path of ['approve', 'approve/authoring', 'approve/transition/review-snapshots'])
      expect((await call('editor', path)).status, path).toBe(404);
    // Without a Transition or with content, the command would prepare the caller's own Review.
    const { transition_id: _transition, ...untargeted } = review.decide('accepted');
    for (const body of [untargeted, { ...review.decide('accepted'), content: { trees: [] } }])
      expect((await call('editor', 'approve/transition/decide', body)).status).toBe(404);

    const decided = await call('editor', 'approve/transition/decide', review.decide('accepted'));
    expect(decided.status, JSON.stringify(decided.body)).toBe(200);
    expect(decided.body.data.commit).toBeDefined();
    expect(decided.body.data.workspace).toBeUndefined();
    for (const body of [read.body, decided.body])
      expect(JSON.stringify(body)).not.toMatch(/Private (title|source)/);
    expect((await findBranchByName(testDb, projectId, 'approve'))?.headCommitHash).toBeTruthy();
  });

  it('lets another editor reject without moving the branch', async () => {
    const review = await prepare('reject');
    const before = await findWorkspaceDraft(testDb, projectId, 'reject');
    const decided = await call('editor', 'reject/transition/decide', review.decide('rejected'));
    expect(decided.status, JSON.stringify(decided.body)).toBe(200);
    expect((await findBranchByName(testDb, projectId, 'reject'))?.headCommitHash).toBeNull();
    expect(await findWorkspaceDraft(testDb, projectId, 'reject')).toEqual(before);
  });

  it('keeps the Review from people who cannot edit the project', async () => {
    const review = await prepare('closed');
    for (const person of ['viewer', 'stranger'] as const) {
      for (const path of [review.fixed, review.latest])
        expect([403, 404]).toContain((await call(person, path)).status);
      expect([403, 404]).toContain(
        (await call(person, 'closed/transition/decide', review.decide('accepted'))).status
      );
    }
    expect((await findBranchByName(testDb, projectId, 'closed'))?.headCommitHash).toBeNull();
  });

  it('keeps the conversation, link, file and nearby text of an edit private', () => {
    const edit = {
      action_id: 'a1',
      channel: 'mcp' as const,
      actor: { kind: 'agent', id: 'agent:1', delegator: { kind: 'human', id: 'user:sam' } },
      reason: 'One room is cheaper',
      paths: ['hotel'],
      published_at: '2026-12-29T00:00:00.000Z',
    };
    expect(
      sharedDraftActions([
        {
          ...edit,
          source: { conversation_id: 'private', turn_hash: 'private' },
          reported_source: {
            quote: 'The Gojo place has a family room',
            url: 'https://example.test/private',
            file: {
              material_id: 'private',
              name: 'private.pdf',
              check: 'found',
              added_by_agent: false,
              before: 'private',
            },
          },
        },
      ])
    ).toEqual([{ ...edit, reported_source: { quote: 'The Gojo place has a family room' } }]);
  });

  it('leaves out what the author tried first', () => {
    const edit = (action_id: string, ...paths: string[]) => ({
      action_id,
      channel: 'mcp' as const,
      actor: { kind: 'human', id: 'user:sam' },
      paths,
      published_at: '2026-12-29T00:00:00.000Z',
    });
    const shared = sharedDraftActions([
      edit('replaced', 'trip/hotel/name'),
      edit('partly', 'trip/hotel/name', 'trip/budget'),
      edit('beside', 'trip/hotels'),
      edit('last', 'trip/hotel'),
    ]);
    expect(shared?.map((action) => action.action_id)).toEqual(['partly', 'beside', 'last']);
  });
});
