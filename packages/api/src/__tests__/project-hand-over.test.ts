import type { ApiKey } from '@t3x-dev/core';
import {
  type AnyDB,
  apiKeys,
  collaborationInvitations,
  findProjectById,
  insertPersonalNamespace,
  insertProject,
  namespaceMemberships,
  projectGrants,
  projects,
  users,
  webhooks,
} from '@t3x-dev/storage';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setupTestDB } from './setup';

let mockDB: AnyDB;
vi.mock('../lib/db', () => ({ getDB: vi.fn(() => Promise.resolve(mockDB)) }));

import { type GuestPolicy, GuestPolicyDeniedError } from '../lib/guest-policy';
import {
  type ProjectLifecyclePolicy,
  ProjectLifecyclePolicyDeniedError,
} from '../lib/project-lifecycle-policy';
import { collaborationInvitationRoutes } from '../routes/collaboration-invitations.openapi';

const OWNER = 'user_hand_over_owner';
const NEXT = 'user_hand_over_next';
const FRIEND = 'user_hand_over_friend';
const LATER = '2099-01-01T00:00:00.000Z';

describe('handing a repository to another person', () => {
  let cleanup: () => Promise<void>;
  let source = '';
  let target = '';
  let projectId = '';
  let count = 0;
  let deny: 'plan' | 'guests' | null = null;
  const lifecycle = vi.fn();
  const guestCheck = vi.fn();

  const lifecyclePolicy: ProjectLifecyclePolicy = {
    execute: (input, mutate) => {
      lifecycle(input);
      if (deny === 'plan')
        throw new ProjectLifecyclePolicyDeniedError('PLAN_FULL', 'No room in this plan', 409);
      return mutate();
    },
  };
  const guestPolicy: GuestPolicy = {
    execute: (db, input, mutate) =>
      db.transaction(async (transaction: AnyDB) => {
        const result = await mutate(transaction);
        guestCheck(input.namespaceId);
        if (deny === 'guests')
          throw new GuestPolicyDeniedError('GUEST_LIMIT_REACHED', 'Too many people');
        return result;
      }),
  };

  async function send(userId: string, method: string, path: string, body?: unknown) {
    const app = new Hono<{
      Variables: {
        apiKey: ApiKey;
        guestPolicy: GuestPolicy;
        projectLifecyclePolicy: ProjectLifecyclePolicy;
      };
    }>();
    app.use('*', async (c, next) => {
      c.set('guestPolicy', guestPolicy);
      c.set('projectLifecyclePolicy', lifecyclePolicy);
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
    const response = await app.request(path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: response.status, body: await response.json() };
  }

  const invite = (from: string, to: string, role: string) =>
    send(from, 'POST', `/v1/projects/${projectId}/invitations`, {
      recipient: { user_id: to, email: null },
      role,
      expires_at: LATER,
    });
  async function offer(to = NEXT): Promise<string> {
    const created = await invite(OWNER, to, 'owner');
    expect(created.status).toBe(201);
    return created.body.data.invitation.invitation_id;
  }
  const accept = (id: string, as = NEXT) => send(as, 'POST', `/v1/invitations/${id}/accept`);
  const home = async () => (await findProjectById(mockDB, projectId))?.namespaceId;
  const grants = () =>
    mockDB.select().from(projectGrants).where(eq(projectGrants.projectId, projectId));

  beforeAll(async () => {
    const setup = await setupTestDB();
    mockDB = setup.db;
    cleanup = setup.cleanup;
    await mockDB.insert(users).values([{ id: OWNER }, { id: NEXT }, { id: FRIEND }]);
    source = (await insertPersonalNamespace(mockDB, { slug: 'hand-over-a', ownerUserId: OWNER }))
      .namespaceId;
    target = (await insertPersonalNamespace(mockDB, { slug: 'hand-over-b', ownerUserId: NEXT }))
      .namespaceId;
  });
  beforeEach(async () => {
    vi.clearAllMocks();
    deny = null;
    count += 1;
    projectId = (
      await insertProject(mockDB, {
        name: `Shared ${count}`,
        ownerId: OWNER,
        namespaceId: source,
      })
    ).projectId;
    await mockDB.insert(projectGrants).values(
      [
        ['human', NEXT],
        ['human', FRIEND],
        ['agent', 'agent_old_owner'],
      ].map(([principalKind, principalId]) => ({
        grantId: `grant_${principalId}_${count}`,
        projectId,
        namespaceId: source,
        principalKind,
        principalId,
        role: 'editor',
        status: 'active',
      }))
    );
  });
  afterAll(async () => cleanup());

  it('moves with its people when the other person accepts, and stops what was connected', async () => {
    await mockDB.insert(apiKeys).values({
      id: `ak_project_${count}`,
      keyPrefix: 't3xk_abc',
      keyHash: `hash_${count}`,
      name: 'Old key',
      projectId,
      userId: OWNER,
    });
    await mockDB.insert(webhooks).values({
      webhookId: `wh_${count}`,
      projectId,
      url: 'https://example.com/hook',
      events: ['commit.created'],
    });
    await mockDB
      .update(projects)
      .set({ appsMayApprove: true })
      .where(eq(projects.projectId, projectId));

    const id = await offer();
    expect(await home()).toBe(source);

    const accepted = await accept(id);
    expect(accepted.body).toMatchObject({
      success: true,
      data: {
        authority: { kind: 'project_ownership', project_id: projectId, namespace_id: target },
      },
    });
    expect(await findProjectById(mockDB, projectId)).toMatchObject({
      namespaceId: target,
      ownerId: NEXT,
      appsMayApprove: false,
    });
    const people = await grants();
    expect(people.every(({ namespaceId }) => namespaceId === target)).toBe(true);
    expect(people.filter(({ status }) => status === 'active').map((g) => g.principalId)).toEqual([
      FRIEND,
    ]);
    const [key] = await mockDB.select().from(apiKeys).where(eq(apiKeys.projectId, projectId));
    expect(key).toMatchObject({ revocationReason: 'project_transferred' });
    expect(key.revokedAt).not.toBeNull();
    const [hook] = await mockDB.select().from(webhooks).where(eq(webhooks.projectId, projectId));
    expect(hook.active).toBe(0);

    // The previous owner has no way back in.
    expect((await invite(OWNER, FRIEND, 'viewer')).status).toBe(403);
    expect((await accept(id)).status).toBe(409);
  });

  it('asks the plan of the new account, and changes nothing when it has no room', async () => {
    const id = await offer();
    deny = 'plan';
    expect(await accept(id)).toMatchObject({
      status: 409,
      body: { error: { code: 'PLAN_FULL', message: 'No room in this plan' } },
    });
    expect(lifecycle).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: 'transfer',
        namespaceId: target,
        projects: [expect.objectContaining({ projectId, fromNamespaceId: source })],
      })
    );
    deny = 'guests';
    expect(await accept(id)).toMatchObject({
      status: 403,
      body: { error: { code: 'GUEST_LIMIT_REACHED' } },
    });
    expect(guestCheck).toHaveBeenLastCalledWith(target);
    expect(await home()).toBe(source);
    expect((await grants()).every(({ status }) => status === 'active')).toBe(true);

    deny = null;
    expect((await accept(id)).status).toBe(200);
  });

  it('can be declined and taken back', async () => {
    const declined = await offer();
    expect((await send(NEXT, 'POST', `/v1/invitations/${declined}/decline`)).status).toBe(200);
    expect((await accept(declined)).status).toBe(409);

    const takenBack = await offer();
    expect((await send(OWNER, 'DELETE', `/v1/invitations/${takenBack}`)).status).toBe(200);
    expect((await accept(takenBack)).status).toBe(409);
    expect(await home()).toBe(source);
  });

  it('ends other offers once somebody accepts', async () => {
    const first = await offer();
    await insertPersonalNamespace(mockDB, { slug: 'hand-over-c', ownerUserId: FRIEND });
    const second = await offer(FRIEND);
    expect((await accept(first)).status).toBe(200);
    expect((await accept(second, FRIEND)).status).not.toBe(200);
    expect(await home()).toBe(target);
    const [row] = await mockDB
      .select()
      .from(collaborationInvitations)
      .where(eq(collaborationInvitations.invitationId, second));
    expect(row.status).toBe('revoked');
  });

  it('is only for the owner to offer and for the named person to accept', async () => {
    await mockDB
      .update(projectGrants)
      .set({ role: 'admin' })
      .where(eq(projectGrants.grantId, `grant_${FRIEND}_${count}`));
    expect((await invite(FRIEND, NEXT, 'owner')).status).toBe(403);

    const id = await offer();
    expect((await accept(id, FRIEND)).status).toBe(403);
    expect(lifecycle).not.toHaveBeenCalled();

    expect((await invite(OWNER, OWNER, 'owner')).body.error.message).toContain('already owns');
    expect((await invite(OWNER, 'agent_nobody', 'owner')).body.error.message).toContain(
      'their own account'
    );
  });

  it('refuses an offer from somebody who can no longer give the repository away', async () => {
    const id = await offer();
    await mockDB
      .update(namespaceMemberships)
      .set({ role: 'editor' })
      .where(eq(namespaceMemberships.namespaceId, source));
    expect((await accept(id)).body.error.message).toContain('can no longer give it away');
    await mockDB
      .update(namespaceMemberships)
      .set({ role: 'owner' })
      .where(eq(namespaceMemberships.namespaceId, source));
    expect(await home()).toBe(source);
  });

  it('says so when the new owner already has a repository with this name', async () => {
    await insertProject(mockDB, { name: `Shared ${count}`, ownerId: NEXT, namespaceId: target });
    const refused = await accept(await offer());
    expect(refused).toMatchObject({ status: 409, body: { error: { code: 'NAME_OCCUPIED' } } });
    expect(refused.body.error.message).toContain('Rename yours');
    expect(await home()).toBe(source);
  });
});
