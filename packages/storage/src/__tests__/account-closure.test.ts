import { eq } from 'drizzle-orm';
import type postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AnyDB } from '../adapters';
import {
  closeAccount,
  deletionCutoff,
  eraseAccount,
  eraseDeletedProjects,
  findAccountsToErase,
  reopenAccount,
} from '../queries/account-closure';
import { createApiKey, findApiKeyByValue } from '../queries/api-keys';
import { listProjectGrantViews } from '../queries/collaboration-reads';
import { listPublicContentSnapshots } from '../queries/content-snapshots';
import { findConversationById, insertConversation } from '../queries/conversations';
import { setGlobalSetting } from '../queries/global-settings';
import {
  deleteProject,
  findProjectById,
  findProjectByIdIncludingDeleted,
  insertProject,
} from '../queries/projects';
import { createSession, findActiveSessionByToken } from '../queries/sessions';
import {
  createAccount,
  createUser,
  findUserById,
  findUserProfilesByIds,
  searchUserProfiles,
  updateUser,
} from '../queries/users';
import {
  changeSources,
  conversations,
  exploreLikes,
  lastSeenVersions,
  namespaces,
  savedDraftMoves,
} from '../schema';
import {
  collaborationInvitations,
  drafts,
  namespaceMemberships,
  projectGrants,
  sessions,
} from '../schema-trees';
import { createTestDB } from './setup';

const NOW = new Date('2026-12-01T08:00:00.000Z');
const day = (days: number) => new Date(NOW.getTime() + days * 24 * 60 * 60 * 1000);

describe('Closing and erasing an account', () => {
  let db: AnyDB;
  let raw: postgres.Sql;
  let cleanup: () => Promise<void>;
  let next = 0;

  beforeAll(async () => {
    const setup = await createTestDB();
    ({ db, cleanup } = setup);
    raw = setup.sql;
  });
  afterAll(async () => cleanup());

  async function person(mark: string) {
    next += 1;
    const user = await createUser(db, {
      email: `${mark}@person.test`,
      email_verified: true,
      name: `${mark} Name`,
      avatar_url: `https://pictures.test/${mark}.png`,
    });
    await raw`UPDATE users SET username = ${`${mark}-user`} WHERE id = ${user.id}`;
    const namespaceId = `ns_${mark}`;
    await db.insert(namespaces).values({
      namespaceId,
      slug: `space-${next}`,
      kind: 'personal',
      ownerUserId: user.id,
      displayName: `${mark} Name`,
    });
    await createAccount(db, {
      user_id: user.id,
      provider: 'github',
      provider_account_id: `github-${mark}`,
    });
    await db.insert(sessions).values({
      id: `sess_old_${mark}`,
      tokenHash: `old-${mark}`,
      userId: user.id,
      authMethod: 'github',
      userAgent: `${mark} Browser`,
      expiresAt: day(400),
    });
    return { id: user.id, namespaceId, slug: `space-${next}` };
  }

  async function snapshot(namespaceId: string, projectId: string, title: string) {
    await raw`INSERT INTO content_snapshots (snapshot_id, namespace_id, source_project_id,
      commit_digest, state_digest, preview_digest, show_source, title, summary, tags, body_format,
      body, body_hash, schema_status, published_by)
      VALUES (${`cs_${title}`}, ${namespaceId}, ${projectId}, 'c', 's', ${title}, false, ${title},
        '', '[]', 'json', '{}', 'h', 'unbound', 'someone')`;
  }

  async function sendProposal(projectId: string, workspaceId: string) {
    await raw`INSERT INTO transition_objects (digest, kind, schema, canonical_json)
      VALUES ('sha256:test', 'effect', 'test', '{}')`;
    await raw`INSERT INTO transition_proposal_memberships (transition_id, project_id, workspace_id,
      workspace_revision, ref_name, proposal_digest, effect_digest, request_kind,
      request_canonical_json, request_digest, actor_kind, actor_id, request_id)
      VALUES ('transition_test', ${projectId}, ${workspaceId}, 1, 'main', 'sha256:test',
        'sha256:test', 'structured_yops', '{}', 'r', 'human', 'someone', 'request')`;
  }

  /** Every place in the database that still holds the text, as table.column. */
  async function placesWith(text: string): Promise<string[]> {
    const columns = await raw<{ t: string; c: string }[]>`
      SELECT table_name AS t, column_name AS c FROM information_schema.columns
      JOIN information_schema.tables USING (table_schema, table_name)
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`;
    const found: string[] = [];
    for (const { t, c } of columns) {
      const [row] = await raw`SELECT 1 FROM ${raw(t)}
        WHERE strpos(lower(${raw(c)}::text), ${text.toLowerCase()}) > 0 LIMIT 1`;
      if (row) found.push(`${t}.${c}`);
    }
    return found.sort();
  }

  it('closes at once and brings back exactly what it closed', async () => {
    const ann = await person('ann');
    const bo = await person('bo');
    const [open, publicOne, earlier, others] = await Promise.all([
      insertProject(db, { name: 'Open', namespaceId: ann.namespaceId }),
      insertProject(db, { name: 'Public', namespaceId: ann.namespaceId, visibility: 'public' }),
      insertProject(db, { name: 'Earlier', namespaceId: ann.namespaceId }),
      insertProject(db, { name: 'Others', namespaceId: bo.namespaceId }),
    ]);
    await deleteProject(db, earlier.projectId);
    await snapshot(ann.namespaceId, publicOne.projectId, 'ann-page');
    await createSession(db, {
      rawToken: 't3xs_ann',
      userId: ann.id,
      authMethod: 'github',
      createdAt: NOW,
      expiresAt: day(30),
    });
    await createApiKey(db, { userId: ann.id, name: 'ann key', keyValue: 't3xk_ann_key_value' });

    const closed = await closeAccount(db, ann.id, NOW);
    expect(closed?.closedAt).toEqual(NOW);
    expect(closed?.endedSessions).toHaveLength(2);
    // Closing twice keeps the first moment, so the 30 days do not start again.
    expect((await closeAccount(db, ann.id, day(1)))?.closedAt).toEqual(NOW);

    expect(await findActiveSessionByToken(db, 't3xs_ann', NOW)).toBeNull();
    expect(await findApiKeyByValue(db, 't3xk_ann_key_value')).toBeNull();
    for (const project of [open, publicOne, earlier]) {
      expect(await findProjectById(db, project.projectId)).toBeNull();
    }
    expect(await findProjectById(db, others.projectId)).not.toBeNull();
    expect((await listPublicContentSnapshots(db, { limit: 10 })).items).toEqual([]);
    expect(await searchUserProfiles(db, 'ann')).toEqual([]);
    expect(await findUserProfilesByIds(db, [ann.id, bo.id])).toEqual(
      expect.arrayContaining([
        { id: ann.id, username: 'deleted-user', name: 'Deleted user', avatarUrl: null },
        expect.objectContaining({ id: bo.id, username: 'bo-user' }),
      ])
    );

    expect(await reopenAccount(db, ann.id)).toBe(true);
    expect(await reopenAccount(db, ann.id)).toBe(false);
    expect(await findProjectById(db, open.projectId)).not.toBeNull();
    expect(await findProjectById(db, publicOne.projectId)).not.toBeNull();
    expect(await findProjectById(db, earlier.projectId)).toBeNull();
    expect((await listPublicContentSnapshots(db, { limit: 10 })).items).toHaveLength(1);
    expect((await searchUserProfiles(db, 'ann')).map((found) => found.id)).toEqual([ann.id]);
    // Old secrets stay dead.
    expect(await findActiveSessionByToken(db, 't3xs_ann', NOW)).toBeNull();
    expect(await findApiKeyByValue(db, 't3xk_ann_key_value')).toBeNull();
  });

  it('leaves nothing personal in any table and keeps the work of other people', async () => {
    const mark = 'vanish';
    const gone = await person(mark);
    const stays = await person('stays');
    await updateUser(db, gone.id, { default_model: `${mark}-model` });
    const own = await insertProject(db, {
      name: `${mark}-repository`,
      namespaceId: gone.namespaceId,
      ownerId: gone.id,
    });
    const shared = await insertProject(db, { name: 'Shared', namespaceId: stays.namespaceId });
    await insertConversation(db, { projectId: own.projectId, title: `${mark} chat` });
    await snapshot(gone.namespaceId, own.projectId, `${mark}-page`);
    await raw`INSERT INTO state_presentations (project_id, commit_digest, presentation_digest,
      document, created_by) VALUES (${own.projectId}, 'c', 'p', ${raw.json({ mark })}, ${gone.id})`;
    await raw`INSERT INTO events (type, project_id, payload)
      VALUES ('test', ${own.projectId}, ${raw.json({ mark })})`;

    // What this person did in the repository of someone else.
    const secret = await insertConversation(db, {
      projectId: shared.projectId,
      title: `${mark} private`,
      owner: { kind: 'human', id: gone.id },
    });
    const open = await insertConversation(db, {
      projectId: shared.projectId,
      title: 'For everyone',
      owner: { kind: 'human', id: gone.id },
    });
    await db
      .update(conversations)
      .set({ visibility: 'project' })
      .where(eq(conversations.conversationId, open.conversationId));
    // One draft was never sent. The other one is behind a proposal, which others can see.
    for (const id of ['unsent', 'sent']) {
      await db.insert(drafts).values({
        id: `draft_${id}`,
        projectId: shared.projectId,
        workspaceId: `workspace_${id}`,
        title: id === 'unsent' ? `${mark} draft` : 'Sent draft',
        ownerPrincipalKind: 'human',
        ownerPrincipalId: gone.id,
        targetBranch: id,
        createdAt: NOW,
        updatedAt: NOW,
      });
    }
    await sendProposal(shared.projectId, 'workspace_sent');
    await db.insert(changeSources).values({
      projectId: shared.projectId,
      workspaceId: 'workspace_unsent',
      actionId: 'a',
      quote: `${mark} said this`,
    });
    await db.insert(savedDraftMoves).values({
      projectId: shared.projectId,
      workspaceId: 'workspace_unsent',
      actionId: 'a',
      moves: [{ from: ['notes'], to: [`${mark} notes`] }],
    });
    await db.insert(projectGrants).values({
      grantId: 'grant_vanish',
      projectId: shared.projectId,
      namespaceId: stays.namespaceId,
      principalKind: 'human',
      principalId: gone.id,
      role: 'editor',
    });
    await db.insert(namespaceMemberships).values({
      membershipId: 'member_vanish',
      namespaceId: gone.namespaceId,
      principalKind: 'human',
      principalId: gone.id,
      role: 'owner',
    });
    await db.insert(exploreLikes).values({ personId: gone.id, projectId: shared.projectId });
    await db.insert(lastSeenVersions).values({
      projectId: shared.projectId,
      personId: gone.id,
      refName: 'main',
      commitDigest: 'c',
    });
    await db.insert(collaborationInvitations).values({
      invitationId: 'inv_vanish',
      namespaceId: stays.namespaceId,
      projectId: shared.projectId,
      recipientEmail: `${mark}@person.test`,
      role: 'viewer',
      tokenHash: 'inv-hash',
      createdByPrincipalKind: 'human',
      createdByPrincipalId: stays.id,
      expiresAt: day(400),
    });
    await createApiKey(db, { userId: gone.id, name: `${mark} key`, keyValue: 't3xk_vanish_key' });
    await setGlobalSetting(db, `profile_timezone:${gone.id}`, { timezone: mark });
    expect((await placesWith(mark)).length).toBeGreaterThan(10);

    const members = async () =>
      (await listProjectGrantViews(db, shared.projectId)).map(({ principal }) => principal);
    expect(await members()).toMatchObject([{ email: `${mark}@person.test` }]);

    // Nothing happens while the account is open, or before the 30 days are over.
    expect(await eraseAccount(db, gone.id, { closedBefore: day(100) })).toBe(false);
    await closeAccount(db, gone.id, NOW);
    expect(await members()).toMatchObject([
      { displayName: 'Deleted user', email: null, avatarUrl: null },
    ]);
    expect(await findAccountsToErase(db, { closedBefore: deletionCutoff(day(29)) })).toEqual([]);
    expect(await eraseAccount(db, gone.id, { closedBefore: deletionCutoff(day(29)) })).toBe(false);
    const closedBefore = deletionCutoff(day(30));
    expect(await findAccountsToErase(db, { closedBefore })).toEqual([gone.id]);
    expect(await eraseAccount(db, gone.id, { closedBefore, now: day(30) })).toBe(true);
    expect(await findAccountsToErase(db, { closedBefore })).toEqual([]);
    expect(await reopenAccount(db, gone.id)).toBe(false);

    // This test made the ID ns_vanish from the name, so that one stays.
    expect((await placesWith(mark)).filter((place) => !place.endsWith('namespace_id'))).toEqual([]);
    expect(await placesWith(gone.id)).toEqual([
      'conversations.owner_principal_id',
      'drafts.owner_principal_id',
      'namespaces.owner_user_id',
      'users.id',
    ]);
    expect(await findUserById(db, gone.id)).toMatchObject({ email: null, name: null });
    expect(await findProjectByIdIncludingDeleted(db, own.projectId)).toBeNull();
    expect(await findProjectById(db, shared.projectId)).not.toBeNull();
    expect(await findConversationById(db, open.conversationId)).not.toBeNull();
    expect(await findConversationById(db, secret.conversationId)).toBeNull();
    const left = await db.select({ id: drafts.id }).from(drafts);
    expect(left).toEqual([{ id: 'draft_sent' }]);
    expect((await findUserProfilesByIds(db, [gone.id]))[0]?.name).toBe('Deleted user');
    // The address stays taken.
    await expect(
      db.insert(namespaces).values({
        namespaceId: 'ns_copycat',
        slug: gone.slug,
        kind: 'personal',
        ownerUserId: stays.id,
        displayName: 'Copycat',
      })
    ).rejects.toThrow();
  });

  it('erases old deleted repositories, but not those of a closed account', async () => {
    const cy = await person('cy');
    const di = await person('di');
    const make = (name: string, namespaceId: string) => insertProject(db, { name, namespaceId });
    const [old, recent, live, closing] = await Promise.all([
      make('Old', cy.namespaceId),
      make('Recent', cy.namespaceId),
      make('Live', cy.namespaceId),
      make('Closing', di.namespaceId),
    ]);
    const deletedOn = (projectId: string, at: Date) =>
      raw`UPDATE projects SET deleted_at = ${at} WHERE project_id = ${projectId}`;
    await deletedOn(old.projectId, day(-31));
    await deletedOn(recent.projectId, day(-29));
    await closeAccount(db, di.id, day(-31));

    const errors: unknown[] = [];
    const erased = await eraseDeletedProjects(db, {
      deletedBefore: deletionCutoff(NOW),
      onError: (_id, error) => errors.push(error),
    });
    expect({ erased, errors }).toEqual({ erased: 1, errors: [] });
    const left = async (id: string) => (await findProjectByIdIncludingDeleted(db, id)) !== null;
    expect(await left(old.projectId)).toBe(false);
    expect(await left(recent.projectId)).toBe(true);
    expect(await left(live.projectId)).toBe(true);
    expect(await left(closing.projectId)).toBe(true);
  });
});
