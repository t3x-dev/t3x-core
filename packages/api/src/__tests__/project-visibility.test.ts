import type { ApiKey } from '@t3x-dev/core';
import type { AnyDB } from '@t3x-dev/storage';
import {
  changeProjectVisibility,
  findBranchByName,
  findProjectById,
  findProjects,
  insertPersonalNamespace,
  insertProject,
  listProjectVisibilityEvents,
  namespaceMemberships,
  projectGrants,
  users,
} from '@t3x-dev/storage';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  ProjectLifecyclePolicyDeniedError,
  type ProjectLifecyclePolicyInput,
} from '../lib/project-lifecycle-policy';
import type {
  ProjectVisibilityPolicy,
  ProjectVisibilityPolicyInput,
} from '../lib/project-visibility-policy';
import { ProjectVisibilityPolicyDeniedError } from '../lib/project-visibility-policy';
import { createProjectVisibilityRoutes } from '../routes/project-visibility.openapi';
import { projectRoutes } from '../routes/projects.openapi';
import { setupTestDB } from './setup';

let mockDB: AnyDB;

vi.mock('../lib/db', () => ({
  getDB: vi.fn(() => Promise.resolve(mockDB)),
  closeDB: vi.fn(() => Promise.resolve()),
}));

function appFor(userId: string | null, routes: Hono) {
  const app = new Hono();
  if (userId) {
    app.use('*', async (c, next) => {
      const apiKey: ApiKey = {
        id: `ak_${userId}`,
        user_id: userId,
        project_id: null,
        principal_kind: 'human',
        transition_scopes: [],
        key_prefix: 'test',
        name: 'test',
      };
      c.set('apiKey', apiKey);
      return next();
    });
  }
  app.route('/', routes);
  return app;
}

function visibilityRequest(
  app: Hono,
  projectId: string,
  body: { expected_visibility: string; visibility: string; confirm_publication?: boolean }
) {
  return app.request(`/v1/projects/${projectId}/visibility`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('project visibility command route', () => {
  let cleanup: () => Promise<void>;
  let namespaceId: string;
  let projectId: string;
  let deniedProjectId: string;
  let publicProjectId: string;
  const originalAuthDisabled = process.env.AUTH_DISABLED;

  beforeAll(async () => {
    process.env.AUTH_DISABLED = 'false';
    const setup = await setupTestDB();
    mockDB = setup.db;
    cleanup = setup.cleanup;
    await mockDB.insert(users).values([
      { id: 'user_visibility_owner', emailVerified: true },
      { id: 'user_visibility_editor', emailVerified: true },
      { id: 'user_visibility_guest', emailVerified: true },
    ]);
    const namespace = await insertPersonalNamespace(mockDB, {
      slug: 'visibility-route',
      ownerUserId: 'user_visibility_owner',
    });
    namespaceId = namespace.namespaceId;
    await mockDB.insert(namespaceMemberships).values({
      membershipId: 'nsm_visibility_editor',
      namespaceId,
      principalKind: 'human',
      principalId: 'user_visibility_editor',
      role: 'editor',
      status: 'active',
    });
    const created = await Promise.all([
      insertProject(mockDB, { name: 'Visibility route', namespaceId }),
      insertProject(mockDB, { name: 'Visibility denied', namespaceId }),
      insertProject(mockDB, { name: 'Visibility public read guard', namespaceId }),
    ]);
    projectId = created[0].projectId;
    deniedProjectId = created[1].projectId;
    publicProjectId = created[2].projectId;
    await mockDB.insert(projectGrants).values({
      grantId: 'grant_visibility_guest',
      projectId,
      namespaceId,
      principalKind: 'human',
      principalId: 'user_visibility_guest',
      role: 'admin',
      status: 'active',
    });
  });

  afterAll(async () => {
    if (originalAuthDisabled === undefined) delete process.env.AUTH_DISABLED;
    else process.env.AUTH_DISABLED = originalAuthDisabled;
    await cleanup();
  });

  const publication = {
    visibility: 'public',
    confirm_publication: true,
    public_reading: 'values',
  };
  function create(app: Hono, input: Record<string, unknown>) {
    return app.request('/v1/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'New-public', namespace: 'visibility-route', ...input }),
    });
  }

  it('admits an explicitly public empty project at the private limit and records publication once', async () => {
    const admissions: ProjectLifecyclePolicyInput[] = [];
    const changes: ProjectVisibilityPolicyInput[] = [];
    const routes = new Hono();
    routes.use('*', async (c, next) => {
      c.set('projectLifecyclePolicy', {
        execute: async (input: ProjectLifecyclePolicyInput, mutate: () => Promise<unknown>) => {
          admissions.push(input);
          if (input.projects.some((project) => project.toVisibility !== 'public'))
            throw new ProjectLifecyclePolicyDeniedError(
              'PRIVATE_PROJECT_CAPACITY_EXHAUSTED',
              'Full',
              409
            );
          return mutate();
        },
      });
      c.set('projectVisibilityPolicy', {
        execute: async (input: ProjectVisibilityPolicyInput, mutate: () => Promise<unknown>) => {
          changes.push(input);
          return mutate();
        },
      });
      await next();
    });
    routes.route('/', projectRoutes);
    const app = appFor('user_visibility_owner', routes);
    expect((await create(app, {})).status).toBe(409);
    const response = await create(app, publication);
    expect(response.status).toBe(201);
    const { data } = await response.json();
    const id = data.project_id;
    expect(data).toMatchObject({ visibility: 'public', public_reading: 'values' });
    expect(admissions.map((item) => item.projects[0]?.toVisibility)).toEqual(['private', 'public']);
    expect(changes).toMatchObject([
      {
        projectId: id,
        namespaceId,
        fromVisibility: 'private',
        toVisibility: 'public',
        actor: { kind: 'human', id: 'user_visibility_owner' },
        publicationConfirmed: true,
      },
    ]);
    expect(await findProjectById(mockDB, id)).toMatchObject({
      visibility: 'public',
      publicReading: 'values',
    });
    expect(await findBranchByName(mockDB, id, 'main')).toMatchObject({ headCommitHash: null });
    expect(await listProjectVisibilityEvents(mockDB, id)).toMatchObject([
      {
        fromVisibility: 'private',
        toVisibility: 'public',
        actorId: 'user_visibility_owner',
        publicationConfirmed: true,
        publicReading: 'values',
      },
    ]);
  });

  it('keeps private as the default and requires a separate choice to share values', async () => {
    const app = appFor('user_visibility_owner', projectRoutes);
    const privateProject = await create(app, { name: 'Default-private' });
    expect((await privateProject.json()).data.visibility).toBe('private');
    const introduction = await create(app, {
      name: 'Introduction-only',
      visibility: 'public',
      confirm_publication: true,
    });
    expect((await introduction.json()).data).toMatchObject({
      visibility: 'public',
      public_reading: 'introduction',
    });
  });

  it('requires publication authority and excludes unconfirmed or seeded creation', async () => {
    const app = appFor('user_visibility_owner', projectRoutes);
    for (const input of [
      { visibility: 'public' },
      { ...publication, visibility: 'unlisted' },
      { ...publication, confirm_publication: false },
      { ...publication, visibility: 'private' },
      { ...publication, starter: 'prd-v1' },
      { ...publication, initialize_readme: true },
      { ...publication, copy: { project_id: projectId, with_content: false } },
      { ...publication, template: { name: 'example', version: '1', with_content: true } },
    ])
      expect((await create(app, { ...input, name: 'Rejected' })).status).toBe(400);
    const editor = appFor('user_visibility_editor', projectRoutes);
    expect((await create(editor, { ...publication, name: 'No-authority' })).status).toBe(403);
    expect(await findProjects(mockDB, { owner_id: 'user_visibility_editor' })).toHaveLength(0);
  });

  it('rolls the project and its visibility event back on host denial', async () => {
    let id = '';
    const routes = new Hono();
    routes.use('*', async (c, next) => {
      c.set('projectVisibilityPolicy', {
        execute: async (input: ProjectVisibilityPolicyInput, mutate: () => Promise<unknown>) => {
          id = input.projectId;
          await mutate();
          throw new ProjectVisibilityPolicyDeniedError('DENIED', 'Publication denied');
        },
      });
      await next();
    });
    routes.route('/', projectRoutes);
    const response = await create(appFor('user_visibility_owner', routes), {
      ...publication,
      name: 'Rollback',
    });
    expect(response.status).toBe(403);
    expect(id).not.toBe('');
    expect(await findProjectById(mockDB, id)).toBeNull();
    expect(await listProjectVisibilityEvents(mockDB, id)).toHaveLength(0);
  });

  it('runs the host policy around one compare-and-set mutation', async () => {
    const seen: ProjectVisibilityPolicyInput[] = [];
    const policy: ProjectVisibilityPolicy = {
      execute: async (input, mutate) => {
        seen.push(input);
        return mutate();
      },
    };
    const response = await visibilityRequest(
      appFor('user_visibility_owner', createProjectVisibilityRoutes(policy)),
      projectId,
      { expected_visibility: 'private', visibility: 'unlisted' }
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      success: true,
      data: { changed: true, project: { visibility: 'unlisted' } },
    });
    expect(seen).toMatchObject([
      {
        contractVersion: 1,
        projectId,
        namespaceId,
        fromVisibility: 'private',
        toVisibility: 'unlisted',
        actor: { kind: 'human', id: 'user_visibility_owner' },
      },
    ]);
  });

  it('reserves visibility management for namespace owner/admin authority', async () => {
    for (const userId of ['user_visibility_editor', 'user_visibility_guest']) {
      const response = await visibilityRequest(
        appFor(userId, createProjectVisibilityRoutes()),
        projectId,
        { expected_visibility: 'unlisted', visibility: 'private' }
      );
      expect(response.status).toBe(403);
    }
  });

  it('returns a host policy denial without mutating the project', async () => {
    const policy: ProjectVisibilityPolicy = {
      execute: async () => {
        throw new ProjectVisibilityPolicyDeniedError(
          'PRIVATE_PROJECT_CAPACITY_EXCEEDED',
          'Private project capacity is exhausted',
          409
        );
      },
    };
    const response = await visibilityRequest(
      appFor('user_visibility_owner', createProjectVisibilityRoutes(policy)),
      deniedProjectId,
      { expected_visibility: 'private', visibility: 'unlisted' }
    );

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      success: false,
      error: { code: 'PRIVATE_PROJECT_CAPACITY_EXCEEDED' },
    });
  });

  it('fails stale expectations before invoking deployment policy', async () => {
    const execute = vi.fn();
    const response = await visibilityRequest(
      appFor('user_visibility_owner', createProjectVisibilityRoutes({ execute })),
      projectId,
      { expected_visibility: 'private', visibility: 'public', confirm_publication: true }
    );

    expect(response.status).toBe(409);
    expect(execute).not.toHaveBeenCalled();
  });

  it('requires explicit publication confirmation', async () => {
    const response = await visibilityRequest(
      appFor('user_visibility_owner', createProjectVisibilityRoutes()),
      deniedProjectId,
      { expected_visibility: 'private', visibility: 'public' }
    );
    expect(response.status).toBe(400);
  });

  it('rejects visibility on the generic project update route', async () => {
    const response = await appFor('user_visibility_owner', projectRoutes).request(
      `/v1/projects/${projectId}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ visibility: 'public' }),
      }
    );
    expect(response.status).toBe(400);
  });

  it('does not turn public visibility into an anonymous read authority', async () => {
    await changeProjectVisibility(mockDB, {
      projectId: publicProjectId,
      namespaceId,
      expectedVisibility: 'private',
      visibility: 'public',
      actor: { kind: 'human', id: 'user_visibility_owner' },
      publicationConfirmed: true,
    });

    const response = await appFor(null, projectRoutes).request(`/v1/projects/${publicProjectId}`);
    expect(response.status).toBe(403);
  });

  it('projects independent edit and delete capabilities into list rows and detail reads', async () => {
    for (const [userId, canDelete] of [
      ['user_visibility_owner', true],
      ['user_visibility_editor', false],
    ] as const) {
      const response = await appFor(userId, projectRoutes).request(
        '/v1/projects?namespace=visibility-route'
      );
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.data.projects).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ project_id: projectId, can_edit: true, can_delete: canDelete }),
        ])
      );
      for (const query of ['', '?include_stats=false']) {
        const detail = await appFor(userId, projectRoutes).request(
          `/v1/projects/${projectId}${query}`
        );
        expect(detail.status).toBe(200);
        expect((await detail.json()).data).toMatchObject({ can_edit: true, can_delete: canDelete });
      }
    }
    await mockDB.insert(projectGrants).values({
      grantId: 'grant_visibility_readonly',
      projectId: publicProjectId,
      namespaceId,
      principalKind: 'human',
      principalId: 'user_visibility_guest',
      role: 'viewer',
      status: 'active',
    });
    const response = await appFor('user_visibility_guest', projectRoutes).request('/v1/projects');
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.data.projects).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          project_id: publicProjectId,
          can_edit: false,
          can_delete: false,
        }),
      ])
    );
    const detail = await appFor('user_visibility_guest', projectRoutes).request(
      `/v1/projects/${publicProjectId}`
    );
    expect(detail.status).toBe(200);
    await expect(detail.json()).resolves.toMatchObject({
      data: { project_id: publicProjectId, can_edit: false },
    });
  });
});
