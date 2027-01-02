import { getTableConfig } from 'drizzle-orm/pg-core';
import { afterEach, describe, expect, it } from 'vitest';
import {
  closePostgresStorage,
  createPostgresBootstrapStorage,
  createPostgresRuntimeStorage,
  createPostgresStorage,
  getPostgresClient,
  migratePostgresStorage,
  POSTGRES_SCHEMA_VERSION,
} from '../adapters/postgres';
import { insertDraftMoves, listDraftMoves } from '../queries/draft-moves';
import { findRepositoryObjectAddress } from '../queries/repository-object-addresses';
import { removeRequestNote } from '../queries/request-note-removal';
import { findRequestNotes, keepRequestNotes } from '../queries/request-notes';
import { createValidationRun } from '../queries/validation-runs';
import { projects } from '../schema';
import { createTestDB } from './setup';

function validationRunInput(projectId: string) {
  return {
    project_id: projectId,
    workspace_id: 'ws:main',
    subject_hash: 'subject',
    workflow_name: 'config',
    workflow_hash: 'workflow',
    input_hash: 'input',
    validator_hash: 'validator',
    provider: 'local',
    status: 'passed' as const,
    gate_status: 'ready' as const,
  };
}

let cleanup: (() => Promise<void>) | undefined;

afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
});

describe('PostgreSQL schema migrations', () => {
  it('upgrades v112 so that no project or connection gets a new right', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(`
      ALTER TABLE projects DROP COLUMN apps_may_merge;
      ALTER TABLE repository_agent_delegations DROP COLUMN branch_work;
      UPDATE _schema_version SET version = 112;
      INSERT INTO projects (project_id, name, created_at, apps_may_approve)
        VALUES ('on', 'On', NOW(), TRUE), ('off', 'Off', NOW(), FALSE);
      INSERT INTO api_keys (id, name, key_prefix, key_hash, created_at)
        VALUES ('ak_dlg_a', 'A', 'a', 'a', NOW());
      INSERT INTO repository_agent_delegations (key_id, client_id, branch, branch_only, mode)
        VALUES ('ak_dlg_a', 'claude', 'main', FALSE, 'commit');
    `);
    const config = { connectionString: setup.connectionString };
    const merging = async () =>
      (await setup.sql`SELECT project_id FROM projects WHERE apps_may_merge ORDER BY 1`).map(
        (row) => row.project_id
      );
    await migratePostgresStorage(config);
    expect(await merging()).toEqual(['on']);
    expect(await setup.sql`SELECT branch_work FROM repository_agent_delegations`).toEqual([
      { branch_work: false },
    ]);
    await setup.sql`INSERT INTO projects (project_id, name, created_at) VALUES ('new', 'New', NOW())`;
    // Repeating the upgrade keeps later choices.
    await setup.sql`UPDATE _schema_version SET version = 112`;
    await migratePostgresStorage(config);
    expect(await merging()).toEqual(['new', 'on']);
  });

  it('upgrades v119 so that connected apps can renew', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(`
      ALTER TABLE repository_agent_delegations DROP COLUMN renewal, DROP COLUMN renewed_at;
      UPDATE _schema_version SET version = 119;
      INSERT INTO api_keys (id, name, key_prefix, key_hash, created_at)
        VALUES ('ak_dlg_a', 'A', 'a', 'a', NOW());
      INSERT INTO repository_agent_delegations (key_id, client_id, branch, branch_only, mode)
        VALUES ('ak_dlg_a', 'claude', 'main', FALSE, 'commit');
    `);
    await migratePostgresStorage({ connectionString: setup.connectionString });
    expect(await setup.sql`SELECT renewal, renewed_at FROM repository_agent_delegations`).toEqual([
      { renewal: 0, renewed_at: null },
    ]);
  });

  it('upgrades v99 so only projects where an app can approve today keep that', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(`
      ALTER TABLE projects DROP COLUMN apps_may_approve;
      ALTER TABLE repository_agent_delegations DROP COLUMN schema_write;
      UPDATE _schema_version SET version = 99;
      INSERT INTO projects (project_id, name, created_at)
        VALUES ('approves', 'Approves', NOW()), ('stopped', 'Stopped', NOW()), ('plain', 'Plain', NOW());
      INSERT INTO api_keys (id, name, key_prefix, key_hash, project_id, principal_kind, transition_scopes, created_at, revoked_at)
        VALUES
          ('ak_a', 'A', 'a', 'a', 'approves', 'agent', '["transition:decide:accept"]', NOW(), NULL),
          ('ak_b', 'B', 'b', 'b', 'stopped', 'agent', '["transition:decide:accept"]', NOW(), NOW()),
          ('ak_c', 'C', 'c', 'c', 'plain', 'agent', '["transition:propose"]', NOW(), NULL);
    `);
    const config = { connectionString: setup.connectionString };
    const allowed = async () =>
      (
        await setup.sql`SELECT project_id FROM projects WHERE apps_may_approve ORDER BY project_id`
      ).map((row) => row.project_id);
    await migratePostgresStorage(config);
    expect(await allowed()).toEqual(['approves']);
    // Repeating the upgrade does not undo the owner's later choice.
    await setup.sql`UPDATE projects SET apps_may_approve = FALSE`;
    await setup.sql`UPDATE _schema_version SET version = 99`;
    await migratePostgresStorage(config);
    expect(await allowed()).toEqual([]);
  });

  it('drops the unused tables of v113, but keeps one that still holds rows', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    const left = async () =>
      (
        await setup.sql`SELECT tablename FROM pg_tables
          WHERE schemaname = 'public' AND tablename IN ('agent_drafts', 'node_relations', 'workspace_deployments')`
      ).map(({ tablename }) => tablename);
    expect(await left()).toEqual([]);
    await setup.sql.unsafe(`
      CREATE TABLE agent_drafts (draft_id TEXT PRIMARY KEY);
      CREATE TABLE node_relations (id TEXT PRIMARY KEY);
      CREATE TABLE workspace_deployments (
        id TEXT PRIMARY KEY
      );
      INSERT INTO node_relations VALUES ('kept');
      UPDATE _schema_version SET version = 113;
    `);
    const config = { connectionString: setup.connectionString };
    await migratePostgresStorage(config);
    expect(await left()).toEqual(['node_relations']);
    expect(await setup.sql`SELECT id FROM node_relations`).toEqual([{ id: 'kept' }]);
    expect(await setup.sql`SELECT version FROM _schema_version`).toEqual([
      { version: POSTGRES_SCHEMA_VERSION },
    ]);
  });

  it('drops the unused tables of v115, but keeps one that still holds rows', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    const unused = [
      'content_snapshots',
      'deploy_agents',
      'recipes',
      'repository_run_requests',
      'runs',
      'saved_comparisons',
      'source_text_revisions',
      'workspace_deliveries',
    ];
    const left = async () =>
      (
        await setup.sql`SELECT tablename FROM pg_tables
          WHERE schemaname = 'public' AND tablename IN ${setup.sql(unused)}`
      ).map(({ tablename }) => tablename);
    expect(await left()).toEqual([]);
    for (const table of unused) {
      await setup.sql`CREATE TABLE ${setup.sql(table)} (
        id TEXT PRIMARY KEY, project_id TEXT REFERENCES projects(project_id) ON DELETE CASCADE
      )`;
    }
    await setup.sql.unsafe(`
      INSERT INTO recipes (id) VALUES ('kept');
      UPDATE _schema_version SET version = 115;
    `);
    const config = { connectionString: setup.connectionString };
    await migratePostgresStorage(config);
    expect(await left()).toEqual(['recipes']);
    expect(await setup.sql`SELECT id FROM recipes`).toEqual([{ id: 'kept' }]);
    expect(await setup.sql`SELECT version FROM _schema_version`).toEqual([
      { version: POSTGRES_SCHEMA_VERSION },
    ]);
  });

  it('forgets the GitHub keys of v114 and keeps every other setting', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(`
      INSERT INTO global_settings (key, value) VALUES
        ('github_connection_v1_user_a', '{}'), ('github_change_v1_turn', '{}'), ('kept', '{}');
      UPDATE _schema_version SET version = 114;
    `);
    await migratePostgresStorage({ connectionString: setup.connectionString });
    expect(
      await setup.sql`SELECT key FROM global_settings WHERE key = 'kept' OR key LIKE 'github%'`
    ).toEqual([{ key: 'kept' }]);
  });

  it('migrates legacy Workspace chats from both source links and prior iterations, once', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(`
      DROP TABLE workspace_chat_threads;
      UPDATE _schema_version SET version = 91;
      INSERT INTO projects(project_id, name, namespace_id, created_at) VALUES
        ('p-chat', 'Chat', 'ns_t3x_dev', NOW()), ('p-other', 'Other', 'ns_t3x_dev', NOW());
      INSERT INTO conversations(conversation_id, project_id, metadata_json, created_at) VALUES
        ('attached', 'p-chat', NULL, NOW()), ('old', 'p-chat', '{"workspace_id":"w"}', NOW()),
        ('invalid', 'p-chat', 'broken JSON', NOW()), ('foreign', 'p-other', '{"workspace_id":"w"}', NOW());
      INSERT INTO drafts(id, project_id, title, workspace_id, workspace_state_json, created_at, updated_at)
        VALUES ('d-chat','p-chat','Chat','w','{"sourceBundle":[{"type":"chat","conversationId":"attached"},{"type":"chat","conversationId":"foreign"}]}',NOW(),NOW());
    `);
    const config = { connectionString: setup.connectionString };
    await migratePostgresStorage(config);
    await setup.sql`UPDATE workspace_chat_threads SET archived = TRUE WHERE conversation_id = 'old'`;
    await migratePostgresStorage(config);
    expect(
      await setup.sql`SELECT conversation_id, archived FROM workspace_chat_threads ORDER BY conversation_id`
    ).toEqual([
      { conversation_id: 'attached', archived: false },
      { conversation_id: 'old', archived: true },
    ]);
    await setup.sql`DELETE FROM conversations WHERE conversation_id = 'attached'`;
    await setup.sql`DELETE FROM drafts WHERE id = 'd-chat'`;
    expect(await setup.sql`SELECT * FROM workspace_chat_threads`).toHaveLength(0);
  });

  it('upgrades v88 without inferring a revision parent for historical presentations', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(`
      INSERT INTO projects(project_id, name, namespace_id, created_at)
      VALUES ('existing-presentation', 'Existing-Presentation', 'ns_t3x_dev', NOW());
      ALTER TABLE state_presentations DROP COLUMN revision_parent_digest;
      INSERT INTO state_presentations(project_id, commit_digest, presentation_digest, document, created_by)
      VALUES ('existing-presentation','commit','digest','{}','author');
      UPDATE _schema_version SET version = 88;
    `);
    const config = { connectionString: setup.connectionString };
    await migratePostgresStorage(config);
    await migratePostgresStorage(config);
    expect(
      await setup.sql`SELECT revision_parent_digest, document FROM state_presentations`
    ).toEqual([{ revision_parent_digest: null, document: {} }]);
  });

  it('adds change sources to a v93 database and preserves them on repeat migration', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(`
      INSERT INTO projects(project_id, name, namespace_id, created_at)
      VALUES ('sourced', 'Sourced', 'ns_t3x_dev', NOW());
      DROP TABLE change_sources, material_files;
      UPDATE _schema_version SET version = 93;
    `);
    const config = { connectionString: setup.connectionString };
    await migratePostgresStorage(config);
    await setup.sql`INSERT INTO change_sources(project_id, workspace_id, action_id, quote)
      VALUES ('sourced', 'ws', 'edit', 'Exact words')`;
    await migratePostgresStorage(config);
    expect(await setup.sql`SELECT quote, confirmed_by FROM change_sources`).toEqual([
      { quote: 'Exact words', confirmed_by: null },
    ]);
    await expect(
      setup.sql`UPDATE change_sources SET page = 2 WHERE action_id = 'edit'`
    ).rejects.toThrow('change_sources_file');
  });

  it('adds saved moves to a v107 database and preserves them on repeat migration', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(`
      INSERT INTO projects(project_id, name, namespace_id, created_at)
      VALUES ('moved', 'Moved', 'ns_t3x_dev', NOW());
      DROP TABLE draft_moves;
      UPDATE _schema_version SET version = 107;
    `);
    const config = { connectionString: setup.connectionString };
    await migratePostgresStorage(config);
    const key = { projectId: 'moved', workspaceId: 'ws' };
    const moves = [{ from: ['trip', 'a.yaml'], to: ['trip', 'plans', 'a.yaml'] }];
    await insertDraftMoves(setup.db, { ...key, actionId: 'edit' }, moves);
    await insertDraftMoves(setup.db, { ...key, actionId: 'none' }, []);
    await migratePostgresStorage(config);
    expect([...(await listDraftMoves(setup.db, key))]).toEqual([['edit', moves]]);
    expect((await listDraftMoves(setup.db, key, ['other'])).size).toBe(0);
  });

  it('adds request notes to a v120 database and keeps the first note of an edit', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(`
      INSERT INTO projects(project_id, name, namespace_id, created_at)
      VALUES ('asked', 'Asked', 'ns_t3x_dev', NOW());
      DROP TABLE request_notes;
      UPDATE _schema_version SET version = 120;
    `);
    const config = { connectionString: setup.connectionString };
    await migratePostgresStorage(config);
    const key = { projectId: 'asked', workspaceId: 'ws' };
    const first = { actionId: 'edit', digest: 'sha256:first', note: 'first' };
    expect(await keepRequestNotes(setup.db, key, [first])).toEqual([first]);
    await migratePostgresStorage(config);
    expect(
      await keepRequestNotes(setup.db, key, [{ ...first, digest: 'sha256:later', note: 'later' }])
    ).toEqual([first]);
    expect(await findRequestNotes(setup.db, 'asked', ['sha256:first'])).toEqual([first]);
    expect(await findRequestNotes(setup.db, 'other', ['sha256:first'])).toEqual([]);
  });

  it('lets a person remove the words of a v121 database, with who and when', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(`
      INSERT INTO projects(project_id, name, namespace_id, created_at)
      VALUES ('asked', 'Asked', 'ns_t3x_dev', NOW());
      ALTER TABLE request_notes DROP COLUMN removed_by, DROP COLUMN removed_at;
      ALTER TABLE request_notes ALTER COLUMN note SET NOT NULL;
      ALTER TABLE transition_proposal_preparations DROP COLUMN reduced_digest;
      ALTER TABLE transition_proposal_memberships DROP COLUMN reduced_request_digest;
      INSERT INTO request_notes(project_id, workspace_id, action_id, digest, note)
      VALUES ('asked', 'ws', 'edit', 'sha256:first', 'first');
      UPDATE _schema_version SET version = 121;
    `);
    const config = { connectionString: setup.connectionString };
    await migratePostgresStorage(config);
    const key = { projectId: 'asked', workspaceId: 'ws', actionId: 'edit' };
    await expect(setup.sql`UPDATE request_notes SET note = NULL`).rejects.toThrow(
      'request_notes_removal'
    );
    await removeRequestNote(setup.db, key, 'user:ann');
    await migratePostgresStorage(config);
    expect(await findRequestNotes(setup.db, 'asked', ['sha256:first'])).toEqual([
      {
        actionId: 'edit',
        digest: 'sha256:first',
        note: null,
        removal: { actorId: 'user:ann', removedAt: expect.any(String) },
      },
    ]);
  });

  it('gives older conversations an owner only where one person is possible', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(`
      INSERT INTO users(id, email, name) VALUES
        ('ann', 'ann@example.test', 'Ann'), ('bo', 'bo@example.test', 'Bo');
      INSERT INTO namespaces(namespace_id, kind, slug, display_name, owner_user_id) VALUES
        ('ns_team', 'personal', 'ann-team', 'Ann', 'ann'),
        ('ns_solo', 'personal', 'bo-solo', 'Bo', 'bo');
      INSERT INTO namespace_memberships(membership_id, namespace_id, principal_kind, principal_id, role)
      VALUES ('m1', 'ns_team', 'human', 'ann', 'owner'), ('m2', 'ns_team', 'human', 'bo', 'viewer'),
        ('m3', 'ns_solo', 'human', 'bo', 'owner');
      INSERT INTO projects(project_id, name, namespace_id, created_at)
      VALUES ('team', 'Team', 'ns_team', NOW()), ('solo', 'Solo', 'ns_solo', NOW());
      INSERT INTO drafts(id, project_id, title, workspace_id, owner_principal_kind, owner_principal_id,
        created_at, updated_at)
      VALUES ('d_ann', 'team', 'Ann', 'w_ann', 'human', 'ann', NOW(), NOW()),
        ('d_bo', 'team', 'Bo', 'w_bo', 'human', 'bo', NOW(), NOW());
      INSERT INTO conversations(conversation_id, project_id, metadata_json, created_at) VALUES
        ('started_by_ann', 'team', '{"workspace_id":"w_ann"}', NOW()),
        ('used_by_bo', 'team', NULL, NOW()),
        ('used_by_both', 'team', 'not json', NOW()),
        ('unknown', 'team', NULL, NOW()),
        ('gone_draft', 'team', '{"workspace_id":"w_gone"}', NOW()),
        ('only_bo', 'solo', NULL, NOW());
      INSERT INTO workspace_chat_threads(draft_id, conversation_id) VALUES
        ('d_ann', 'started_by_ann'), ('d_bo', 'started_by_ann'), ('d_bo', 'used_by_bo'),
        ('d_ann', 'used_by_both'), ('d_bo', 'used_by_both'), ('d_bo', 'gone_draft');
      ALTER TABLE conversations DROP COLUMN owner_principal_kind, DROP COLUMN owner_principal_id,
        DROP COLUMN visibility;
      UPDATE _schema_version SET version = 104;
    `);
    const owners = async () =>
      Object.fromEntries(
        (await setup.sql`SELECT conversation_id, owner_principal_id FROM conversations`).map(
          (row) => [row.conversation_id, row.owner_principal_id]
        )
      );
    await migratePostgresStorage({ connectionString: setup.connectionString });
    const expected = {
      started_by_ann: 'ann',
      used_by_bo: 'bo',
      used_by_both: null,
      unknown: null,
      gone_draft: null,
      only_bo: 'bo',
    };
    expect(await owners()).toEqual(expected);
    // Nobody is shown a conversation its owner never shared.
    expect(await setup.sql`SELECT DISTINCT visibility FROM conversations`).toMatchObject([
      { visibility: 'private' },
    ]);
    // Bo leaves. A later start must not hand the rest to Ann.
    await setup.sql.unsafe(`
      DELETE FROM namespace_memberships WHERE membership_id = 'm2';
      UPDATE _schema_version SET version = 105;
    `);
    await migratePostgresStorage({ connectionString: setup.connectionString });
    expect(await owners()).toEqual(expected);
  });

  it('adds page designs to a v103 database, one in use and one waiting', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(`
      INSERT INTO projects(project_id, name, namespace_id, created_at)
      VALUES ('drawn', 'Drawn', 'ns_t3x_dev', NOW());
      DROP TABLE page_designs;
      UPDATE _schema_version SET version = 103;
    `);
    await migratePostgresStorage({ connectionString: setup.connectionString });
    const add = (status: string, by: string | null) => setup.sql`INSERT INTO page_designs
      (project_id, status, digest, source, created_by, approved_by, approved_at)
      VALUES ('drawn', ${status}, 'd', 's', 'a', ${by}, ${by && new Date()})`;
    await add('proposed', null);
    await expect(add('approved', null)).rejects.toThrow('page_designs');
    await add('approved', 'human:a');
    await expect(add('proposed', null)).rejects.toThrow('page_designs_pkey');
  });

  it('adds issues to a v110 database and removes them with their project', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(`
      INSERT INTO projects(project_id, name, namespace_id, created_at)
      VALUES ('asked', 'Asked', 'ns_t3x_dev', NOW());
      DROP TABLE project_issue_events, project_issues;
      UPDATE _schema_version SET version = 110;
    `);
    await migratePostgresStorage({ connectionString: setup.connectionString });
    await setup.sql.unsafe(`
      INSERT INTO project_issues(project_id, number, title, author_id, created_at, updated_at)
      VALUES ('asked', 1, 'Why?', 'human:a', NOW(), NOW());
      INSERT INTO project_issue_events(event_id, project_id, number, kind, actor_id, created_at)
      VALUES ('e', 'asked', 1, 'answer', 'human:a', NOW());
      DELETE FROM projects WHERE project_id = 'asked';
    `);
    expect(await setup.sql`SELECT * FROM project_issue_events`).toHaveLength(0);
  });

  it('adds likes to a v104 database, one per person for each project or template', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(`
      INSERT INTO projects(project_id, name, namespace_id, created_at)
      VALUES ('liked', 'Liked', 'ns_t3x_dev', NOW());
      DROP TABLE explore_likes;
      UPDATE _schema_version SET version = 104;
    `);
    const config = { connectionString: setup.connectionString };
    await migratePostgresStorage(config);
    const add = (project: string | null, template: string | null) =>
      setup.sql`INSERT INTO explore_likes (person_id, project_id, template_name)
        VALUES ('human:a', ${project}, ${template})`;
    await add('liked', null);
    await add(null, 't3x/trip-plan');
    await migratePostgresStorage(config);
    await expect(add('liked', null)).rejects.toThrow('explore_likes_project_once');
    await expect(add(null, 't3x/trip-plan')).rejects.toThrow('explore_likes_template_once');
    await expect(add('liked', 't3x/trip-plan')).rejects.toThrow('explore_likes_one_target');
    await setup.sql`DELETE FROM projects WHERE project_id = 'liked'`;
    expect(await setup.sql`SELECT template_name FROM explore_likes`).toHaveLength(1);
  });

  it('adds last seen versions to a v100 database, one per person and branch', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(`
      INSERT INTO projects(project_id, name, namespace_id, created_at)
      VALUES ('seen', 'Seen', 'ns_t3x_dev', NOW());
      DROP TABLE last_seen_versions;
      UPDATE _schema_version SET version = 100;
    `);
    const config = { connectionString: setup.connectionString };
    await migratePostgresStorage(config);
    const add = () => setup.sql`INSERT INTO last_seen_versions
      (project_id, person_id, ref_name, commit_digest) VALUES ('seen', 'human:a', 'main', 'd')`;
    await add();
    await migratePostgresStorage(config);
    await expect(add()).rejects.toThrow('last_seen_versions_pkey');
  });

  it('adds the written order of names to a v109 database, removed with its project', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(`
      INSERT INTO projects(project_id, name, namespace_id, created_at)
      VALUES ('ordered', 'Ordered', 'ns_t3x_dev', NOW());
      DROP TABLE project_field_orders;
      UPDATE _schema_version SET version = 109;
    `);
    const config = { connectionString: setup.connectionString };
    await migratePostgresStorage(config);
    await setup.sql`INSERT INTO project_field_orders (project_id, field_order)
      VALUES ('ordered', '[["when"],["attendees"]]')`;
    await migratePostgresStorage(config);
    expect(await setup.sql`SELECT field_order FROM project_field_orders`).toEqual([
      { field_order: [['when'], ['attendees']] },
    ]);
    await setup.sql`DELETE FROM projects WHERE project_id = 'ordered'`;
    expect(await setup.sql`SELECT * FROM project_field_orders`).toEqual([]);
  });

  it('adds connected app counts to a v95 database and keeps recorded AI calls', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(`
      INSERT INTO projects(project_id, name, namespace_id, created_at)
      VALUES ('counted', 'Counted', 'ns_t3x_dev', NOW());
      DROP TABLE connected_app_requests;
      ALTER TABLE token_usage ALTER COLUMN project_id SET NOT NULL;
      INSERT INTO token_usage(id, project_id, endpoint, model, input_tokens, output_tokens)
      VALUES ('tu_before', 'counted', 'chat', 'm', 1, 1);
      UPDATE _schema_version SET version = 95;
    `);
    const config = { connectionString: setup.connectionString };
    await migratePostgresStorage(config);
    await setup.sql`INSERT INTO token_usage(id, endpoint, model, input_tokens, output_tokens)
      VALUES ('tu_no_project', 'chat', 'm', 1, 1)`;
    await setup.sql`INSERT INTO connected_app_requests(key_id, day, project_id, requests)
      VALUES ('ak', '2026-12-28', 'counted', 3)`;
    await migratePostgresStorage(config);
    expect(await setup.sql`SELECT id, project_id FROM token_usage ORDER BY id`).toEqual([
      { id: 'tu_before', project_id: 'counted' },
      { id: 'tu_no_project', project_id: null },
    ]);
    expect(await setup.sql`SELECT requests FROM connected_app_requests`).toEqual([{ requests: 3 }]);
  });

  it('adds app connections to a v96 database and still refuses other unbound agent keys', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(`
      INSERT INTO projects(project_id, name, namespace_id, created_at)
      VALUES ('granted', 'Granted', 'ns_t3x_dev', NOW());
      ALTER TABLE repository_agent_delegations DROP COLUMN connection_id, DROP COLUMN all_projects;
      ALTER TABLE api_keys DROP CONSTRAINT api_keys_machine_project_scope_check;
      ALTER TABLE api_keys ADD CONSTRAINT api_keys_machine_project_scope_check
        CHECK (principal_kind = 'human' OR project_id IS NOT NULL OR revoked_at IS NOT NULL);
      INSERT INTO api_keys(id, key_prefix, key_hash, name, project_id, principal_kind, credential_kind)
      VALUES ('ak_dlg_before', 't3xk_', 'before', 'Before', 'granted', 'agent', 'mcp');
      INSERT INTO repository_agent_delegations(key_id, client_id, branch, branch_only, mode)
      VALUES ('ak_dlg_before', 'claude', 'main', FALSE, 'read');
      UPDATE _schema_version SET version = 96;
    `);
    const config = { connectionString: setup.connectionString };
    await migratePostgresStorage(config);
    await setup.sql`INSERT INTO api_keys(id, key_prefix, key_hash, name, principal_kind, credential_kind)
      VALUES ('ak_con_new', 't3xk_', 'new', 'New', 'agent', 'mcp')`;
    await migratePostgresStorage(config);
    expect(
      await setup.sql`SELECT key_id, connection_id, all_projects FROM repository_agent_delegations`
    ).toEqual([{ key_id: 'ak_dlg_before', connection_id: null, all_projects: false }]);
    for (const [id, kind] of [
      ['ak_plain', 'agent'],
      ['ak_con_service', 'service'],
    ])
      await expect(
        setup.sql`INSERT INTO api_keys(id, key_prefix, key_hash, name, principal_kind, credential_kind)
          VALUES (${id}, 't3xk_', ${id}, 'Unbound', ${kind}, ${kind})`
      ).rejects.toThrow('api_keys_machine_project_scope_check');
  });

  it('keeps a project that was already public on its introduction when values can be shared', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(`
      ALTER TABLE projects DROP CONSTRAINT projects_public_reading_check, DROP COLUMN public_reading;
      ALTER TABLE project_visibility_events
        DROP CONSTRAINT project_visibility_events_transition_check, DROP COLUMN public_reading;
      INSERT INTO projects(project_id, name, namespace_id, visibility, created_at)
      VALUES ('open', 'Open', 'ns_t3x_dev', 'public', NOW());
      UPDATE _schema_version SET version = 97;
    `);
    const config = { connectionString: setup.connectionString };
    await migratePostgresStorage(config);
    await migratePostgresStorage(config);
    expect(await setup.sql`SELECT public_reading FROM projects WHERE project_id = 'open'`).toEqual([
      { public_reading: 'introduction' },
    ]);
    await setup.sql`UPDATE projects SET public_reading = 'values' WHERE project_id = 'open'`;
    await setup.sql`UPDATE projects SET public_reading = 'all' WHERE project_id = 'open'`;
    await setup.sql`UPDATE projects SET public_issues = 'everyone' WHERE project_id = 'open'`;
    await expect(
      setup.sql`UPDATE projects SET visibility = 'private' WHERE project_id = 'open'`
    ).rejects.toThrow('projects_public_reading_check');
  });

  it('adds project origins to a v98 database and keeps them on repeat migration', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(`
      INSERT INTO projects(project_id, name, namespace_id, created_at)
      VALUES ('copied', 'Copied', 'ns_t3x_dev', NOW());
      DROP TABLE project_origins;
      UPDATE _schema_version SET version = 98;
    `);
    const config = { connectionString: setup.connectionString };
    await migratePostgresStorage(config);
    await setup.sql`INSERT INTO project_origins(project_id, source_kind, source_name, source_version,
      source_title, source_hash, with_content, checkpoint_commit)
      VALUES ('copied', 'template', 't3x/trip', '1.0.0', 'Trip', 'sha256:a', TRUE, 'sha256:b')`;
    await migratePostgresStorage(config);
    expect(await setup.sql`SELECT checkpoint_commit FROM project_origins`).toEqual([
      { checkpoint_commit: 'sha256:b' },
    ]);
    await setup.sql`DELETE FROM projects WHERE project_id = 'copied'`;
    expect(await setup.sql`SELECT 1 FROM project_origins`).toEqual([]);
  });

  it('keeps password sessions and accepts every other way to sign in after v98', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(`
      ALTER TABLE sessions DROP CONSTRAINT sessions_auth_method_check;
      ALTER TABLE sessions ADD CONSTRAINT sessions_auth_method_check
        CHECK (auth_method IN ('local_password'));
      INSERT INTO users(id, name) VALUES ('user_before', 'Before');
      INSERT INTO sessions(id, token_hash, user_id, auth_method, expires_at)
      VALUES ('sess_before', 'before', 'user_before', 'local_password', NOW() + INTERVAL '1 day');
      UPDATE _schema_version SET version = 98;
    `);
    const config = { connectionString: setup.connectionString };
    await migratePostgresStorage(config);
    await migratePostgresStorage(config);
    const start = (method: string) =>
      setup.sql`INSERT INTO sessions(id, token_hash, user_id, auth_method, expires_at)
        VALUES (${method}, ${method}, 'user_before', ${method}, NOW() + INTERVAL '1 day')`;
    for (const method of ['email', 'google', 'github']) await start(method);
    await expect(start('unknown')).rejects.toThrow('sessions_auth_method_check');
    expect(await setup.sql`SELECT id FROM sessions ORDER BY id`).toEqual(
      ['email', 'github', 'google', 'sess_before'].map((id) => ({ id }))
    );
  });

  it('adds Source ingestion receipts to a v86 database and preserves them on repeat migration', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(`
      INSERT INTO projects(project_id, name, namespace_id, created_at)
      VALUES ('source-existing', 'Existing-Source-Project', 'ns_t3x_dev', NOW());
      DROP TABLE source_ingestion_receipts;
      UPDATE _schema_version SET version = 86;
    `);
    const config = { connectionString: setup.connectionString };
    await migratePostgresStorage(config);
    await setup.sql`
      INSERT INTO source_ingestion_receipts
      (project_id, actor_id, request_id, request_digest, result)
      VALUES ('source-existing', 'agent:api-key:test', 'request-1', 'digest', '{"action":"create_thread"}')
    `;
    await migratePostgresStorage(config);
    expect(await setup.sql`SELECT version FROM _schema_version`).toEqual([
      { version: POSTGRES_SCHEMA_VERSION },
    ]);
    expect(await setup.sql`SELECT request_id FROM source_ingestion_receipts`).toEqual([
      { request_id: 'request-1' },
    ]);
  });

  it.each([
    { version: 83, mode: 'standalone' },
    { version: 84, mode: 'bootstrap' },
    { version: 85, mode: 'bootstrap' },
  ])('upgrades v$version via $mode while preserving private drafts and builtin templates', async ({
    version,
    mode,
  }) => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(`
      INSERT INTO projects(project_id, name, namespace_id, created_at)
      VALUES ('numbered', 'Numbered', 'ns_t3x_dev', NOW());
      DROP TRIGGER assign_commit_address ON transition_commits;
      DROP TRIGGER assign_review_address ON transition_review_snapshots;
      DROP TRIGGER assign_validation_address ON validation_runs;
      DROP TRIGGER assign_schema_validation_address ON yschema_validation_runs;
      DROP FUNCTION assign_repository_object_address();
      DROP TABLE repository_object_addresses, repository_object_address_counters;
      UPDATE _schema_version SET version = ${version};
      INSERT INTO drafts (
        id, project_id, title, target_branch, workspace_id, workspace_state_json,
        status, owner_principal_kind, owner_principal_id, created_at, updated_at
      ) VALUES
        ('draft_a', 'numbered', 'A', 'main', 'workspace_a', '{"status":"draft"}',
          'editing', 'human', 'owner_a', '2026-11-01 01:00:00+00', '2026-11-01 01:00:00+00'),
        ('draft_b', 'numbered', 'B', 'main', 'workspace_b', '{"status":"draft"}',
          'editing', 'human', 'owner_b', '2026-11-01 02:00:00+00', '2026-11-01 02:00:00+00');
    `);
    const drafts = () => setup.sql`
      SELECT workspace_id, owner_principal_id, status, revision, updated_at
      FROM drafts WHERE project_id = 'numbered' ORDER BY workspace_id
    `;
    const builtinTemplates = () => setup.sql`
      SELECT template_id, updated_at FROM templates WHERE is_builtin ORDER BY template_id
    `;
    const beforeDrafts = await drafts();
    const beforeTemplates = await builtinTemplates();
    expect(beforeDrafts.map(({ status }) => status)).toEqual(['editing', 'editing']);
    expect(beforeTemplates.length).toBeGreaterThan(0);

    const config = { connectionString: setup.connectionString };
    const input = validationRunInput('numbered');
    const original = await createValidationRun(setup.db, input);
    let db = setup.db;
    if (mode === 'bootstrap') {
      await closePostgresStorage();
      db = await createPostgresBootstrapStorage(config);
    } else {
      await migratePostgresStorage(config);
    }
    expect(await setup.sql`SELECT version FROM _schema_version`).toEqual([
      { version: POSTGRES_SCHEMA_VERSION },
    ]);
    expect(await drafts()).toEqual(beforeDrafts);
    expect(await builtinTemplates()).toEqual(beforeTemplates);
    const create = () => createValidationRun(db, input);
    const address = (number: string) =>
      findRepositoryObjectAddress(db, 'numbered', 'validation', { number });
    expect(await address('1')).toEqual({ id: original.id, number: '1' });

    const later = await Promise.all([create(), create()]);
    expect([await address('2'), await address('3')].map((entry) => entry?.id).sort()).toEqual(
      later.map(({ id }) => id).sort()
    );
    await setup.sql`DELETE FROM validation_runs WHERE id = ${original.id}`;
    const next = await create();
    expect(await address('4')).toEqual({ id: next.id, number: '4' });
    expect(await address('1')).toEqual({ id: original.id, number: '1' });
  });
  it('upgrades v82 identities to canonical values with account ownership enforced', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(`
      ALTER TABLE users DROP CONSTRAINT users_email_canonical_check;
      ALTER TABLE users DROP CONSTRAINT users_username_canonical_check;
      ALTER TABLE accounts DROP CONSTRAINT accounts_user_id_fkey;
      INSERT INTO users(id, email, email_verified, username, password_hash, created_at)
      VALUES ('legacy-identity', ' Legacy@Example.COM ', TRUE, ' Legacy-A21 ', 'hash', NOW());
      UPDATE _schema_version SET version = 82;
    `);
    await closePostgresStorage();
    await createPostgresBootstrapStorage({ connectionString: setup.connectionString });

    expect(
      await setup.sql.unsafe("SELECT email, username FROM users WHERE id = 'legacy-identity'")
    ).toEqual([{ email: 'legacy@example.com', username: 'legacy-a21' }]);
    await expect(
      setup.sql.unsafe(`
        INSERT INTO accounts(id, user_id, provider, provider_account_id)
        VALUES ('orphan-account', 'missing-user', 'github', 'missing')
      `)
    ).rejects.toThrow();
    await expect(
      setup.sql.unsafe(`
        INSERT INTO users(id, email, email_verified, created_at)
        VALUES ('non-canonical', 'Mixed@Example.com', TRUE, NOW())
      `)
    ).rejects.toThrow();
  });

  it('rolls back the v82 identity migration when canonical values collide', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(`
      ALTER TABLE users DROP CONSTRAINT users_email_canonical_check;
      ALTER TABLE users DROP CONSTRAINT users_username_canonical_check;
      DROP INDEX idx_users_email;
      CREATE UNIQUE INDEX idx_users_email ON users(email) WHERE email IS NOT NULL;
      INSERT INTO users(id, email, email_verified, created_at) VALUES
        ('collision-a', 'Collision@Example.com', TRUE, NOW()),
        ('collision-b', 'collision@example.COM', TRUE, NOW());
      UPDATE _schema_version SET version = 82;
    `);
    await closePostgresStorage();

    await expect(
      createPostgresBootstrapStorage({ connectionString: setup.connectionString })
    ).rejects.toThrow(/canonical email collision/i);
    expect(await setup.sql.unsafe('SELECT version FROM _schema_version')).toEqual([
      { version: 82 },
    ]);
    expect(
      await setup.sql.unsafe(
        "SELECT email FROM users WHERE id IN ('collision-a', 'collision-b') ORDER BY id"
      )
    ).toEqual([{ email: 'Collision@Example.com' }, { email: 'collision@example.COM' }]);
  });
  it.each([
    76, 77,
  ])('upgrades v%s with independent public publisher ownership without publishing historical private data', async (version) => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(`
      ALTER TABLE yschema_artifacts DROP COLUMN publisher_namespace_id;
      INSERT INTO projects(project_id, name, namespace_id, created_at)
        VALUES ('legacy-schema-owner', 'Legacy-schema-owner', 'ns_t3x_dev', NOW());
      INSERT INTO yschema_artifacts(artifact_id, canonical_name, family, kind, owner_project_id, visibility)
        VALUES ('legacy-private', 'legacy/private', 'open', 'schema', 'legacy-schema-owner', 'private');
      UPDATE _schema_version SET version = ${version};
    `);
    await closePostgresStorage();
    await createPostgresBootstrapStorage({ connectionString: setup.connectionString });
    expect(
      await setup.sql.unsafe(
        "SELECT owner_project_id, publisher_namespace_id, visibility FROM yschema_artifacts WHERE artifact_id = 'legacy-private'"
      )
    ).toMatchObject([
      {
        owner_project_id: 'legacy-schema-owner',
        publisher_namespace_id: null,
        visibility: 'private',
      },
    ]);
    expect(
      await setup.sql.unsafe('SELECT version FROM _schema_version WHERE singleton = TRUE')
    ).toMatchObject([{ version: POSTGRES_SCHEMA_VERSION }]);
  });
  it('repairs an early v76 path table without changing names or releasing blocked claims', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(`
      INSERT INTO projects(project_id, name, namespace_id, created_at) VALUES
        ('v76-clean', 'Confirmed-Name', 'ns_t3x_dev', NOW());
      DROP TRIGGER projects_repository_path ON projects;
      ALTER TABLE repository_paths DROP COLUMN resolvable;
      INSERT INTO projects(project_id, name, namespace_id, created_at) VALUES
        ('v76-abnormal', 'Needs Confirmation', 'ns_t3x_dev', NOW());
      INSERT INTO repository_paths(namespace_id, name_key, project_id) VALUES
        ('ns_t3x_dev', 'needs-confirmation', 'v76-abnormal'),
        ('ns_t3x_dev', 'uncertain-history', 'v76-clean'),
        ('ns_t3x_dev', 'blocked-name', NULL);
      UPDATE _schema_version SET version = 76;
    `);
    await closePostgresStorage();
    await createPostgresBootstrapStorage({ connectionString: setup.connectionString });
    expect(
      await setup.sql.unsafe(
        'SELECT name_key, project_id, resolvable FROM repository_paths ORDER BY name_key'
      )
    ).toMatchObject([
      { name_key: 'blocked-name', project_id: null, resolvable: false },
      { name_key: 'confirmed-name', project_id: 'v76-clean', resolvable: true },
      { name_key: 'needs-confirmation', project_id: 'v76-abnormal', resolvable: false },
      { name_key: 'uncertain-history', project_id: 'v76-clean', resolvable: false },
    ]);
    expect(
      await setup.sql.unsafe("SELECT name FROM projects WHERE project_id = 'v76-abnormal'")
    ).toMatchObject([{ name: 'Needs Confirmation' }]);
    await setup.sql.unsafe("UPDATE projects SET name = 'Renamed' WHERE project_id = 'v76-clean'");
    await closePostgresStorage();
    await createPostgresBootstrapStorage({ connectionString: setup.connectionString });
    expect(
      await setup.sql.unsafe(
        "SELECT resolvable FROM repository_paths WHERE name_key = 'confirmed-name'"
      )
    ).toMatchObject([{ resolvable: true }]);
    await expect(
      setup.sql.unsafe("UPDATE projects SET name = 'Blocked-Name' WHERE project_id = 'v76-clean'")
    ).rejects.toThrow();
  });

  it.each([
    76, 77,
  ])('upgrades v%s deletion policy without releasing unattributed legacy records', async (version) => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(`
      ALTER TABLE repository_paths DROP CONSTRAINT repository_paths_project_id_fkey;
      ALTER TABLE repository_paths ADD CONSTRAINT legacy_path_owner_fk
        FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE SET NULL;
      INSERT INTO projects(project_id, name, namespace_id, created_at) VALUES
        ('v76-deleted', 'Before-Rename', 'ns_t3x_dev', NOW()),
        ('v76-purged', 'Legacy-Tombstone', 'ns_t3x_dev', NOW());
      UPDATE projects SET name = 'After-Rename', deleted_at = NOW() WHERE project_id = 'v76-deleted';
      DELETE FROM projects WHERE project_id = 'v76-purged';
      INSERT INTO repository_paths(namespace_id, name_key, project_id, resolvable)
        VALUES ('ns_t3x_dev', 'legacy-collision', NULL, FALSE);
      UPDATE _schema_version SET version = ${version};
    `);
    await closePostgresStorage();
    await createPostgresBootstrapStorage({ connectionString: setup.connectionString });
    expect(await setup.sql.unsafe('SELECT version FROM _schema_version')).toMatchObject([
      { version: POSTGRES_SCHEMA_VERSION },
    ]);
    expect(
      await setup.sql.unsafe(
        'SELECT name_key FROM repository_paths WHERE project_id IS NULL ORDER BY name_key'
      )
    ).toEqual([{ name_key: 'legacy-collision' }, { name_key: 'legacy-tombstone' }]);
    expect(
      await setup.sql.unsafe(
        "SELECT name_key FROM repository_paths WHERE project_id = 'v76-deleted' ORDER BY name_key"
      )
    ).toEqual([{ name_key: 'after-rename' }, { name_key: 'before-rename' }]);
    await setup.sql.unsafe(
      "UPDATE projects SET deleted_at = NULL WHERE project_id = 'v76-deleted'"
    );
    await setup.sql.unsafe("DELETE FROM projects WHERE project_id = 'v76-deleted'");
    expect(
      await setup.sql.unsafe(
        "SELECT name_key FROM repository_paths WHERE name_key IN ('before-rename', 'after-rename')"
      )
    ).toEqual([]);
    await closePostgresStorage();
    await createPostgresBootstrapStorage({ connectionString: setup.connectionString });
    expect(
      await setup.sql.unsafe(
        'SELECT name_key FROM repository_paths WHERE project_id IS NULL ORDER BY name_key'
      )
    ).toEqual([{ name_key: 'legacy-collision' }, { name_key: 'legacy-tombstone' }]);
    await expect(
      setup.sql.unsafe(
        "INSERT INTO projects(project_id, name, namespace_id, created_at) VALUES ('blocked-reuse', 'Legacy-Tombstone', 'ns_t3x_dev', NOW())"
      )
    ).rejects.toThrow();
  });

  it('upgrades v75 without changing abnormal names or assigning missing namespaces', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(`
      DROP TRIGGER projects_repository_path ON projects;
      DROP FUNCTION enforce_repository_path();
      DROP TABLE repository_paths;
      INSERT INTO projects(project_id, name, namespace_id, created_at) VALUES
        ('v75-anomaly', 'Project Name', 'ns_t3x_dev', NOW()),
        ('v75-ownerless', 'Ownerless', NULL, NOW()),
        ('v75-clean', 'HoloCure_fishing_auto', 'ns_t3x_dev', NOW());
      UPDATE _schema_version SET version = 75;
    `);
    await closePostgresStorage();
    await createPostgresBootstrapStorage({ connectionString: setup.connectionString });
    expect(
      await setup.sql.unsafe(
        "SELECT name, namespace_id FROM projects WHERE project_id = 'v75-ownerless'"
      )
    ).toMatchObject([{ name: 'Ownerless', namespace_id: null }]);
    expect(
      await setup.sql.unsafe("SELECT name FROM projects WHERE project_id = 'v75-anomaly'")
    ).toMatchObject([{ name: 'Project Name' }]);
    expect(
      await setup.sql.unsafe(
        "SELECT name_key, resolvable FROM repository_paths WHERE project_id = 'v75-anomaly'"
      )
    ).toMatchObject([{ name_key: 'project-name', resolvable: false }]);
    expect(
      await setup.sql.unsafe(
        "SELECT name_key, resolvable FROM repository_paths WHERE project_id = 'v75-clean'"
      )
    ).toMatchObject([{ name_key: 'holocure_fishing_auto', resolvable: true }]);
  });

  it('upgrades v74 with reference-only Studio candidates', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(
      'DROP TRIGGER projects_repository_path ON projects; DROP FUNCTION enforce_repository_path(); DROP TABLE repository_paths;'
    );
    await setup.sql.unsafe(
      "INSERT INTO projects (project_id, name, created_at) VALUES ('studio-target', 'Keep me', NOW())"
    );
    await setup.sql.unsafe(
      'DROP TABLE schema_studio_candidates; UPDATE _schema_version SET version = 74'
    );
    await closePostgresStorage();
    await createPostgresBootstrapStorage({ connectionString: setup.connectionString });
    await setup.sql.unsafe(
      "INSERT INTO schema_studio_candidates (id, project_id, canonical_name, version, artifact_version_id, artifact_hash) VALUES ('candidate', 'studio-target', 't3x/core', '1', 'v1', 'hash')"
    );
    expect(
      await setup.sql.unsafe(
        "SELECT id FROM schema_studio_candidates WHERE project_id = 'studio-target'"
      )
    ).toHaveLength(1);
    await expect(
      setup.sql.unsafe(
        "INSERT INTO schema_studio_candidates (id, project_id, canonical_name, version, artifact_version_id, artifact_hash) VALUES ('duplicate', 'studio-target', 't3x/core', '1', 'v1', 'hash')"
      )
    ).rejects.toThrow();
  });

  it('upgrades v73 for immutable presentation retention without changing projects', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(
      'DROP TRIGGER projects_repository_path ON projects; DROP FUNCTION enforce_repository_path(); DROP TABLE repository_paths;'
    );
    await setup.sql.unsafe(
      "INSERT INTO projects (project_id, name, created_at) VALUES ('presentation-project', 'Keep me', NOW())"
    );
    await setup.sql.unsafe(
      'DROP TABLE state_presentations; UPDATE _schema_version SET version = 73'
    );
    await closePostgresStorage();
    await createPostgresBootstrapStorage({ connectionString: setup.connectionString });
    const [version] = await setup.sql.unsafe<{ version: number }[]>(
      'SELECT version FROM _schema_version'
    );
    expect(version.version).toBe(POSTGRES_SCHEMA_VERSION);
    await setup.sql.unsafe(`INSERT INTO state_presentations (project_id, commit_digest, presentation_digest, document, created_by)
      VALUES ('presentation-project', 'commit', 'digest', '{"description":"Retained"}', 'local')`);
    await expect(
      setup.sql.unsafe("DELETE FROM projects WHERE project_id = 'presentation-project'")
    ).rejects.toThrow();
    const [saved] = await setup.sql.unsafe<{ document: { description: string } }[]>(
      "SELECT document FROM state_presentations WHERE project_id = 'presentation-project'"
    );
    expect(saved.document.description).toBe('Retained');
  });

  it('upgrades v72 and preserves existing projects', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(
      'DROP TRIGGER projects_repository_path ON projects; DROP FUNCTION enforce_repository_path(); DROP TABLE repository_paths;'
    );
    await setup.sql.unsafe(
      "INSERT INTO projects (project_id, name, created_at) VALUES ('migration-delivery', 'Keep me', NOW())"
    );
    await setup.sql.unsafe('UPDATE _schema_version SET version = 72');
    await closePostgresStorage();
    await createPostgresBootstrapStorage({ connectionString: setup.connectionString });
    const [version] = await setup.sql.unsafe<{ version: number }[]>(
      'SELECT version FROM _schema_version'
    );
    expect(version.version).toBe(POSTGRES_SCHEMA_VERSION);
    expect(
      await setup.sql.unsafe(
        "SELECT project_id FROM projects WHERE project_id = 'migration-delivery'"
      )
    ).toHaveLength(1);
  });

  it('serializes concurrent first-run schema initialization', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;

    await closePostgresStorage();
    await setup.sql.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public');

    const initialized = await Promise.all([
      createPostgresStorage({
        connectionString: setup.connectionString,
        maxConnections: 1,
        onnotice: () => {},
      }),
      createPostgresStorage({
        connectionString: setup.connectionString,
        maxConnections: 1,
        onnotice: () => {},
      }),
    ]);

    const activeClient = getPostgresClient();
    for (const initializedDb of initialized) {
      if (initializedDb.$client !== activeClient) {
        await initializedDb.$client.end();
      }
    }
    await closePostgresStorage();

    const [version] = await setup.sql.unsafe<{ version: number }[]>(
      'SELECT version FROM _schema_version WHERE singleton = TRUE'
    );
    expect(version?.version).toBe(POSTGRES_SCHEMA_VERSION);
  });

  it('rolls back the complete schema transaction when an upgrade step fails', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(
      'DROP TRIGGER projects_repository_path ON projects; DROP FUNCTION enforce_repository_path(); DROP TABLE repository_paths;'
    );

    await closePostgresStorage();
    await setup.sql.unsafe(`
      DROP TABLE project_visibility_events;
      DROP TABLE collaboration_invitations;
      DROP TABLE project_grants;
      DROP TABLE namespace_memberships;
      ALTER TABLE projects DROP CONSTRAINT IF EXISTS uq_projects_id_namespace;
      ALTER TABLE projects DROP CONSTRAINT IF EXISTS fk_projects_namespace;
      ALTER TABLE yschema_artifacts DROP COLUMN publisher_namespace_id;
      ALTER TABLE api_keys DROP COLUMN namespace_id;
      DROP TABLE namespaces;
      CREATE TABLE namespaces (incompatible INTEGER);
      DROP TABLE rate_limit_buckets;
      UPDATE _schema_version SET version = 67 WHERE singleton = TRUE;
    `);

    await expect(
      createPostgresBootstrapStorage({
        connectionString: setup.connectionString,
        maxConnections: 1,
        onnotice: () => {},
      })
    ).rejects.toThrow();

    const [version] = await setup.sql.unsafe<{ version: number }[]>(
      'SELECT version FROM _schema_version WHERE singleton = TRUE'
    );
    const [table] = await setup.sql.unsafe<Array<{ rateLimitBuckets: string | null }>>(
      `SELECT to_regclass('public.rate_limit_buckets')::text AS "rateLimitBuckets"`
    );
    expect(version?.version).toBe(67);
    expect(table?.rateLimitBuckets).toBeNull();
  });

  it('upgrades a v60 database with the complete v61 Transition storage', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(
      'DROP TRIGGER projects_repository_path ON projects; DROP FUNCTION enforce_repository_path(); DROP TABLE repository_paths;'
    );

    await closePostgresStorage();
    await setup.sql.unsafe('DROP TABLE transition_verification_receipts');
    await setup.sql.unsafe('DROP TABLE transition_proposal_preparations');
    await setup.sql.unsafe('UPDATE _schema_version SET version = 60 WHERE singleton = TRUE');

    await createPostgresStorage({
      connectionString: setup.connectionString,
      maxConnections: 1,
      onnotice: () => {},
    });

    const [version] = await setup.sql.unsafe<{ version: number }[]>(
      'SELECT version FROM _schema_version WHERE singleton = TRUE'
    );
    const [tables] = await setup.sql.unsafe<
      Array<{
        preparations: string | null;
        verification_receipts: string | null;
        review_snapshots: string | null;
      }>
    >(`
      SELECT
        to_regclass('public.transition_proposal_preparations')::text AS preparations,
        to_regclass('public.transition_verification_receipts')::text AS verification_receipts,
        to_regclass('public.transition_review_snapshots')::text AS review_snapshots
    `);

    expect(version?.version).toBe(POSTGRES_SCHEMA_VERSION);
    expect(tables).toEqual({
      preparations: 'transition_proposal_preparations',
      verification_receipts: 'transition_verification_receipts',
      review_snapshots: 'transition_review_snapshots',
    });
  });

  it('upgrades a v61 database with the complete v62 YSchema registry', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(
      'DROP TRIGGER projects_repository_path ON projects; DROP FUNCTION enforce_repository_path(); DROP TABLE repository_paths;'
    );

    await closePostgresStorage();
    await setup.sql.unsafe(`
      DROP TABLE yschema_composition_snapshots;
      DROP TABLE yschema_artifact_capabilities;
      DROP TABLE yschema_artifact_versions;
      DROP TABLE yschema_artifacts;
      UPDATE _schema_version SET version = 61 WHERE singleton = TRUE;
    `);

    await createPostgresStorage({
      connectionString: setup.connectionString,
      maxConnections: 1,
      onnotice: () => {},
    });

    const [version] = await setup.sql.unsafe<{ version: number }[]>(
      'SELECT version FROM _schema_version WHERE singleton = TRUE'
    );
    const [tables] = await setup.sql.unsafe<
      Array<{
        artifacts: string | null;
        artifactVersions: string | null;
        artifactCapabilities: string | null;
        compositionSnapshots: string | null;
      }>
    >(`
      SELECT
        to_regclass('public.yschema_artifacts')::text AS artifacts,
        to_regclass('public.yschema_artifact_versions')::text AS "artifactVersions",
        to_regclass('public.yschema_artifact_capabilities')::text AS "artifactCapabilities",
        to_regclass('public.yschema_composition_snapshots')::text AS "compositionSnapshots"
    `);

    expect(version?.version).toBe(POSTGRES_SCHEMA_VERSION);
    expect(tables).toEqual({
      artifacts: 'yschema_artifacts',
      artifactVersions: 'yschema_artifact_versions',
      artifactCapabilities: 'yschema_artifact_capabilities',
      compositionSnapshots: 'yschema_composition_snapshots',
    });
  });

  it('upgrades v62 templates with provenance and a retained audit ledger', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(
      'DROP TRIGGER projects_repository_path ON projects; DROP FUNCTION enforce_repository_path(); DROP TABLE repository_paths;'
    );

    await closePostgresStorage();
    await setup.sql.unsafe(`
      DROP TABLE template_audit_log;
      ALTER TABLE templates DROP COLUMN provenance;
      ALTER TABLE templates DROP COLUMN owner_id;
      INSERT INTO templates (
        template_id, title, description, category, leaf_type, system_prompt,
        user_prompt, variables, tags, is_builtin, created_at, updated_at
      ) VALUES (
        'tmpl_v62_legacy', 'Legacy', 'Legacy row', 'social', 'tweet', 'system',
        'user', '[]'::jsonb, '[]'::jsonb, FALSE, NOW(), NOW()
      );
      UPDATE _schema_version SET version = 62 WHERE singleton = TRUE;
    `);

    await createPostgresStorage({
      connectionString: setup.connectionString,
      maxConnections: 1,
      onnotice: () => {},
    });

    const [version] = await setup.sql.unsafe<{ version: number }[]>(
      'SELECT version FROM _schema_version WHERE singleton = TRUE'
    );
    const [template] = await setup.sql.unsafe<
      Array<{ owner_id: string | null; provenance: Record<string, string> }>
    >(`SELECT owner_id, provenance FROM templates WHERE template_id = 'tmpl_v62_legacy'`);
    const [audit] = await setup.sql.unsafe<Array<{ action: string; snapshotId: string }>>(`
      SELECT action, snapshot->>'template_id' AS "snapshotId"
      FROM template_audit_log
      WHERE template_id = 'tmpl_v62_legacy'
    `);

    expect(version?.version).toBe(POSTGRES_SCHEMA_VERSION);
    expect(template).toEqual({
      owner_id: null,
      provenance: {
        source: 'legacy',
        actor_kind: 'system',
        actor_id: 'schema-migration',
      },
    });
    expect(audit).toEqual({ action: 'migrate', snapshotId: 'tmpl_v62_legacy' });
  });

  it('upgrades v64 merge drafts with a separate decision revision', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(
      'DROP TRIGGER projects_repository_path ON projects; DROP FUNCTION enforce_repository_path(); DROP TABLE repository_paths;'
    );

    await closePostgresStorage();
    await setup.sql.unsafe(`
      ALTER TABLE merge_drafts DROP COLUMN decision_json;
      ALTER TABLE merge_drafts DROP COLUMN decision_revision;
      UPDATE _schema_version SET version = 64 WHERE singleton = TRUE;
    `);

    await createPostgresStorage({
      connectionString: setup.connectionString,
      maxConnections: 1,
      onnotice: () => {},
    });

    const [version] = await setup.sql.unsafe<{ version: number }[]>(
      'SELECT version FROM _schema_version WHERE singleton = TRUE'
    );
    const columns = await setup.sql.unsafe<Array<{ column_name: string }>>(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_name = 'merge_drafts'
        AND column_name IN ('decision_json', 'decision_revision')
      ORDER BY column_name
    `);

    expect(version?.version).toBe(POSTGRES_SCHEMA_VERSION);
    expect(columns.map((column) => column.column_name)).toEqual([
      'decision_json',
      'decision_revision',
    ]);
  });

  it('upgrades a v65 database with immutable Transition review snapshots', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(
      'DROP TRIGGER projects_repository_path ON projects; DROP FUNCTION enforce_repository_path(); DROP TABLE repository_paths;'
    );

    await closePostgresStorage();
    await setup.sql.unsafe(`
      DROP TABLE transition_review_snapshots;
      UPDATE _schema_version SET version = 65 WHERE singleton = TRUE;
    `);

    await createPostgresStorage({
      connectionString: setup.connectionString,
      maxConnections: 1,
      onnotice: () => {},
    });

    const [version] = await setup.sql.unsafe<{ version: number }[]>(
      'SELECT version FROM _schema_version WHERE singleton = TRUE'
    );
    const [tables] = await setup.sql.unsafe<Array<{ review_snapshots: string | null }>>(`
      SELECT to_regclass('public.transition_review_snapshots')::text AS review_snapshots
    `);

    expect(version?.version).toBe(POSTGRES_SCHEMA_VERSION);
    expect(tables).toEqual({ review_snapshots: 'transition_review_snapshots' });
  });

  it('upgrades a v66 database with persistent rate-limit buckets', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(
      'DROP TRIGGER projects_repository_path ON projects; DROP FUNCTION enforce_repository_path(); DROP TABLE repository_paths;'
    );

    await closePostgresStorage();
    await setup.sql.unsafe(`
      DROP TABLE rate_limit_buckets;
      UPDATE _schema_version SET version = 66 WHERE singleton = TRUE;
    `);

    await createPostgresStorage({
      connectionString: setup.connectionString,
      maxConnections: 1,
      onnotice: () => {},
    });

    const [version] = await setup.sql.unsafe<{ version: number }[]>(
      'SELECT version FROM _schema_version WHERE singleton = TRUE'
    );
    const [table] = await setup.sql.unsafe<Array<{ rate_limit_buckets: string | null }>>(`
      SELECT to_regclass('public.rate_limit_buckets')::text AS rate_limit_buckets
    `);

    expect(version?.version).toBe(POSTGRES_SCHEMA_VERSION);
    expect(table).toEqual({ rate_limit_buckets: 'rate_limit_buckets' });
  });

  it('upgrades a v67 database with namespaces and backfills legacy projects', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(
      'DROP TRIGGER projects_repository_path ON projects; DROP FUNCTION enforce_repository_path(); DROP TABLE repository_paths;'
    );

    await closePostgresStorage();
    await setup.sql.unsafe(`
      INSERT INTO projects (project_id, name, created_at)
      VALUES ('project_before_namespaces', 'Legacy project', NOW());
      DROP TABLE project_visibility_events;
      DROP TABLE collaboration_invitations;
      DROP TABLE project_grants;
      DROP TABLE namespace_memberships;
      ALTER TABLE projects DROP CONSTRAINT IF EXISTS uq_projects_id_namespace;
      ALTER TABLE projects DROP CONSTRAINT IF EXISTS fk_projects_namespace;
      ALTER TABLE projects DROP COLUMN namespace_id;
      ALTER TABLE yschema_artifacts DROP COLUMN publisher_namespace_id;
      ALTER TABLE api_keys DROP COLUMN namespace_id;
      DROP TABLE namespaces;
      UPDATE _schema_version SET version = 67 WHERE singleton = TRUE;
    `);

    await createPostgresStorage({
      connectionString: setup.connectionString,
      maxConnections: 1,
      onnotice: () => {},
    });

    const [version] = await setup.sql.unsafe<{ version: number }[]>(
      'SELECT version FROM _schema_version WHERE singleton = TRUE'
    );
    const [project] = await setup.sql.unsafe<Array<{ namespace_id: string | null }>>(
      "SELECT namespace_id FROM projects WHERE project_id = 'project_before_namespaces'"
    );
    const [namespace] = await setup.sql.unsafe<Array<{ slug: string; kind: string }>>(
      "SELECT slug, kind FROM namespaces WHERE namespace_id = 'ns_t3x_dev'"
    );

    expect(version?.version).toBe(POSTGRES_SCHEMA_VERSION);
    expect(project?.namespace_id).toBe('ns_t3x_dev');
    expect(namespace).toEqual({ slug: 't3x-dev', kind: 'organization' });
  });

  it('upgrades a v68 database with fail-closed memberships and tenant-bound grants', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(
      'DROP TRIGGER projects_repository_path ON projects; DROP FUNCTION enforce_repository_path(); DROP TABLE repository_paths;'
    );

    await closePostgresStorage();
    await setup.sql.unsafe(`
      INSERT INTO users (id, email_verified)
      VALUES ('user_personal_owner', TRUE);
      INSERT INTO namespaces (
        namespace_id, slug, kind, owner_user_id, display_name
      ) VALUES (
        'ns_personal_owner', 'personal-owner', 'personal',
        'user_personal_owner', 'Personal Owner'
      );
      INSERT INTO projects (project_id, name, namespace_id, created_at)
      VALUES ('project_personal', 'Personal project', 'ns_personal_owner', NOW());
      DROP TABLE project_visibility_events;
      DROP TABLE collaboration_invitations;
      DROP TABLE project_grants;
      DROP TABLE namespace_memberships;
      ALTER TABLE projects DROP CONSTRAINT IF EXISTS uq_projects_id_namespace;
      UPDATE _schema_version SET version = 68 WHERE singleton = TRUE;
    `);

    await createPostgresStorage({
      connectionString: setup.connectionString,
      maxConnections: 1,
      onnotice: () => {},
    });

    const [version] = await setup.sql.unsafe<{ version: number }[]>(
      'SELECT version FROM _schema_version WHERE singleton = TRUE'
    );
    const memberships = await setup.sql.unsafe<
      Array<{
        namespace_id: string;
        principal_kind: string;
        principal_id: string;
        role: string;
        status: string;
      }>
    >(`
      SELECT namespace_id, principal_kind, principal_id, role, status
      FROM namespace_memberships
      ORDER BY namespace_id
    `);

    expect(version?.version).toBe(POSTGRES_SCHEMA_VERSION);
    expect(memberships).toEqual([
      {
        namespace_id: 'ns_personal_owner',
        principal_kind: 'human',
        principal_id: 'user_personal_owner',
        role: 'owner',
        status: 'active',
      },
    ]);

    await expect(
      setup.sql.unsafe(`
        INSERT INTO namespace_memberships (
          membership_id, namespace_id, principal_kind, principal_id, role, status
        ) VALUES (
          'nsm_invalid_service_owner', 'ns_personal_owner', 'service',
          'service_invalid', 'owner', 'active'
        )
      `)
    ).rejects.toThrow();
    await expect(
      setup.sql.unsafe(`
        INSERT INTO project_grants (
          grant_id, project_id, namespace_id, principal_kind, principal_id, role, status
        ) VALUES (
          'pg_cross_tenant', 'project_personal', 'ns_t3x_dev',
          'human', 'user_guest', 'viewer', 'active'
        )
      `)
    ).rejects.toThrow();
    await expect(
      setup.sql.unsafe(`
        INSERT INTO project_grants (
          grant_id, project_id, namespace_id, principal_kind, principal_id, role, status
        ) VALUES (
          'pg_owner_role', 'project_personal', 'ns_personal_owner',
          'human', 'user_guest', 'owner', 'active'
        )
      `)
    ).rejects.toThrow();
  });

  it('upgrades a v69 database with expiring grants and recipient-bound invitations', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(
      'DROP TRIGGER projects_repository_path ON projects; DROP FUNCTION enforce_repository_path(); DROP TABLE repository_paths;'
    );

    await closePostgresStorage();
    await setup.sql.unsafe(`
      INSERT INTO projects (project_id, name, namespace_id, created_at)
      VALUES ('project_before_invites', 'Existing grant project', 'ns_t3x_dev', NOW());
      INSERT INTO project_grants (
        grant_id, project_id, namespace_id, principal_kind, principal_id, role, status
      ) VALUES (
        'grant_before_expiry', 'project_before_invites', 'ns_t3x_dev',
        'human', 'user_existing_guest', 'viewer', 'active'
      );
      DROP TABLE collaboration_invitations;
      ALTER TABLE project_grants DROP CONSTRAINT project_grants_expiry_check;
      ALTER TABLE project_grants DROP COLUMN expires_at;
      UPDATE _schema_version SET version = 69 WHERE singleton = TRUE;
    `);

    await createPostgresStorage({
      connectionString: setup.connectionString,
      maxConnections: 1,
      onnotice: () => {},
    });

    const [version] = await setup.sql.unsafe<{ version: number }[]>(
      'SELECT version FROM _schema_version WHERE singleton = TRUE'
    );
    const [grant] = await setup.sql.unsafe<Array<{ expires_at: Date | null }>>(`
      SELECT expires_at FROM project_grants WHERE grant_id = 'grant_before_expiry'
    `);
    const [invitationTable] = await setup.sql.unsafe<Array<{ table_name: string | null }>>(`
      SELECT to_regclass('public.collaboration_invitations')::text AS table_name
    `);

    expect(version?.version).toBe(POSTGRES_SCHEMA_VERSION);
    expect(grant?.expires_at).toBeNull();
    expect(invitationTable?.table_name).toBe('collaboration_invitations');

    await expect(
      setup.sql.unsafe(`
        INSERT INTO collaboration_invitations (
          invitation_id, namespace_id, recipient_email, role, token_hash,
          created_by_principal_kind, created_by_principal_id, expires_at
        ) VALUES (
          'invite_owner_role', 'ns_t3x_dev', 'owner@example.com', 'owner',
          'hash_owner_role', 'human', 'user_inviter', NOW() + INTERVAL '1 day'
        )
      `)
    ).rejects.toThrow();
  });

  it('upgrades a v70 database with fail-closed project visibility', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(
      'DROP TRIGGER projects_repository_path ON projects; DROP FUNCTION enforce_repository_path(); DROP TABLE repository_paths;'
    );

    await closePostgresStorage();
    await setup.sql.unsafe(`
      ALTER TABLE projects DROP CONSTRAINT projects_visibility_check;
      DROP INDEX idx_projects_visibility_created;
      ALTER TABLE projects DROP COLUMN visibility;
      INSERT INTO projects (project_id, name, owner_id, namespace_id, created_at)
      VALUES
        ('project_owned_legacy', 'Owned legacy', 'user_legacy', 'ns_t3x_dev', NOW()),
        ('project_unowned_legacy', 'Unowned legacy', NULL, 'ns_t3x_dev', NOW());
      UPDATE _schema_version SET version = 70 WHERE singleton = TRUE;
    `);

    await createPostgresStorage({
      connectionString: setup.connectionString,
      maxConnections: 1,
      onnotice: () => {},
    });

    const rows = await setup.sql.unsafe<Array<{ project_id: string; visibility: string }>>(`
      SELECT project_id, visibility
      FROM projects
      WHERE project_id IN ('project_owned_legacy', 'project_unowned_legacy')
      ORDER BY project_id
    `);
    const [version] = await setup.sql.unsafe<{ version: number }[]>(
      'SELECT version FROM _schema_version WHERE singleton = TRUE'
    );

    expect(version?.version).toBe(POSTGRES_SCHEMA_VERSION);
    expect(rows).toEqual([
      { project_id: 'project_owned_legacy', visibility: 'private' },
      { project_id: 'project_unowned_legacy', visibility: 'private' },
    ]);

    await expect(
      setup.sql.unsafe(
        "UPDATE projects SET visibility = 'discoverable' WHERE project_id = 'project_owned_legacy'"
      )
    ).rejects.toThrow();
  });

  it('upgrades a v71 database with constrained visibility audit evidence', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await setup.sql.unsafe(
      'DROP TRIGGER projects_repository_path ON projects; DROP FUNCTION enforce_repository_path(); DROP TABLE repository_paths;'
    );

    await closePostgresStorage();
    await setup.sql.unsafe(`
      DROP TABLE project_visibility_events;
      UPDATE _schema_version SET version = 71 WHERE singleton = TRUE;
    `);

    await createPostgresStorage({
      connectionString: setup.connectionString,
      maxConnections: 1,
      onnotice: () => {},
    });

    const [version] = await setup.sql.unsafe<{ version: number }[]>(
      'SELECT version FROM _schema_version WHERE singleton = TRUE'
    );
    const [table] = await setup.sql.unsafe<Array<{ table_name: string | null }>>(
      "SELECT to_regclass('public.project_visibility_events')::text AS table_name"
    );
    expect(version?.version).toBe(POSTGRES_SCHEMA_VERSION);
    expect(table?.table_name).toBe('project_visibility_events');

    await setup.sql.unsafe(`
      INSERT INTO projects (project_id, name, namespace_id, visibility, created_at)
      VALUES ('project_visibility_audit', 'Audit-project', 'ns_t3x_dev', 'private', NOW())
    `);
    await expect(
      setup.sql.unsafe(`
        INSERT INTO project_visibility_events (
          event_id, project_id, namespace_id, from_visibility, to_visibility,
          actor_kind, actor_id, publication_confirmed
        ) VALUES (
          'pve_unconfirmed', 'project_visibility_audit', 'ns_t3x_dev',
          'private', 'public', 'human', 'user_admin', FALSE
        )
      `)
    ).rejects.toThrow();
  });

  it('upgrades v80 browser credentials to the sessions table', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;

    await closePostgresStorage();
    await setup.sql.unsafe(`
      DROP TABLE sessions;
      INSERT INTO api_keys (id, key_prefix, key_hash, name)
      VALUES
        ('legacy_browser_session', 't3x_old', 'legacy_browser_hash', 'session:user_legacy'),
        ('ordinary_api_key', 't3x_api', 'ordinary_api_hash', 'automation');
      UPDATE _schema_version SET version = 80 WHERE singleton = TRUE;
    `);

    await createPostgresBootstrapStorage({ connectionString: setup.connectionString });

    const [version] = await setup.sql.unsafe<{ version: number }[]>(
      'SELECT version FROM _schema_version WHERE singleton = TRUE'
    );
    const [sessionTable] = await setup.sql.unsafe<Array<{ table_name: string | null }>>(
      "SELECT to_regclass('public.sessions')::text AS table_name"
    );
    const keys = await setup.sql.unsafe<Array<{ id: string; revoked_at: Date | null }>>(`
      SELECT id, revoked_at
      FROM api_keys
      WHERE id IN ('legacy_browser_session', 'ordinary_api_key')
      ORDER BY id
    `);

    expect(version?.version).toBe(POSTGRES_SCHEMA_VERSION);
    expect(sessionTable?.table_name).toBe('sessions');
    expect(keys).toEqual([
      { id: 'legacy_browser_session', revoked_at: expect.any(Date) },
      { id: 'ordinary_api_key', revoked_at: null },
    ]);
  });

  it('upgrades v81 API keys into constrained Credentials', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;

    await closePostgresStorage();
    await setup.sql.unsafe(`
      DROP INDEX IF EXISTS idx_api_keys_active_expiry;
      DROP INDEX IF EXISTS idx_api_keys_namespace;
      ALTER TABLE api_keys DROP CONSTRAINT IF EXISTS api_keys_expiry_check;
      ALTER TABLE api_keys DROP CONSTRAINT IF EXISTS api_keys_machine_project_scope_check;
      ALTER TABLE api_keys DROP CONSTRAINT IF EXISTS api_keys_resource_scope_check;
      ALTER TABLE api_keys DROP CONSTRAINT IF EXISTS api_keys_credential_kind_check;
      ALTER TABLE api_keys DROP COLUMN revocation_reason;
      ALTER TABLE api_keys DROP COLUMN expires_at;
      ALTER TABLE api_keys DROP COLUMN delegator_user_id;
      ALTER TABLE api_keys DROP COLUMN namespace_id;
      ALTER TABLE api_keys DROP COLUMN credential_kind;
      INSERT INTO api_keys (
        id, key_prefix, key_hash, name, user_id, principal_kind, transition_scopes
      ) VALUES
        ('legacy_service', 't3x_svc', 'legacy_service_hash', 'service', 'user_owner',
         'service', '["transition:inspect"]'::jsonb),
        ('legacy_human', 't3x_usr', 'legacy_human_hash', 'human', 'user_owner',
         'human', '[]'::jsonb);
      UPDATE _schema_version SET version = 81 WHERE singleton = TRUE;
    `);

    await createPostgresBootstrapStorage({ connectionString: setup.connectionString });

    const credentials = await setup.sql.unsafe<
      Array<{
        id: string;
        credential_kind: string;
        delegator_user_id: string | null;
        revoked_at: Date | null;
        revocation_reason: string | null;
      }>
    >(`
      SELECT id, credential_kind, delegator_user_id, revoked_at, revocation_reason
      FROM api_keys
      WHERE id IN ('legacy_human', 'legacy_service')
      ORDER BY id
    `);

    expect(credentials).toEqual([
      {
        id: 'legacy_human',
        credential_kind: 'api_key',
        delegator_user_id: null,
        revoked_at: null,
        revocation_reason: null,
      },
      {
        id: 'legacy_service',
        credential_kind: 'service',
        delegator_user_id: 'user_owner',
        revoked_at: expect.any(Date),
        revocation_reason: 'migration: machine credential missing project scope',
      },
    ]);

    await expect(
      setup.sql.unsafe(`
        INSERT INTO api_keys (
          id, key_prefix, key_hash, name, principal_kind, credential_kind
        ) VALUES ('bad_service', 't3x_bad', 'bad_service_hash', 'bad', 'service', 'service')
      `)
    ).rejects.toThrow();
  });

  it('runtime startup neither repairs an old schema nor refreshes builtin seeds', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;

    await closePostgresStorage();
    await setup.sql.unsafe(`
      UPDATE templates
      SET title = 'runtime must preserve this title'
      WHERE template_id = (SELECT template_id FROM templates WHERE is_builtin = TRUE LIMIT 1);
      UPDATE _schema_version
      SET version = ${POSTGRES_SCHEMA_VERSION - 1}
      WHERE singleton = TRUE;
    `);

    await expect(
      createPostgresRuntimeStorage({
        connectionString: setup.connectionString,
        maxConnections: 1,
        onnotice: () => {},
      })
    ).rejects.toThrow(/migratePostgresStorage.*no DDL or seed repair/i);

    const [version] = await setup.sql.unsafe<{ version: number }[]>(
      'SELECT version FROM _schema_version WHERE singleton = TRUE'
    );
    const [template] = await setup.sql.unsafe<Array<{ title: string }>>(
      "SELECT title FROM templates WHERE title = 'runtime must preserve this title'"
    );
    expect(version?.version).toBe(POSTGRES_SCHEMA_VERSION - 1);
    expect(template?.title).toBe('runtime must preserve this title');
  });

  it('runtime startup leaves a missing schema missing', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;

    await closePostgresStorage();
    await setup.sql.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public');

    await expect(
      createPostgresRuntimeStorage({
        connectionString: setup.connectionString,
        maxConnections: 1,
        onnotice: () => {},
      })
    ).rejects.toThrow(/schema is missing.*migratePostgresStorage/i);

    const [schema] = await setup.sql.unsafe<Array<{ versionTable: string | null }>>(
      `SELECT to_regclass('public._schema_version')::text AS "versionTable"`
    );
    expect(schema?.versionTable).toBeNull();
  });

  it('starts and reads/writes application data as a non-owner NOINHERIT runtime role', async () => {
    const setup = await createTestDB();
    cleanup = setup.cleanup;
    await closePostgresStorage();

    const role = `t3x_runtime_${Math.random().toString(36).slice(2, 10)}`;
    const password = `runtime_${Math.random().toString(36).slice(2, 14)}`;
    const database = new URL(setup.connectionString).pathname.slice(1);
    let roleCreated = false;

    try {
      await setup.sql.unsafe(`CREATE ROLE "${role}" LOGIN NOINHERIT PASSWORD '${password}'`);
      roleCreated = true;
      await setup.sql.unsafe(`
        GRANT CONNECT ON DATABASE "${database}" TO "${role}";
        GRANT USAGE ON SCHEMA public TO "${role}";
        REVOKE CREATE ON SCHEMA public FROM "${role}";
        GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "${role}";
        GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO "${role}";
      `);

      const runtimeUrl = new URL(setup.connectionString);
      runtimeUrl.username = role;
      runtimeUrl.password = password;
      const runtimeDb = await createPostgresRuntimeStorage({
        connectionString: runtimeUrl.toString(),
        maxConnections: 1,
        onnotice: () => {},
      });
      expect(await runtimeDb.select().from(projects).limit(1)).toEqual([]);
      const runtimeSql = getPostgresClient();
      const [identity] = await runtimeSql.unsafe<
        Array<{
          currentUser: string;
          tableOwner: string;
          canCreate: boolean;
          ownsOrInheritsOwner: boolean;
        }>
      >(`
        SELECT
          current_user AS "currentUser",
          tableowner AS "tableOwner",
          has_schema_privilege(current_user, 'public', 'CREATE') AS "canCreate",
          pg_has_role(current_user, tableowner, 'MEMBER') AS "ownsOrInheritsOwner"
        FROM pg_tables
        WHERE schemaname = 'public' AND tablename = 'projects'
      `);

      expect(identity).toMatchObject({
        currentUser: role,
        canCreate: false,
        ownsOrInheritsOwner: false,
      });
      expect(identity?.tableOwner).not.toBe(role);
      await expect(runtimeSql.unsafe(`SET ROLE "${identity?.tableOwner}"`)).rejects.toThrow();
      await expect(
        runtimeSql.unsafe('CREATE TABLE runtime_role_forbidden (id INTEGER)')
      ).rejects.toThrow();

      await runtimeSql.unsafe(`
        INSERT INTO projects (project_id, name, created_at)
        VALUES ('runtime_role_project', 'Runtime role project', NOW())
      `);
      const [project] = await runtimeSql.unsafe<Array<{ name: string }>>(
        "SELECT name FROM projects WHERE project_id = 'runtime_role_project'"
      );
      expect(project?.name).toBe('Runtime role project');

      await setup.sql.unsafe(`
        REVOKE ALL ON repository_object_addresses, repository_object_address_counters FROM "${role}";
      `);
      const createRun = () =>
        createValidationRun(runtimeDb, validationRunInput('runtime_role_project'));
      await expect(createRun()).rejects.toMatchObject({ cause: { code: '42501' } });
      await setup.sql.unsafe(`
        GRANT SELECT, INSERT, UPDATE ON repository_object_address_counters TO "${role}";
      `);
      await expect(createRun()).rejects.toMatchObject({ cause: { code: '42501' } });
      await setup.sql.unsafe(`
        GRANT SELECT, INSERT ON repository_object_addresses TO "${role}";
      `);
      const run = await createRun();
      expect(
        await findRepositoryObjectAddress(runtimeDb, 'runtime_role_project', 'validation', {
          number: '1',
        })
      ).toEqual({ id: run.id, number: '1' });
      expect(
        await runtimeSql.unsafe(`
        SELECT id FROM validation_runs WHERE project_id = 'runtime_role_project'
      `)
      ).toEqual([{ id: run.id }]);

      await runtimeSql.unsafe("DELETE FROM projects WHERE project_id = 'runtime_role_project'");
    } finally {
      await closePostgresStorage();
      if (roleCreated) {
        await setup.sql.unsafe(`DROP OWNED BY "${role}"`);
        await setup.sql.unsafe(`DROP ROLE "${role}"`);
      }
    }
  });
});
