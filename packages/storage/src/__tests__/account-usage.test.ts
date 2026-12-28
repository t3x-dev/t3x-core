import type postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AnyDB } from '../adapters';
import { createApiKey } from '../queries/api-keys';
import { getOwnedCheckCounts } from '../queries/check-counts';
import { countConnectedAppRequest, getConnectedAppUsage } from '../queries/connected-app-requests';
import { insertConversation } from '../queries/conversations';
import { saveMaterialFile } from '../queries/material-files';
import { insertProject } from '../queries/projects';
import { getOwnedRepositoryStorage, getStoredBytes } from '../queries/stored-bytes';
import { insertTurn } from '../queries/turns';
import { createTestDB, testData } from './setup';

describe('Account usage', () => {
  let db: AnyDB;
  let sql: postgres.Sql;
  let cleanup: () => Promise<void>;

  beforeAll(async () => {
    ({ db, sql, cleanup } = await createTestDB());
  });
  afterAll(async () => {
    await cleanup();
  });

  const project = async (name: string, owner = 'owner') => {
    const { projectId } = await insertProject(db, { name });
    await sql`UPDATE projects SET owner_id = ${owner} WHERE project_id = ${projectId}`;
    return projectId;
  };
  const object = (digest: string, body: object) =>
    sql`INSERT INTO transition_objects (digest, kind, schema, canonical_json)
        VALUES (${digest}, 'k', 's', ${JSON.stringify(body)})`;
  const commit = (projectId: string, digest: string) =>
    sql`INSERT INTO transition_commits (project_id, digest, media_type) VALUES (${projectId}, ${digest}, 'm')`;

  it('measures files, chats and history separately', async () => {
    const id = await project('Measured');
    const empty = await project('Empty');
    const bytes = Buffer.alloc(50_000, 7);
    await sql`INSERT INTO materials (id, project_id, source_type, content_text, content_hash)
              VALUES ('mat_1', ${id}, 'upload', 'short text', 'hash')`;
    await saveMaterialFile(db, 'mat_1', { bytes });
    const { conversationId } = await insertConversation(db, testData.conversation(id));
    await insertTurn(db, testData.turn(id, conversationId, { content: 'a'.repeat(1_000) }));

    const [row] = await getStoredBytes(db, [id]);
    // The original size counts, even when the database could pack the file smaller.
    expect(row?.files).toBeGreaterThanOrEqual(50_000);
    expect(row?.files).toBeLessThan(50_200);
    expect(row?.chats).toBeGreaterThanOrEqual(1_000);
    expect(row?.chats).toBeLessThan(1_200);
    expect(row?.total).toBe(row!.files + row!.chats + row!.history);
    expect(await getStoredBytes(db, [empty])).toMatchObject([{ files: 0, chats: 0 }]);
    expect(await getStoredBytes(db, [])).toEqual([]);
  });

  it('counts an object once inside a project, and for each project that uses it', async () => {
    const first = await project('First', 'sharer');
    const second = await project('Second', 'sharer');
    const before = await getStoredBytes(db, [first, second]);
    await object('state', { text: 'x'.repeat(1_500) });
    await object('decision', { ok: true });
    const body = { result: { digest: 'state' }, decision: { digest: 'decision' } };
    await object('commit-1', { ...body, n: 1 });
    await object('commit-2', { ...body, n: 2 });
    await commit(first, 'commit-1');
    await commit(first, 'commit-2');
    await commit(second, 'commit-1');

    const after = await getStoredBytes(db, [first, second]);
    const grown = (id: string) =>
      after.find((row) => row.project_id === id)!.history -
      before.find((row) => row.project_id === id)!.history;
    for (const id of [first, second]) {
      expect(grown(id)).toBeGreaterThan(1_500);
      expect(grown(id)).toBeLessThan(2_000);
    }
  });

  it('lists only what the user owns, largest first, and keeps deleted repositories visible', async () => {
    const small = await project('Small', 'lister');
    const large = await project('Large', 'lister');
    await project('Someone else', 'other');
    await sql`UPDATE projects SET deleted_at = NOW() WHERE project_id = ${large}`;
    await sql`INSERT INTO materials (id, project_id, source_type, content_text, content_hash)
              VALUES ('mat_2', ${large}, 'upload', ${'y'.repeat(1_000)}, 'hash')`;

    expect(await getOwnedRepositoryStorage(db, 'lister')).toMatchObject([
      { project_id: large, name: 'Large', deleted: true },
      { project_id: small, name: 'Small', deleted: false },
    ]);
  });

  it('counts checks and runs in the repositories a user owns', async () => {
    const id = await project('Checked', 'checker');
    await project('Never checked', 'checker');
    const other = await project('Not theirs', 'other-checker');
    for (const [run, projectId, at] of [
      ['in-1', id, '2026-12-10T00:00:00Z'],
      ['in-2', id, '2026-12-11T00:00:00Z'],
      ['before', id, '2026-11-10T00:00:00Z'],
      ['other', other, '2026-12-10T00:00:00Z'],
    ] as const)
      await sql`INSERT INTO validation_runs
        (id, project_id, workspace_id, subject_type, subject_hash, workflow_name, workflow_hash,
         input_hash, validator_hash, environment_hash, provider, status, gate_status, summary,
         result_json, created_at, started_at, finished_at)
        VALUES (${run}, ${projectId}, 'ws', 'workspace_draft', 'h', 'w', 'h', 'h', 'h', 'h', 'native',
         'passed', 'passed', '', '{}', ${at}, ${at}, ${at})`;
    expect(
      await getOwnedCheckCounts(db, {
        user_id: 'checker',
        from: new Date('2026-12-01T00:00:00Z'),
        to: new Date('2026-12-31T00:00:00Z'),
      })
    ).toEqual([{ project_id: id, name: 'Checked', checks: 2 }]);
  });

  it('adds up requests by app and UTC day, and keeps them after the key is gone', async () => {
    const key = await createApiKey(db, {
      name: 'Editor app',
      keyValue: 't3xk_account_usage_test',
      userId: 'app-user',
    });
    const count = (key_id: string, at: string) =>
      countConnectedAppRequest(db, {
        key_id,
        user_id: 'app-user',
        project_id: null,
        at: new Date(at),
      });
    // All at once, so a lost update would show.
    await Promise.all(Array.from({ length: 20 }, () => count(key.id, '2026-12-01T23:59:59Z')));
    await count(key.id, '2026-12-02T00:00:00Z');
    await count(key.id, '2026-11-30T23:59:59Z');
    await count('ak_gone', '2026-12-02T10:00:00Z');

    const range = { from: new Date('2026-12-01T00:00:00Z'), to: new Date('2026-12-31T00:00:00Z') };
    expect(await getConnectedAppUsage(db, { user_id: 'app-user', ...range })).toEqual([
      {
        key_id: key.id,
        name: 'Editor app',
        client_id: null,
        project_id: null,
        requests: 21,
        last_day: '2026-12-02',
      },
      {
        key_id: 'ak_gone',
        name: null,
        client_id: null,
        project_id: null,
        requests: 1,
        last_day: '2026-12-02',
      },
    ]);
    expect(await getConnectedAppUsage(db, { user_id: 'nobody', ...range })).toEqual([]);
  });
});
