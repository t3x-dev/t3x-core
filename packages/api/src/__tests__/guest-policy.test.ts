import type { ApiKey } from '@t3x-dev/core';
import {
  type AnyDB,
  collaborationInvitations,
  deleteProject,
  findProjectById,
  insertPersonalNamespace,
  insertProject,
  namespaceMemberships,
  projectGrants,
  users,
} from '@t3x-dev/storage';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setupTestDB } from './setup';

let mockDB: AnyDB;
vi.mock('../lib/db', () => ({ getDB: vi.fn(() => Promise.resolve(mockDB)) }));

import { type GuestPolicy, GuestPolicyDeniedError } from '../lib/guest-policy';
import { collaborationCommandRoutes } from '../routes/collaboration-commands.openapi';
import { collaborationInvitationRoutes } from '../routes/collaboration-invitations.openapi';
import { createProjectVisibilityRoutes } from '../routes/project-visibility.openapi';
import { projectRoutes } from '../routes/projects.openapi';

const OWNER = 'user_guest_policy_owner';
const GUEST = 'user_guest_policy_guest';

describe('a host limits the people a namespace shares with', () => {
  let cleanup: () => Promise<void>;
  let namespaceId = '';
  let projectId = '';
  let full = false;
  const asked = vi.fn();
  const policy: GuestPolicy = {
    execute: (db, input, mutate) =>
      db.transaction(async (transaction: AnyDB) => {
        const result = await mutate(transaction);
        asked(input.namespaceId);
        if (full) throw new GuestPolicyDeniedError('GUEST_LIMIT_REACHED', 'Three people already');
        return result;
      }),
  };

  function send(userId: string, method: string, path: string, body?: unknown) {
    const app = new Hono<{ Variables: { apiKey: ApiKey; guestPolicy: GuestPolicy } }>();
    app.use('*', async (c, next) => {
      c.set('guestPolicy', policy);
      c.set('apiKey', {
        id: `ak_${userId}`,
        user_id: userId,
        project_id: null,
        principal_kind: 'human',
        transition_scopes: [],
        key_prefix: 'test',
        name: 'test',
      } as ApiKey);
      return next();
    });
    app.route('/', collaborationInvitationRoutes);
    app.route('/', collaborationCommandRoutes);
    app.route('/', createProjectVisibilityRoutes());
    app.route('/', projectRoutes);
    return app.request(path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  }

  beforeAll(async () => {
    const setup = await setupTestDB();
    mockDB = setup.db;
    cleanup = setup.cleanup;
    await mockDB.insert(users).values([
      { id: OWNER, email: 'owner@example.com', emailVerified: true },
      { id: GUEST, email: 'guest@example.com', emailVerified: true },
    ]);
    namespaceId = (
      await insertPersonalNamespace(mockDB, { slug: 'guest-policy', ownerUserId: OWNER })
    ).namespaceId;
    projectId = (await insertProject(mockDB, { name: 'Shared', ownerId: OWNER, namespaceId }))
      .projectId;
  });
  afterAll(async () => cleanup());
  beforeEach(() => {
    full = false;
    asked.mockClear();
  });

  async function refuses(response: Promise<Response>) {
    const answer = await response;
    expect(answer.status).toBe(403);
    expect(await answer.json()).toEqual({
      success: false,
      error: { code: 'GUEST_LIMIT_REACHED', message: 'Three people already' },
    });
    expect(asked).toHaveBeenCalledWith(namespaceId);
  }

  it('undoes an invitation, a direct guest and a new member', async () => {
    full = true;
    const invitation = {
      recipient: { user_id: GUEST, email: null },
      role: 'viewer',
      expires_at: '2099-01-01T00:00:00.000Z',
    };
    const principal = { kind: 'human', principal_id: GUEST };
    await refuses(send(OWNER, 'POST', `/v1/projects/${projectId}/invitations`, invitation));
    await refuses(send(OWNER, 'POST', `/v1/namespaces/${namespaceId}/invitations`, invitation));
    await refuses(
      send(OWNER, 'PUT', `/v1/projects/${projectId}/guests`, {
        principal,
        role: 'viewer',
        expires_at: null,
      })
    );
    await refuses(
      send(OWNER, 'PUT', `/v1/namespaces/${namespaceId}/members`, { principal, role: 'viewer' })
    );
    expect(await mockDB.select().from(collaborationInvitations)).toEqual([]);
    expect(await mockDB.select().from(projectGrants)).toEqual([]);
    expect(
      await mockDB
        .select()
        .from(namespaceMemberships)
        .where(eq(namespaceMemberships.principalId, GUEST))
    ).toEqual([]);
  });

  it('keeps an invitation open when it cannot be accepted yet', async () => {
    const created = await send(OWNER, 'POST', `/v1/projects/${projectId}/invitations`, {
      recipient: { user_id: GUEST, email: null },
      role: 'viewer',
      expires_at: '2099-01-01T00:00:00.000Z',
    });
    expect(created.status).toBe(201);
    const id = (await created.json()).data.invitation.invitation_id;
    full = true;
    await refuses(send(GUEST, 'POST', `/v1/invitations/${id}/accept`));
    full = false;
    expect((await send(GUEST, 'POST', `/v1/invitations/${id}/accept`)).status).toBe(200);
  });

  it('asks before a repository becomes private or returns from deletion', async () => {
    const visibility = (from: string, to: string) =>
      send(OWNER, 'PUT', `/v1/projects/${projectId}/visibility`, {
        expected_visibility: from,
        visibility: to,
        confirm_publication: to === 'public',
      });
    expect((await visibility('private', 'public')).status).toBe(200);
    full = true;
    await refuses(visibility('public', 'private'));
    expect((await findProjectById(mockDB, projectId))?.visibility).toBe('public');

    await deleteProject(mockDB, projectId);
    await refuses(send(OWNER, 'POST', `/v1/projects/${projectId}/restore`));
    expect(await findProjectById(mockDB, projectId)).toBeNull();
  });
});
