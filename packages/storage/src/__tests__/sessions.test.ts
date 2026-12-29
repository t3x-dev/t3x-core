import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AnyDB } from '../adapters';
import {
  createSession,
  deleteExpiredSessions,
  findActiveSessionByToken,
  findSessionById,
  listActiveSessions,
  revokeSession,
  revokeUserSessions,
  touchSessionLastSeen,
} from '../queries/sessions';
import { createUser } from '../queries/users';
import { createTestDB } from './setup';

const NOW = new Date('2026-11-02T08:00:00.000Z');
const LATER = new Date('2026-11-02T09:00:00.000Z');
const EXPIRES = new Date('2026-12-02T08:00:00.000Z');

describe('Web Sessions Storage', () => {
  let db: AnyDB;
  let cleanup: () => Promise<void>;
  let userId: string;

  beforeAll(async () => {
    const setup = await createTestDB();
    db = setup.db;
    cleanup = setup.cleanup;
    userId = (await createUser(db, { name: 'Session owner' })).id;
  });

  afterAll(async () => {
    await cleanup();
  });

  it('stores only a hash and resolves an active token', async () => {
    const rawToken = 't3xs_active_session_token';
    const created = await createSession(db, {
      rawToken,
      userId,
      authMethod: 'local_password',
      userAgent: 'Test Browser',
      createdAt: NOW,
      expiresAt: EXPIRES,
    });

    expect(created).toMatchObject({
      id: expect.stringMatching(/^sess_/),
      user_id: userId,
      auth_method: 'local_password',
      user_agent: 'Test Browser',
      created_at: NOW.toISOString(),
      last_seen_at: NOW.toISOString(),
      expires_at: EXPIRES.toISOString(),
      revoked_at: null,
    });
    expect(created.token_hash).not.toBe(rawToken);
    expect(created.token_hash).toMatch(/^[0-9a-f]{64}$/);
    await expect(findActiveSessionByToken(db, rawToken, LATER)).resolves.toMatchObject({
      id: created.id,
      user_id: userId,
    });
  });

  it('rejects unknown, expired, and revoked tokens', async () => {
    await expect(findActiveSessionByToken(db, 't3xs_unknown', NOW)).resolves.toBeNull();

    const expiredToken = 't3xs_expired_session_token';
    await createSession(db, {
      rawToken: expiredToken,
      userId,
      authMethod: 'local_password',
      createdAt: new Date('2026-10-01T08:00:00.000Z'),
      expiresAt: new Date('2026-11-01T08:00:00.000Z'),
    });
    await expect(findActiveSessionByToken(db, expiredToken, NOW)).resolves.toBeNull();

    const revokedToken = 't3xs_revoked_session_token';
    const revoked = await createSession(db, {
      rawToken: revokedToken,
      userId,
      authMethod: 'local_password',
      createdAt: NOW,
      expiresAt: EXPIRES,
    });
    await revokeSession(db, revoked.id, userId, LATER);
    await expect(findActiveSessionByToken(db, revokedToken, LATER)).resolves.toBeNull();
  });

  it('touches last_seen_at without extending expiry', async () => {
    const created = await createSession(db, {
      rawToken: 't3xs_touch_session_token',
      userId,
      authMethod: 'local_password',
      createdAt: NOW,
      expiresAt: EXPIRES,
    });

    await touchSessionLastSeen(db, created.id, LATER);
    const stored = await findSessionById(db, created.id);

    expect(stored?.last_seen_at).toBe(LATER.toISOString());
    expect(stored?.expires_at).toBe(EXPIRES.toISOString());
  });

  it('records activity at most once every five minutes', async () => {
    const created = await createSession(db, {
      rawToken: 't3xs_quiet_touch_session',
      userId,
      authMethod: 'local_password',
      createdAt: NOW,
      expiresAt: EXPIRES,
    });

    await touchSessionLastSeen(db, created.id, new Date(NOW.getTime() + 60_000));

    expect((await findSessionById(db, created.id))?.last_seen_at).toBe(NOW.toISOString());
  });

  it.each([
    'local_password',
    'email',
    'google',
    'github',
  ] as const)('accepts a session that began with %s', async (authMethod) => {
    const rawToken = `t3xs_method_${authMethod}`;
    await createSession(db, {
      rawToken,
      userId,
      authMethod,
      createdAt: NOW,
      expiresAt: EXPIRES,
    });
    await expect(findActiveSessionByToken(db, rawToken, LATER)).resolves.toMatchObject({
      auth_method: authMethod,
    });
  });

  it('ends every session of one user and can keep the current one', async () => {
    const owner = (await createUser(db, { name: 'Many browsers' })).id;
    const other = (await createUser(db, { name: 'Somebody else' })).id;
    const start = (rawToken: string, id: string) =>
      createSession(db, {
        rawToken,
        userId: id,
        authMethod: 'google',
        createdAt: NOW,
        expiresAt: EXPIRES,
      });
    const current = await start('t3xs_everywhere_1', owner);
    const second = await start('t3xs_everywhere_2', owner);
    await start('t3xs_everywhere_other', other);

    await expect(
      revokeUserSessions(db, owner, { keepSessionId: current.id, now: LATER })
    ).resolves.toEqual([second.id]);
    await expect(findActiveSessionByToken(db, 't3xs_everywhere_1', LATER)).resolves.not.toBeNull();
    await expect(findActiveSessionByToken(db, 't3xs_everywhere_2', LATER)).resolves.toBeNull();

    await expect(revokeUserSessions(db, owner, { now: LATER })).resolves.toEqual([current.id]);
    await expect(
      findActiveSessionByToken(db, 't3xs_everywhere_other', LATER)
    ).resolves.not.toBeNull();
  });

  it('lists only active sessions owned by the user', async () => {
    const otherUserId = (await createUser(db, { name: 'Other session owner' })).id;
    await createSession(db, {
      rawToken: 't3xs_other_user_session',
      userId: otherUserId,
      authMethod: 'local_password',
      createdAt: NOW,
      expiresAt: EXPIRES,
    });

    const sessions = await listActiveSessions(db, userId, LATER);

    expect(sessions.length).toBeGreaterThan(0);
    expect(sessions.every((session) => session.user_id === userId)).toBe(true);
    expect(sessions.every((session) => session.revoked_at === null)).toBe(true);
    expect(sessions.every((session) => new Date(session.expires_at) > LATER)).toBe(true);
  });

  it('revokes only a session owned by the caller', async () => {
    const created = await createSession(db, {
      rawToken: 't3xs_owned_revoke_session',
      userId,
      authMethod: 'local_password',
      createdAt: NOW,
      expiresAt: EXPIRES,
    });

    await expect(revokeSession(db, created.id, 'user_not_owner', LATER)).resolves.toBeNull();
    await expect(
      findActiveSessionByToken(db, 't3xs_owned_revoke_session', LATER)
    ).resolves.toMatchObject({
      id: created.id,
    });

    await expect(revokeSession(db, created.id, userId, LATER)).resolves.toMatchObject({
      id: created.id,
      revoked_at: LATER.toISOString(),
    });
  });

  it('deletes sessions only after their time is over', async () => {
    const ended = await createSession(db, {
      rawToken: 't3xs_expired_cleanup_session',
      userId,
      authMethod: 'email',
      createdAt: NOW,
      expiresAt: LATER,
    });

    await deleteExpiredSessions(db, LATER);
    expect(await findSessionById(db, ended.id)).not.toBeNull();

    await deleteExpiredSessions(db, new Date(LATER.getTime() + 1));
    expect(await findSessionById(db, ended.id)).toBeNull();
    expect((await listActiveSessions(db, userId, LATER)).length).toBeGreaterThan(0);
  });
});
