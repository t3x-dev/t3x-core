/**
 * PostgreSQL Adapter
 *
 * Standard PostgreSQL connection for Docker/production deployments.
 * Uses postgres.js for best performance.
 */

import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from '../schema';
import { seedBuiltinTemplates } from '../seed/templates';
import { ensureMcpAuthorizationAttempts } from './mcp-authorization-attempts-sql';
import { MCP_AUTHORIZATION_CODES_SQL } from './mcp-authorization-codes-sql';
import { REPOSITORY_OBJECT_ADDRESSES_SQL } from './repository-object-addresses-sql';
import { ensureRepositoryPaths } from './repository-paths';

export type PostgresDB = PostgresJsDatabase<typeof schema>;

export interface PostgresConfig {
  /** Connection string (e.g., 'postgresql://user:pass@localhost:5432/t3x') */
  connectionString: string;
  /** Maximum connections in pool */
  maxConnections?: number;
  /** Optional notice handler (useful for idempotent test bootstrap) */
  onnotice?: (notice: postgres.Notice) => void;
}

export type PostgresSchemaStatus = 'missing' | 'unversioned' | 'outdated' | 'current' | 'newer';

/** Metadata that deployment hosts can use to coordinate their own migration job. */
export interface PostgresSchemaMetadata {
  table: 'public._schema_version';
  currentVersion: number | null;
  expectedVersion: number;
  status: PostgresSchemaStatus;
}

export type PostgresSchemaVersionErrorReason =
  | Exclude<PostgresSchemaStatus, 'current'>
  | 'unreadable';

/**
 * Raised when the read-only runtime entry point cannot safely use the database.
 * Runtime startup never attempts to repair the condition represented here.
 */
export class PostgresSchemaVersionError extends Error {
  readonly code = 'T3X_POSTGRES_SCHEMA_INCOMPATIBLE';

  constructor(
    message: string,
    readonly reason: PostgresSchemaVersionErrorReason,
    readonly metadata?: PostgresSchemaMetadata
  ) {
    super(message);
    this.name = 'PostgresSchemaVersionError';
  }
}

let client: postgres.Sql | null = null;
let db: PostgresDB | null = null;

// Keep schema initialization serialized per database across API workers and
// independently started processes. The second key scopes the lock to the
// current database so isolated test databases can still initialize in parallel.
const SCHEMA_INIT_LOCK_NAMESPACE = 0x543358;

function createClient(config: PostgresConfig, maxConnections?: number): postgres.Sql {
  return postgres(config.connectionString, {
    max: maxConnections ?? config.maxConnections ?? 10,
    onnotice: config.onnotice,
  });
}

async function activatePostgresStorage(
  config: PostgresConfig,
  mode: 'bootstrap' | 'runtime'
): Promise<PostgresDB> {
  const nextClient = postgres(config.connectionString, {
    max: config.maxConnections ?? 10,
    onnotice: config.onnotice,
  });
  const nextDb = drizzle(nextClient, { schema });

  try {
    if (mode === 'bootstrap') {
      if (await initializeSchema(nextClient)) {
        await seedBuiltinTemplates(nextDb as unknown as import('../adapters').AnyDB);
      }
    } else {
      await validatePostgresSchema(nextClient);
    }
  } catch (error) {
    await nextClient.end().catch(() => {});
    throw error;
  }

  client = nextClient;
  db = nextDb;
  return nextDb;
}

/**
 * Backward-compatible bootstrap connection for local development and tests.
 * Deployment runtimes should use createPostgresRuntimeStorage instead.
 */
export async function createPostgresStorage(config: PostgresConfig): Promise<PostgresDB> {
  return createPostgresBootstrapStorage(config);
}

/** Open storage after explicitly applying schema migrations and builtin seeds. */
export async function createPostgresBootstrapStorage(config: PostgresConfig): Promise<PostgresDB> {
  return activatePostgresStorage(config, 'bootstrap');
}

/**
 * Open storage for application traffic using read-only schema validation.
 * This entry point never executes schema DDL or seed mutations.
 */
export async function createPostgresRuntimeStorage(config: PostgresConfig): Promise<PostgresDB> {
  return activatePostgresStorage(config, 'runtime');
}

/**
 * Run the storage-owned migration and seed workflow as a standalone job.
 * The job owns a transient connection and never replaces the runtime singleton.
 */
export async function migratePostgresStorage(
  config: PostgresConfig
): Promise<PostgresSchemaMetadata> {
  const migrationClient = createClient(config, 1);
  const migrationDb = drizzle(migrationClient, { schema });

  try {
    if (await initializeSchema(migrationClient)) {
      await seedBuiltinTemplates(migrationDb as unknown as import('../adapters').AnyDB);
    }
    return await inspectPostgresSchemaWithClient(migrationClient);
  } finally {
    await migrationClient.end().catch(() => {});
  }
}

/** Read the storage schema version without running migrations or seeds. */
export async function inspectPostgresSchema(
  config: PostgresConfig
): Promise<PostgresSchemaMetadata> {
  const inspectionClient = createClient(config, 1);
  try {
    return await inspectPostgresSchemaWithClient(inspectionClient);
  } finally {
    await inspectionClient.end().catch(() => {});
  }
}

/**
 * Get the current database instance
 */
export function getPostgresDB(): PostgresDB {
  if (!db) {
    throw new Error(
      'PostgreSQL database not initialized. Call createPostgresRuntimeStorage() or ' +
        'createPostgresBootstrapStorage() first.'
    );
  }
  return db;
}

/**
 * Get the raw postgres.js client — needed for LISTEN channels which
 * must hold their own connection outside the Drizzle query path.
 */
export function getPostgresClient(): postgres.Sql {
  if (!client) {
    throw new Error(
      'PostgreSQL client not initialized. Call createPostgresRuntimeStorage() or ' +
        'createPostgresBootstrapStorage() first.'
    );
  }
  return client;
}

/**
 * Close the database connection
 */
export async function closePostgresStorage(): Promise<void> {
  if (client) {
    await client.end();
    client = null;
    db = null;
  }
}

/**
 * Schema version — bump this number whenever you add migrations below.
 */
export const POSTGRES_SCHEMA_VERSION = 113;

function schemaStatus(currentVersion: number | null, tableExists: boolean): PostgresSchemaStatus {
  if (!tableExists) return 'missing';
  if (currentVersion === null) return 'unversioned';
  if (currentVersion < POSTGRES_SCHEMA_VERSION) return 'outdated';
  if (currentVersion > POSTGRES_SCHEMA_VERSION) return 'newer';
  return 'current';
}

async function inspectPostgresSchemaWithClient(sql: postgres.Sql): Promise<PostgresSchemaMetadata> {
  const [table] = await sql.unsafe<Array<{ tableName: string | null }>>(
    `SELECT to_regclass('public._schema_version')::text AS "tableName"`
  );
  const tableExists = table?.tableName !== null && table?.tableName !== undefined;
  let currentVersion: number | null = null;

  if (tableExists) {
    const [version] = await sql.unsafe<Array<{ version: number }>>(
      'SELECT version FROM public._schema_version WHERE singleton = TRUE'
    );
    currentVersion = version?.version ?? null;
  }

  return {
    table: 'public._schema_version',
    currentVersion,
    expectedVersion: POSTGRES_SCHEMA_VERSION,
    status: schemaStatus(currentVersion, tableExists),
  };
}

async function validatePostgresSchema(sql: postgres.Sql): Promise<PostgresSchemaMetadata> {
  let metadata: PostgresSchemaMetadata;
  try {
    metadata = await inspectPostgresSchemaWithClient(sql);
  } catch (error) {
    const detail = error instanceof Error ? ` PostgreSQL reported: ${error.message}` : '';
    throw new PostgresSchemaVersionError(
      'PostgreSQL runtime cannot read public._schema_version. Grant the runtime role USAGE on ' +
        'schema public and SELECT on public._schema_version; run migrations with a separate ' +
        `migration-owner role before startup.${detail}`,
      'unreadable'
    );
  }

  if (metadata.status === 'current') return metadata;

  if (metadata.status === 'newer') {
    throw new PostgresSchemaVersionError(
      `PostgreSQL schema version ${metadata.currentVersion} is newer than this runtime supports ` +
        `(${metadata.expectedVersion}). Upgrade the T3X runtime; runtime startup will not modify ` +
        'or downgrade the database.',
      metadata.status,
      metadata
    );
  }

  const current =
    metadata.status === 'missing'
      ? 'is missing'
      : metadata.status === 'unversioned'
        ? 'has no recorded version'
        : `is version ${metadata.currentVersion}`;
  throw new PostgresSchemaVersionError(
    `PostgreSQL schema ${current}; version ${metadata.expectedVersion} is required. Run ` +
      'migratePostgresStorage() with the migration-owner connection before starting the runtime role. ' +
      'Runtime startup performs no DDL or seed repair.',
    metadata.status,
    metadata
  );
}

/** Apply schema changes and return whether to refresh built-in templates. */
async function initializeSchema(sql: postgres.Sql): Promise<boolean> {
  return sql.begin(async (transaction) => {
    await transaction.unsafe(
      `SELECT pg_advisory_xact_lock(${SCHEMA_INIT_LOCK_NAMESPACE}, hashtext(current_database()))`
    );
    return initializeSchemaWithLock(transaction);
  });
}

async function initializeSchemaWithLock(sql: postgres.Sql): Promise<boolean> {
  // Schema version gate — avoid re-running 900+ lines of idempotent SQL on every restart.
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS _schema_version (
      singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
      version   INTEGER NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  const rows = await sql.unsafe<{ version: number }[]>(
    `SELECT version FROM _schema_version WHERE singleton = TRUE`
  );
  const version = rows[0]?.version;

  // v83 already supports one open draft per owner. Replaying the old
  // per-branch deduplication would abandon another owner's draft.
  if (version !== undefined && version >= 83 && version < POSTGRES_SCHEMA_VERSION) {
    if (version < 85) await ensurePortableDeliverySchema(sql);
    if (version < 86) await sql.unsafe(REPOSITORY_OBJECT_ADDRESSES_SQL);
    await ensureSourceTextRevisionsSchema(sql);
    await ensurePullRequestsSchema(sql);
    await ensureMachineWorkflowSchema(sql);
    await recordSchemaVersion(sql, version);
    return false;
  }

  if (version !== undefined) {
    await ensureSourceTextRevisionsSchema(sql);
    await ensurePullRequestsSchema(sql);
    if (version >= POSTGRES_SCHEMA_VERSION) return true;
  }

  // First run or version bump — execute full schema init. v79 adds explicit
  // conversation commit tracking and evidence-backed historical reconciliation.
  // v78 combined both v77 branches: public publisher ownership and permanent-deletion path cleanup.
  // It also repairs early v76 tables missing resolvable through ensureRepositoryPaths.
  await sql.unsafe(`
    -- Projects table
    CREATE TABLE IF NOT EXISTS projects (
      project_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL,
      metadata_json TEXT
    );

    -- Conversations table
    CREATE TABLE IF NOT EXISTS conversations (
      conversation_id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      title TEXT,
      parent_commit_hash TEXT,
      committed_as TEXT,
      committed_at TIMESTAMPTZ,
      commit_tracking_started_at TIMESTAMPTZ,
      position_x REAL,
      position_y REAL,
      created_at TIMESTAMPTZ NOT NULL,
      metadata_json TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_conversations_project ON conversations(project_id);

    -- Auto-migrate: rename legacy turns_v2 table if it exists
    ALTER TABLE IF EXISTS turns_v2 RENAME TO turns;
    ALTER INDEX IF EXISTS idx_turns_v2_conversation RENAME TO idx_turns_conversation;
    ALTER INDEX IF EXISTS idx_turns_v2_project RENAME TO idx_turns_project;
    ALTER INDEX IF EXISTS idx_turns_v2_parent RENAME TO idx_turns_parent;

    -- Turns table
    CREATE TABLE IF NOT EXISTS turns (
      turn_hash TEXT PRIMARY KEY,
      parent_turn_hash TEXT,
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      conversation_id TEXT NOT NULL REFERENCES conversations(conversation_id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      language TEXT,
      rings_json TEXT,
      created_at TIMESTAMPTZ NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_turns_conversation ON turns(conversation_id);
    CREATE INDEX IF NOT EXISTS idx_turns_project ON turns(project_id);
    CREATE INDEX IF NOT EXISTS idx_turns_parent ON turns(parent_turn_hash);

    -- Branches table
    CREATE TABLE IF NOT EXISTS branches (
      branch_id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      parent_branch TEXT,
      head_commit_hash TEXT,
      description TEXT,
      is_current INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL,
      UNIQUE(project_id, name)
    );
    CREATE INDEX IF NOT EXISTS idx_branches_project ON branches(project_id);

    -- Migration: rename drafts_v2 → agent_drafts for existing databases
    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_tables WHERE tablename = 'drafts_v2' AND schemaname = 'public') THEN
        IF NOT EXISTS (SELECT 1 FROM pg_tables WHERE tablename = 'agent_drafts' AND schemaname = 'public') THEN
          ALTER TABLE drafts_v2 RENAME TO agent_drafts;
        ELSE
          DROP TABLE drafts_v2;
        END IF;
      END IF;
    END $$;

    -- Agent Drafts table (formerly drafts_v2)
    CREATE TABLE IF NOT EXISTS agent_drafts (
      draft_id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      conversation_id TEXT NOT NULL REFERENCES conversations(conversation_id) ON DELETE CASCADE,
      base_commit_hash TEXT,
      turn_anchor_hash TEXT,
      bridge_id TEXT NOT NULL,
      bridge_payload_json TEXT NOT NULL,
      must_have_json TEXT,
      mustnt_have_json TEXT,
      llm_config_json TEXT NOT NULL,
      text TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ephemeral',
      created_at TIMESTAMPTZ NOT NULL,
      completed_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS idx_agent_drafts_project ON agent_drafts(project_id);
    CREATE INDEX IF NOT EXISTS idx_agent_drafts_base_commit ON agent_drafts(base_commit_hash);

    -- Segment Embeddings table
    CREATE TABLE IF NOT EXISTS segment_embeddings (
      segment_id TEXT PRIMARY KEY,
      turn_hash TEXT NOT NULL REFERENCES turns(turn_hash) ON DELETE CASCADE,
      segment_index INTEGER NOT NULL,
      segment_text TEXT NOT NULL,
      embedding_model TEXT NOT NULL,
      embedding_dim INTEGER NOT NULL,
      embedding BYTEA NOT NULL,
      created_at TIMESTAMPTZ NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_segment_embeddings_turn ON segment_embeddings(turn_hash);
    CREATE INDEX IF NOT EXISTS idx_segment_embeddings_model ON segment_embeddings(embedding_model);

    -- Deploy Agents table (for Runner/n8n integration)
    -- NOTE: Foreign key on project_id is only applied to new databases.
    -- For existing databases, the API layer validates project_id existence.
    -- project_id is nullable by design (agents can be global/unattached to projects).
    CREATE TABLE IF NOT EXISTS deploy_agents (
      deploy_agent_id TEXT PRIMARY KEY,
      project_id TEXT REFERENCES projects(project_id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      endpoint TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'http',
      auth_json TEXT,
      status TEXT NOT NULL DEFAULT 'idle',
      last_run_id TEXT,
      last_run_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_deploy_agents_project ON deploy_agents(project_id);

    -- Runs table (Engine → Runner → n8n flow)
    -- NOTE: Foreign key on project_id is only applied to new databases.
    -- For existing databases, the API layer validates project_id existence.
    -- project_id is nullable by design (runs can be standalone/unattached to projects).
    CREATE TABLE IF NOT EXISTS runs (
      run_id TEXT PRIMARY KEY,
      project_id TEXT REFERENCES projects(project_id) ON DELETE CASCADE,
      runner_run_id TEXT,
      commit_ref TEXT,
      leaf_id TEXT,
      leaf_json TEXT,
      inputs_json TEXT,
      workflow_json TEXT,
      status TEXT NOT NULL DEFAULT 'queued',
      result_json TEXT,
      -- v2.0: Trace storage fields
      trace_summary_json TEXT,
      trace_policy TEXT DEFAULT 'on_failure',
      full_trace_json TEXT,
      -- v2.1: Metadata for A/B test filtering
      metadata_json TEXT,
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_runs_project ON runs(project_id);
    CREATE INDEX IF NOT EXISTS idx_runs_status ON runs(status);

    -- Migration: Add leaf_id column to existing runs tables (v2.2)
    ALTER TABLE runs ADD COLUMN IF NOT EXISTS leaf_id TEXT;

    -- Migration: Add report asset fields to existing runs tables (v2.3)
    ALTER TABLE runs ADD COLUMN IF NOT EXISTS title TEXT;
    ALTER TABLE runs ADD COLUMN IF NOT EXISTS description TEXT;
    ALTER TABLE runs ADD COLUMN IF NOT EXISTS tags JSONB DEFAULT '[]';

    -- Merge Drafts table (for merge workspace PENDING state)
    CREATE TABLE IF NOT EXISTS merge_drafts (
      draft_id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      source_hash TEXT NOT NULL,
      target_hash TEXT NOT NULL,
      source_branch TEXT,
      target_branch TEXT,
      prepared_json TEXT NOT NULL,
      decision_json TEXT,
      decision_revision INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      message TEXT,
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_merge_drafts_project ON merge_drafts(project_id);
    CREATE INDEX IF NOT EXISTS idx_merge_drafts_status ON merge_drafts(status);

    -- Pull requests and their deterministic readiness/audit records
    CREATE TABLE IF NOT EXISTS pull_requests (
      pull_request_id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      number INTEGER NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      source_branch TEXT NOT NULL,
      target_branch TEXT NOT NULL,
      source_commit_hash TEXT NOT NULL,
      target_base_commit_hash TEXT NOT NULL,
      merge_draft_id TEXT REFERENCES merge_drafts(draft_id) ON DELETE SET NULL,
      merge_commit_hash TEXT,
      status TEXT NOT NULL DEFAULT 'open'
        CHECK (status IN ('draft', 'open', 'checking', 'ready', 'blocked', 'merged', 'closed')),
      author_id TEXT NOT NULL,
      author_kind TEXT NOT NULL DEFAULT 'human'
        CHECK (author_kind IN ('human', 'agent', 'service')),
      author_delegator_id TEXT,
      review_owner_id TEXT,
      linked_work TEXT,
      diff_summary JSONB NOT NULL DEFAULT '{"changed_nodes":0,"yops_operations":0,"output_impacts":0,"source_refs":0}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL,
      merged_at TIMESTAMPTZ,
      closed_at TIMESTAMPTZ,
      UNIQUE(project_id, number),
      CONSTRAINT pull_requests_merged_commit_required
        CHECK (status <> 'merged' OR merge_commit_hash IS NOT NULL)
    );
    CREATE INDEX IF NOT EXISTS idx_pull_requests_project_status
      ON pull_requests(project_id, status);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_pull_requests_active_pair
      ON pull_requests(project_id, source_branch, target_branch)
      WHERE status IN ('draft', 'open', 'checking', 'ready', 'blocked');

    CREATE TABLE IF NOT EXISTS pull_request_checks (
      check_id TEXT PRIMARY KEY,
      pull_request_id TEXT NOT NULL REFERENCES pull_requests(pull_request_id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      status TEXT NOT NULL
        CHECK (status IN ('pending', 'running', 'passed', 'warning', 'blocked', 'failed')),
      title TEXT NOT NULL,
      message TEXT,
      started_at TIMESTAMPTZ,
      completed_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS idx_pull_request_checks_pr
      ON pull_request_checks(pull_request_id);

    CREATE TABLE IF NOT EXISTS pull_request_activity (
      activity_id TEXT PRIMARY KEY,
      pull_request_id TEXT NOT NULL REFERENCES pull_requests(pull_request_id) ON DELETE CASCADE,
      actor_id TEXT NOT NULL,
      type TEXT NOT NULL,
      message TEXT NOT NULL,
      details JSONB,
      created_at TIMESTAMPTZ NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_pull_request_activity_pr
      ON pull_request_activity(pull_request_id, created_at);

    -- ═══════════════════════════════════════════════════════════════════════════
    -- Semantic projection tables
    -- ═══════════════════════════════════════════════════════════════════════════

    -- Leaves table (application layer - owns constraints, output, validation)
    CREATE TABLE IF NOT EXISTS leaves (
      id TEXT PRIMARY KEY,
      commit_hash TEXT NOT NULL,
      type TEXT NOT NULL,
      title TEXT,

      -- Constraints (REQUIRE/EXCLUDE rules)
      constraints JSONB NOT NULL DEFAULT '[]',

      -- Configuration
      config JSONB NOT NULL DEFAULT '{}',

      -- Output
      output TEXT,
      generated_at TIMESTAMPTZ,

      -- Validation results
      assertions JSONB,

      -- Metadata
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_by TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_leaves_commit ON leaves(commit_hash);
    CREATE INDEX IF NOT EXISTS idx_leaves_project ON leaves(project_id);
    CREATE INDEX IF NOT EXISTS idx_leaves_type ON leaves(type);

    -- Materials table (raw imported source objects)
    CREATE TABLE IF NOT EXISTS materials (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      source_type TEXT NOT NULL,
      title TEXT,
      filename TEXT,
      mime_type TEXT,
      content_text TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      token_estimate INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      archived_at TIMESTAMPTZ,
      created_by TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_materials_project ON materials(project_id);
    CREATE INDEX IF NOT EXISTS idx_materials_created_at ON materials(created_at);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_materials_unique_hash ON materials(project_id, content_hash);

    -- Pins table (source selection for commit sources + conversation context)
    CREATE TABLE IF NOT EXISTS pins (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      ref_id TEXT NOT NULL,
      selected_assertion_ids JSONB,
      pinned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      pinned_by TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_pins_project ON pins(project_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_pins_unique ON pins(project_id, type, ref_id);

    -- Conversation Contexts table (per-conversation context customization)
    CREATE TABLE IF NOT EXISTS conversation_contexts (
      conversation_id TEXT PRIMARY KEY REFERENCES conversations(conversation_id) ON DELETE CASCADE,
      selected_pin_ids JSONB,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    -- Leaf History table (generation history for leaves)
    CREATE TABLE IF NOT EXISTS leaf_history (
      id TEXT PRIMARY KEY,
      leaf_id TEXT NOT NULL REFERENCES leaves(id) ON DELETE CASCADE,
      output TEXT NOT NULL,
      config JSONB NOT NULL,
      model TEXT NOT NULL,
      generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_by TEXT,
      attempt_number INTEGER NOT NULL DEFAULT 1,
      prompt_used TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_leaf_history_leaf ON leaf_history(leaf_id);
    CREATE INDEX IF NOT EXISTS idx_leaf_history_generated_at ON leaf_history(generated_at);

    -- Migration: Add S16 columns to existing leaf_history tables
    ALTER TABLE leaf_history ADD COLUMN IF NOT EXISTS attempt_number INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE leaf_history ADD COLUMN IF NOT EXISTS prompt_used TEXT;

    -- Migration: Drop dead columns
    ALTER TABLE leaf_history DROP COLUMN IF EXISTS corrective_feedback;
    -- NOTE: yops_log DROP COLUMN moved after CREATE TABLE yops_log (see below)

    -- Migration: Add provider/model columns to projects and conversations (PR #554)
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS provider_config TEXT;
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS default_provider TEXT;
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS default_model TEXT;
    ALTER TABLE conversations ADD COLUMN IF NOT EXISTS provider TEXT;
    ALTER TABLE conversations ADD COLUMN IF NOT EXISTS model TEXT;

    -- Migration: Add runner_assertions column to existing leaves tables (v4.1)
    ALTER TABLE leaves ADD COLUMN IF NOT EXISTS runner_assertions JSONB;

    -- Saved Comparisons table (persisted A/B comparison snapshots)
    CREATE TABLE IF NOT EXISTS saved_comparisons (
      comparison_id TEXT PRIMARY KEY,
      project_id TEXT REFERENCES projects(project_id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      control_config JSONB NOT NULL,
      treatment_config JSONB NOT NULL,
      control_run_ids JSONB NOT NULL DEFAULT '[]',
      treatment_run_ids JSONB NOT NULL DEFAULT '[]',
      result_snapshot JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_saved_comparisons_project ON saved_comparisons(project_id);
    CREATE INDEX IF NOT EXISTS idx_saved_comparisons_created_at ON saved_comparisons(created_at);

    -- YSchema validation runs (internal deterministic validation records)
    CREATE TABLE IF NOT EXISTS yschema_validation_runs (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      commit_hash TEXT NOT NULL,
      schema_name TEXT NOT NULL,
      schema_version TEXT NOT NULL,
      schema_hash TEXT NOT NULL,
      validator_version TEXT NOT NULL,
      status TEXT NOT NULL,
      valid BOOLEAN NOT NULL,
      ready BOOLEAN NOT NULL,
      error_count INTEGER NOT NULL,
      gap_count INTEGER NOT NULL,
      fix_count INTEGER NOT NULL,
      result_json JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      started_at TIMESTAMPTZ,
      finished_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS idx_yschema_validation_runs_project
      ON yschema_validation_runs(project_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_yschema_validation_runs_commit
      ON yschema_validation_runs(project_id, commit_hash);
    CREATE INDEX IF NOT EXISTS idx_yschema_validation_runs_schema
      ON yschema_validation_runs(schema_name, schema_hash);

    -- Immutable YSchema Artifact Registry
    CREATE TABLE IF NOT EXISTS yschema_artifacts (
      artifact_id TEXT PRIMARY KEY,
      canonical_name TEXT NOT NULL UNIQUE,
      family TEXT NOT NULL,
      kind TEXT NOT NULL,
      display_name TEXT,
      description TEXT,
      tags JSONB NOT NULL DEFAULT '[]'::jsonb,
      lifecycle_status TEXT NOT NULL DEFAULT 'active',
      archived_at TIMESTAMPTZ,
      metadata_revision INTEGER NOT NULL DEFAULT 1,
      owner_project_id TEXT REFERENCES projects(project_id) ON DELETE CASCADE,
      visibility TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_yschema_artifacts_family_kind_visibility
      ON yschema_artifacts(family, kind, visibility);
    CREATE INDEX IF NOT EXISTS idx_yschema_artifacts_owner
      ON yschema_artifacts(owner_project_id);

    CREATE TABLE IF NOT EXISTS yschema_artifact_versions (
      artifact_version_id TEXT PRIMARY KEY,
      artifact_id TEXT NOT NULL REFERENCES yschema_artifacts(artifact_id) ON DELETE CASCADE,
      version TEXT NOT NULL,
      status TEXT NOT NULL,
      manifest_json JSONB NOT NULL,
      artifact_hash TEXT NOT NULL,
      path_count INTEGER NOT NULL,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(artifact_id, version),
      UNIQUE(artifact_id, artifact_hash)
    );
    CREATE INDEX IF NOT EXISTS idx_yschema_artifact_versions_status
      ON yschema_artifact_versions(status, created_at);
    CREATE UNIQUE INDEX IF NOT EXISTS uq_yschema_artifact_active_version
      ON yschema_artifact_versions(artifact_id) WHERE status = 'active';

    CREATE TABLE IF NOT EXISTS yschema_artifact_capabilities (
      artifact_version_id TEXT NOT NULL
        REFERENCES yschema_artifact_versions(artifact_version_id) ON DELETE CASCADE,
      direction TEXT NOT NULL,
      capability TEXT NOT NULL,
      UNIQUE(artifact_version_id, direction, capability)
    );
    CREATE INDEX IF NOT EXISTS idx_yschema_artifact_capabilities_lookup
      ON yschema_artifact_capabilities(direction, capability);

    CREATE TABLE IF NOT EXISTS yschema_composition_snapshots (
      snapshot_id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      composition_id TEXT NOT NULL,
      composition_revision INTEGER NOT NULL,
      composition_hash TEXT NOT NULL,
      compiled_schema_hash TEXT NOT NULL,
      compiler_version TEXT NOT NULL,
      manifest_json JSONB NOT NULL,
      schema_json JSONB NOT NULL,
      render_plan_json JSONB NOT NULL,
      origins_json JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(project_id, composition_id, composition_revision),
      UNIQUE(project_id, composition_hash)
    );
    CREATE INDEX IF NOT EXISTS idx_yschema_composition_schema_hash
      ON yschema_composition_snapshots(project_id, compiled_schema_hash);

    -- Workspace validation runs (candidate-level external validator records)
    CREATE TABLE IF NOT EXISTS validation_runs (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      workspace_id TEXT NOT NULL,
      subject_type TEXT NOT NULL,
      subject_hash TEXT NOT NULL,
      workflow_name TEXT NOT NULL,
      workflow_hash TEXT NOT NULL,
      input_hash TEXT NOT NULL,
      validator_hash TEXT NOT NULL,
      environment_hash TEXT,
      provider TEXT NOT NULL,
      status TEXT NOT NULL,
      gate_status TEXT NOT NULL,
      summary TEXT,
      result_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      started_at TIMESTAMPTZ,
      finished_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS idx_validation_runs_workspace_created
      ON validation_runs(project_id, workspace_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_validation_runs_subject
      ON validation_runs(project_id, workspace_id, subject_type, subject_hash);
    CREATE INDEX IF NOT EXISTS idx_validation_runs_workflow
      ON validation_runs(workflow_name, workflow_hash);

    CREATE TABLE IF NOT EXISTS validation_step_runs (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL REFERENCES validation_runs(id) ON DELETE CASCADE,
      step_id TEXT NOT NULL,
      name TEXT NOT NULL,
      status TEXT NOT NULL,
      summary TEXT,
      error_code TEXT,
      exit_code INTEGER,
      duration_ms INTEGER,
      command_json JSONB,
      log_excerpt TEXT,
      log_truncated BOOLEAN NOT NULL DEFAULT FALSE,
      log_artifact_id TEXT,
      result_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      started_at TIMESTAMPTZ,
      finished_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS idx_validation_step_runs_run
      ON validation_step_runs(run_id);
    CREATE INDEX IF NOT EXISTS idx_validation_step_runs_run_step
      ON validation_step_runs(run_id, step_id);

    CREATE TABLE IF NOT EXISTS validation_findings (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL REFERENCES validation_runs(id) ON DELETE CASCADE,
      step_run_id TEXT REFERENCES validation_step_runs(id) ON DELETE CASCADE,
      severity TEXT NOT NULL,
      file TEXT,
      line INTEGER,
      state_path TEXT,
      code TEXT NOT NULL,
      message TEXT NOT NULL,
      log_excerpt TEXT,
      evidence_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_validation_findings_run
      ON validation_findings(run_id);
    CREATE INDEX IF NOT EXISTS idx_validation_findings_step
      ON validation_findings(step_run_id);

    -- Templates table (reusable prompt templates for leaf generation)
    CREATE TABLE IF NOT EXISTS templates (
      template_id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL,
      leaf_type TEXT NOT NULL,
      system_prompt TEXT NOT NULL,
      user_prompt TEXT NOT NULL,
      variables JSONB NOT NULL,
      tags JSONB NOT NULL DEFAULT '[]',
      is_builtin BOOLEAN NOT NULL DEFAULT FALSE,
      owner_id TEXT,
      provenance JSONB NOT NULL DEFAULT '{"source":"legacy","actor_kind":"system","actor_id":"schema-migration"}'::jsonb,
      default_constraints JSONB DEFAULT '[]'::jsonb,
      semantic_threshold JSONB,
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_templates_category ON templates(category);
    CREATE INDEX IF NOT EXISTS idx_templates_leaf_type ON templates(leaf_type);

    -- Migration: Add new columns to existing templates tables
    ALTER TABLE templates ADD COLUMN IF NOT EXISTS default_constraints JSONB DEFAULT '[]'::jsonb;
    ALTER TABLE templates ADD COLUMN IF NOT EXISTS semantic_threshold JSONB;
    ALTER TABLE templates ADD COLUMN IF NOT EXISTS owner_id TEXT;
    ALTER TABLE templates ADD COLUMN IF NOT EXISTS provenance JSONB;
    UPDATE templates
    SET provenance = CASE
      WHEN is_builtin THEN '{"source":"builtin","actor_kind":"system","actor_id":"builtin-seed"}'::jsonb
      ELSE '{"source":"legacy","actor_kind":"system","actor_id":"schema-migration"}'::jsonb
    END
    WHERE provenance IS NULL;
    ALTER TABLE templates ALTER COLUMN provenance SET DEFAULT '{"source":"legacy","actor_kind":"system","actor_id":"schema-migration"}'::jsonb;
    ALTER TABLE templates ALTER COLUMN provenance SET NOT NULL;

    CREATE TABLE IF NOT EXISTS template_audit_log (
      audit_id TEXT PRIMARY KEY,
      template_id TEXT NOT NULL,
      action TEXT NOT NULL CHECK (action IN ('create', 'delete', 'migrate', 'seed')),
      actor_kind TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      owner_id TEXT,
      provenance JSONB NOT NULL,
      snapshot JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_template_audit_template
      ON template_audit_log(template_id, created_at);
    INSERT INTO template_audit_log (
      audit_id, template_id, action, actor_kind, actor_id, owner_id, provenance, snapshot, created_at
    )
    SELECT
      'tma_migrate_' || md5(template_id),
      template_id,
      'migrate',
      'system',
      'schema-migration',
      owner_id,
      provenance,
      to_jsonb(templates),
      NOW()
    FROM templates
    ON CONFLICT (audit_id) DO NOTHING;

    -- Auto-migrate: rename legacy drafts_v3 table if it exists
    ALTER TABLE IF EXISTS drafts_v3 RENAME TO drafts;
    ALTER INDEX IF EXISTS idx_drafts_v3_project RENAME TO idx_drafts_project;
    ALTER INDEX IF EXISTS idx_drafts_v3_status RENAME TO idx_drafts_status;

    -- Drafts table (Workbench / pre-commit working area)
    CREATE TABLE IF NOT EXISTS drafts (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      goal TEXT,
      parent_commit_hash TEXT,
      forked_from TEXT,
      nodes_json JSONB NOT NULL DEFAULT '[]',
      constraints_json JSONB NOT NULL DEFAULT '[]',
      instructions TEXT,
      preview_type TEXT,
      preview_output TEXT,
      preview_generated_at TIMESTAMPTZ,
      status TEXT NOT NULL DEFAULT 'editing',
      committed_as TEXT,
      committed_leaf_id TEXT,
      target_branch TEXT NOT NULL DEFAULT 'main',
      workspace_id TEXT,
      workspace_state_json JSONB,
      revision INTEGER NOT NULL DEFAULT 1,
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_drafts_project ON drafts(project_id);
    CREATE INDEX IF NOT EXISTS idx_drafts_status ON drafts(status);

    -- Migration: Add LLM extraction columns to drafts (incremental extraction pipeline)
    ALTER TABLE drafts ADD COLUMN IF NOT EXISTS extraction_mode TEXT;
    ALTER TABLE drafts ADD COLUMN IF NOT EXISTS semantic_points_json JSONB;
    ALTER TABLE drafts ADD COLUMN IF NOT EXISTS extraction_cursor_json JSONB;
    ALTER TABLE drafts ADD COLUMN IF NOT EXISTS workspace_id TEXT;
    ALTER TABLE drafts ADD COLUMN IF NOT EXISTS workspace_state_json JSONB;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_drafts_workspace
      ON drafts(project_id, workspace_id)
      WHERE workspace_id IS NOT NULL;

    -- Migration: Add foreign key constraints to existing deploy_agents/runs tables (v1.2)
    -- Note: These constraints are in CREATE TABLE for new databases, but existing databases
    -- created before v1.2 won't have them. This migration adds them safely.
    -- Exception handling:
    --   - duplicate_object: constraint already exists (skip)
    --   - undefined_table: table doesn't exist yet (skip)
    --   - foreign_key_violation: orphan data exists (skip, API layer validates)
    DO $$
    BEGIN
      ALTER TABLE deploy_agents
        ADD CONSTRAINT fk_deploy_agents_project
        FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE;
    EXCEPTION
      WHEN duplicate_object THEN NULL;
      WHEN undefined_table THEN NULL;
      WHEN foreign_key_violation THEN
        RAISE NOTICE 'Skipping FK constraint on deploy_agents: orphan project_id values exist. API layer will validate.';
    END $$;

    DO $$
    BEGIN
      ALTER TABLE runs
        ADD CONSTRAINT fk_runs_project
        FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE;
    EXCEPTION
      WHEN duplicate_object THEN NULL;
      WHEN undefined_table THEN NULL;
      WHEN foreign_key_violation THEN
        RAISE NOTICE 'Skipping FK constraint on runs: orphan project_id values exist. API layer will validate.';
    END $$;

    -- Migration: Add provider_config column to projects (for project-level provider overrides)
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS provider_config TEXT;

    -- Global Settings table (key-value store for app-wide config)
    CREATE TABLE IF NOT EXISTS global_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    -- Persistent distributed rate-limit counters. Identities are stored as hashes.
    CREATE TABLE IF NOT EXISTS rate_limit_buckets (
      scope TEXT NOT NULL,
      key_hash TEXT NOT NULL,
      window_start TIMESTAMPTZ NOT NULL,
      count INTEGER NOT NULL DEFAULT 1,
      expires_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT rate_limit_buckets_pkey PRIMARY KEY (scope, key_hash, window_start)
    );
    CREATE INDEX IF NOT EXISTS idx_rate_limit_buckets_expires
      ON rate_limit_buckets(expires_at);

    -- API Keys table (Authentication)
    CREATE TABLE IF NOT EXISTS api_keys (
      id TEXT PRIMARY KEY,
      key_prefix TEXT NOT NULL,
      key_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      project_id TEXT REFERENCES projects(project_id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_used_at TIMESTAMPTZ,
      revoked_at TIMESTAMPTZ
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_api_keys_hash ON api_keys(key_hash);
    CREATE INDEX IF NOT EXISTS idx_api_keys_project ON api_keys(project_id);

    -- Webhooks table (Event Subscription)
    CREATE TABLE IF NOT EXISTS webhooks (
      webhook_id TEXT PRIMARY KEY,
      project_id TEXT REFERENCES projects(project_id) ON DELETE CASCADE,
      url TEXT NOT NULL,
      events JSONB NOT NULL,
      secret TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_webhooks_project ON webhooks(project_id);
    CREATE INDEX IF NOT EXISTS idx_webhooks_active ON webhooks(active);

    -- Migration: Fix webhooks.active column type (TEXT → INTEGER)
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'webhooks' AND column_name = 'active' AND data_type = 'text'
      ) THEN
        ALTER TABLE webhooks ALTER COLUMN active DROP DEFAULT;
        ALTER TABLE webhooks ALTER COLUMN active TYPE INTEGER USING CASE WHEN active = 'true' THEN 1 ELSE 0 END;
        ALTER TABLE webhooks ALTER COLUMN active SET DEFAULT 1;
      END IF;
    END $$;

    -- ═══════════════════════════════════════════════════════════════════════════
    -- Auth Migration (Phase 1.2)
    -- ═══════════════════════════════════════════════════════════════════════════

    -- Users table (OAuth providers)
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      provider TEXT,
      provider_id TEXT,
      email TEXT,
      name TEXT,
      avatar_url TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    -- Browser Sessions
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      token_hash TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      auth_method TEXT NOT NULL CHECK (auth_method IN ('local_password', 'email', 'google', 'github')),
      user_agent TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL,
      revoked_at TIMESTAMPTZ,
      CONSTRAINT sessions_expiry_check CHECK (expires_at > created_at)
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_user_active ON sessions(user_id, expires_at);
    -- Note: idx_users_provider_unique removed — Phase 2 migration drops provider/provider_id columns
    -- and moves them to accounts table. Index is no longer needed.

    -- Migration: Add owner_id to projects (nullable — null = public/legacy data)
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS owner_id TEXT;
    CREATE INDEX IF NOT EXISTS idx_projects_owner ON projects(owner_id);

    -- Migration: Add user_id to api_keys (nullable — null = legacy key)
    ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS user_id TEXT;

    -- Migration: Explicit principal and closed Transition scopes. Legacy keys
    -- receive no Transition authority.
    ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS principal_kind TEXT NOT NULL DEFAULT 'human';
    ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS transition_scopes JSONB NOT NULL DEFAULT '[]'::jsonb;
    DO $$
    BEGIN
      ALTER TABLE api_keys
        ADD CONSTRAINT api_keys_principal_kind_check
        CHECK (principal_kind IN ('human', 'agent', 'service'));
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
    DO $$
    BEGIN
      ALTER TABLE api_keys
        ADD CONSTRAINT api_keys_transition_scopes_array_check
        CHECK (jsonb_typeof(transition_scopes) = 'array');
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
    DO $$
    BEGIN
      ALTER TABLE api_keys
        ADD CONSTRAINT api_keys_transition_scopes_closed_check
        CHECK (transition_scopes <@ '["transition:propose","transition:inspect","transition:verify","transition:statement:issue","transition:decide:accept","transition:decide:override","transition:decide:reject","transition:commit:create","transition:ref:advance"]'::jsonb);
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;

    -- Leaf Output Edits (Item 17 — Constraint Reverse Learning)
    CREATE TABLE IF NOT EXISTS leaf_output_edits (
      id TEXT PRIMARY KEY,
      leaf_id TEXT NOT NULL REFERENCES leaves(id) ON DELETE CASCADE,
      project_id TEXT NOT NULL,
      original_output TEXT NOT NULL,
      modified_output TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_leaf_output_edits_leaf ON leaf_output_edits(leaf_id);
    CREATE INDEX IF NOT EXISTS idx_leaf_output_edits_project ON leaf_output_edits(project_id);

    -- Extraction Feedback table (anchoring L4)
    CREATE TABLE IF NOT EXISTS extraction_feedback (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      draft_id TEXT NOT NULL,
      sp_id TEXT NOT NULL,
      action TEXT NOT NULL,
      original_text TEXT,
      inference_type TEXT,
      zone TEXT,
      low_coverage BOOLEAN DEFAULT FALSE,
      edited_text TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_extraction_feedback_project ON extraction_feedback(project_id);
    CREATE INDEX IF NOT EXISTS idx_extraction_feedback_draft ON extraction_feedback(draft_id);

    -- Knowledge Conflicts (S15 conflict detection persistence)
    CREATE TABLE IF NOT EXISTS knowledge_conflicts (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      new_node_id TEXT NOT NULL,
      new_commit_hash TEXT NOT NULL,
      existing_node_id TEXT NOT NULL,
      existing_commit_hash TEXT NOT NULL,
      cosine REAL NOT NULL,
      jaccard REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      resolution TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_knowledge_conflicts_project ON knowledge_conflicts(project_id);
    CREATE INDEX IF NOT EXISTS idx_knowledge_conflicts_status ON knowledge_conflicts(status);

    -- Metrics Events (S17 Observable Metrics)
    CREATE TABLE IF NOT EXISTS metrics_events (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      event_type TEXT NOT NULL,
      value REAL NOT NULL,
      metadata JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_metrics_events_project ON metrics_events(project_id);
    CREATE INDEX IF NOT EXISTS idx_metrics_events_type ON metrics_events(event_type);
    CREATE INDEX IF NOT EXISTS idx_metrics_events_created_at ON metrics_events(created_at);

    -- Node Modifications (audit trail)
    CREATE TABLE IF NOT EXISTS node_modifications (
      id TEXT PRIMARY KEY,
      draft_id TEXT NOT NULL,
      sp_id TEXT NOT NULL,
      action TEXT NOT NULL,
      previous_text TEXT,
      new_text TEXT,
      actor TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_nmod_draft ON node_modifications(draft_id);
    CREATE INDEX IF NOT EXISTS idx_nmod_sp ON node_modifications(sp_id);

    -- Recipes table (automation workflows)
    CREATE TABLE IF NOT EXISTS recipes (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT,
      trigger JSONB NOT NULL,
      steps JSONB NOT NULL,
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    -- Share Tokens table (share links for read-only access)
    CREATE TABLE IF NOT EXISTS share_tokens (
      id TEXT PRIMARY KEY,
      token TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ,
      revoked_at TIMESTAMPTZ
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_share_tokens_token ON share_tokens(token);
    CREATE INDEX IF NOT EXISTS idx_share_tokens_entity ON share_tokens(entity_type, entity_id);
    CREATE INDEX IF NOT EXISTS idx_share_tokens_project ON share_tokens(project_id);

    -- Migration: rename delta_log to yops_log if old table exists.
    -- Run before CREATE TABLE yops_log so old databases keep their history.
    DO $$ BEGIN
      IF EXISTS (SELECT FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'delta_log')
         AND NOT EXISTS (SELECT FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'yops_log') THEN
        ALTER TABLE delta_log RENAME TO yops_log;
        ALTER TABLE yops_log RENAME COLUMN delta TO yops;
        ALTER INDEX IF EXISTS idx_delta_log_conv RENAME TO idx_yops_log_conv;
        ALTER INDEX IF EXISTS idx_delta_log_project RENAME TO idx_yops_log_project;
      END IF;
    END $$;

    -- YOps Log table (semantic yops tracking)
    CREATE TABLE IF NOT EXISTS yops_log (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL REFERENCES conversations(conversation_id) ON DELETE CASCADE,
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      source TEXT NOT NULL,
      turn_hash TEXT,
      yops JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_yops_log_conv ON yops_log(conversation_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_yops_log_project ON yops_log(project_id);
    -- commit_hash was added then removed; skip for new databases
    ALTER TABLE yops_log DROP COLUMN IF EXISTS commit_hash;
    ALTER TABLE yops_log ADD COLUMN IF NOT EXISTS model TEXT;
    -- V2 columns (agentic pipeline)
    ALTER TABLE yops_log ADD COLUMN IF NOT EXISTS version INTEGER;
    ALTER TABLE yops_log ADD COLUMN IF NOT EXISTS pipeline_state TEXT;
    ALTER TABLE yops_log ADD COLUMN IF NOT EXISTS gate_result_json JSONB;
    ALTER TABLE yops_log ADD COLUMN IF NOT EXISTS metadata JSONB;
    -- 2026-04-26: suggestion-vs-baseline.
    -- Active draft entries with NULL stay visible; re-extract marks the
    -- prior LLM suggestions as superseded so the workspace shows only
    -- the latest attempt while preserving the audit trail. Committed
    -- entries (referenced by any commits.yops_log_ids) must stay NULL.
    ALTER TABLE yops_log ADD COLUMN IF NOT EXISTS superseded_at TIMESTAMPTZ;
    CREATE INDEX IF NOT EXISTS idx_yops_log_active
      ON yops_log (conversation_id) WHERE superseded_at IS NULL;

    -- Source Text Revisions: controlled human edits over immutable turns.
    -- The original turns.content stays unchanged; clients hydrate these rows
    -- to derive the effective source text used for incremental YOps patches.
    CREATE TABLE IF NOT EXISTS source_text_revisions (
      revision_id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      conversation_id TEXT NOT NULL REFERENCES conversations(conversation_id) ON DELETE CASCADE,
      turn_hash TEXT NOT NULL REFERENCES turns(turn_hash) ON DELETE CASCADE,
      turn_role TEXT NOT NULL,
      action TEXT NOT NULL,
      start_char INTEGER NOT NULL,
      end_char INTEGER NOT NULL,
      selected_text TEXT NOT NULL,
      replacement_text TEXT NOT NULL,
      base_content TEXT NOT NULL,
      content TEXT NOT NULL,
      spans JSONB NOT NULL DEFAULT '[]'::jsonb,
      base_content_hash TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'saved',
      patch_ops JSONB,
      patch_error TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    -- Idempotent upgrade path for local databases that created an earlier
    -- source_text_revisions table before the full lifecycle fields landed.
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS revision_id TEXT;
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS project_id TEXT;
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS conversation_id TEXT;
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS turn_hash TEXT;
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS turn_role TEXT;
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS action TEXT;
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS start_char INTEGER;
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS end_char INTEGER;
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS selected_text TEXT;
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS replacement_text TEXT;
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS base_content TEXT;
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS content TEXT;
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS spans JSONB DEFAULT '[]'::jsonb;
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS base_content_hash TEXT;
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'saved';
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS patch_ops JSONB;
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS patch_error TEXT;
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

    UPDATE source_text_revisions
    SET
      revision_id = COALESCE(
        revision_id,
        'str_' || substr(md5(random()::text || clock_timestamp()::text), 1, 12)
      ),
      turn_role = COALESCE(turn_role, 'assistant'),
      action = COALESCE(action, 'edit'),
      start_char = COALESCE(start_char, 0),
      end_char = COALESCE(end_char, 0),
      selected_text = COALESCE(selected_text, ''),
      replacement_text = COALESCE(replacement_text, ''),
      base_content = COALESCE(base_content, content, ''),
      content = COALESCE(content, base_content, ''),
      spans = COALESCE(spans, '[]'::jsonb),
      base_content_hash = COALESCE(base_content_hash, 'sha256:legacy'),
      status = COALESCE(status, 'saved'),
      created_at = COALESCE(created_at, NOW()),
      updated_at = COALESCE(updated_at, NOW());

    ALTER TABLE source_text_revisions ALTER COLUMN revision_id SET NOT NULL;
    ALTER TABLE source_text_revisions ALTER COLUMN turn_role SET NOT NULL;
    ALTER TABLE source_text_revisions ALTER COLUMN action SET NOT NULL;
    ALTER TABLE source_text_revisions ALTER COLUMN start_char SET NOT NULL;
    ALTER TABLE source_text_revisions ALTER COLUMN end_char SET NOT NULL;
    ALTER TABLE source_text_revisions ALTER COLUMN selected_text SET NOT NULL;
    ALTER TABLE source_text_revisions ALTER COLUMN replacement_text SET NOT NULL;
    ALTER TABLE source_text_revisions ALTER COLUMN base_content SET NOT NULL;
    ALTER TABLE source_text_revisions ALTER COLUMN content SET NOT NULL;
    ALTER TABLE source_text_revisions ALTER COLUMN spans SET NOT NULL;
    ALTER TABLE source_text_revisions ALTER COLUMN base_content_hash SET NOT NULL;
    ALTER TABLE source_text_revisions ALTER COLUMN status SET NOT NULL;
    ALTER TABLE source_text_revisions ALTER COLUMN created_at SET NOT NULL;
    ALTER TABLE source_text_revisions ALTER COLUMN updated_at SET NOT NULL;

    CREATE INDEX IF NOT EXISTS idx_source_text_revisions_conversation
      ON source_text_revisions(conversation_id, updated_at);
    CREATE INDEX IF NOT EXISTS idx_source_text_revisions_turn
      ON source_text_revisions(turn_hash, updated_at);
    CREATE INDEX IF NOT EXISTS idx_source_text_revisions_project
      ON source_text_revisions(project_id);

    -- Migration: per-op source provenance (was migrations/2026-04-12_yops-source-required.sql).
    -- The engine + replay require every op to carry source.type ∈ {'llm','human'}.
    -- Rows from before that contract was introduced are backfilled here from the
    -- row-level source tag, then the CHECK constraint is installed. Idempotent.
    DO $$ BEGIN
      -- Backfill: add source to any op missing one. Map row-level source →
      -- per-op source.type (pipeline → llm; everything else → human). The
      -- LLM branch is best-effort: pre-contract rows have no per-op turn_ref,
      -- so we treat them as human-authored history with author='legacy-backfill'.
      UPDATE yops_log
      SET yops = (
        SELECT jsonb_agg(
          CASE
            WHEN op ? 'source' THEN op
            ELSE op || jsonb_build_object(
              'source', jsonb_build_object(
                'type', 'human',
                'author', 'legacy-backfill',
                'at', to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
              )
            )
          END
        )
        FROM jsonb_array_elements(yops) op
      )
      WHERE jsonb_typeof(yops) = 'array'
        AND EXISTS (
          SELECT 1 FROM jsonb_array_elements(yops) op
          WHERE NOT (op ? 'source')
        );

      -- Constraint: enforce per-op source going forward. Skip if already present.
      -- Postgres forbids subqueries in CHECK, so we use jsonb_path_exists to
      -- scan for *any* op that is missing a valid source. The expression
      -- returns TRUE when something is wrong; the CHECK requires the negation.
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'yops_log_source_required'
      ) THEN
        ALTER TABLE yops_log ADD CONSTRAINT yops_log_source_required CHECK (
          jsonb_typeof(yops) = 'array'
          AND NOT jsonb_path_exists(
            yops,
            '$[*] ? (!exists(@.source) || !(@.source.type == "llm" || @.source.type == "human"))'
          )
        );
      END IF;
    END $$;

    -- Node Relations (Inter-node Relations)
    CREATE TABLE IF NOT EXISTS node_relations (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      commit_hash TEXT NOT NULL,
      source_id TEXT NOT NULL,
      target_id TEXT NOT NULL,
      type TEXT NOT NULL,
      reasoning TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_nr_commit ON node_relations(commit_hash);
    CREATE INDEX IF NOT EXISTS idx_nr_project ON node_relations(project_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_nr_pair ON node_relations(commit_hash, source_id, target_id, type);

    -- Migration: Add autopilot_config column to projects (Knowledge Autopilot)
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS autopilot_config JSONB;

    -- Migration: Add business_rules column to projects (Gate Business Rules)
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS business_rules JSONB DEFAULT '[]';

    -- Migration: Add content_blocks column to turns (Multimodal turns)
    ALTER TABLE turns ADD COLUMN IF NOT EXISTS content_blocks JSONB;

    -- ═══════════════════════════════════════════════════════════════
    -- Auth Migration Phase 2: Multi-provider (users + accounts split)
    -- ═══════════════════════════════════════════════════════════════

    -- Accounts table (one row per OAuth provider per user)
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider TEXT NOT NULL,
      provider_account_id TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_provider ON accounts(provider, provider_account_id);
    CREATE INDEX IF NOT EXISTS idx_accounts_user ON accounts(user_id);

    -- Migrate existing users.provider/provider_id → accounts table
    DO $$ BEGIN
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'users' AND column_name = 'provider'
      ) THEN
        INSERT INTO accounts (id, user_id, provider, provider_account_id, created_at)
        SELECT 'acct_' || substr(md5(id || provider), 1, 12), id, provider, provider_id, created_at
        FROM users
        ON CONFLICT DO NOTHING;

        ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE;

        ALTER TABLE users DROP COLUMN IF EXISTS provider;
        ALTER TABLE users DROP COLUMN IF EXISTS provider_id;
      END IF;
    END $$;

    -- Ensure email_verified column exists (for fresh installs that skip the IF block)
    ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE;

    -- Unique index on email (partial — only non-null emails)
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email) WHERE email IS NOT NULL;

    -- Drop old provider unique index (may not exist on fresh installs)
    DROP INDEX IF EXISTS idx_users_provider_unique;

    -- ═══════════════════════════════════════════════════════════════
    -- Auth Migration Phase 3: Local auth (username + password)
    -- ═══════════════════════════════════════════════════════════════
    ALTER TABLE users ADD COLUMN IF NOT EXISTS username TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash TEXT;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(username) WHERE username IS NOT NULL;

    -- ═══════════════════════════════════════════════════════════════
    -- Extraction Style Settings (Task 4 — Slot Sources + Extraction Quality)
    -- ═══════════════════════════════════════════════════════════════
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS extraction_style JSONB;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS default_provider TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS default_model TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS default_extraction_style JSONB;

    -- Token Usage table (LLM token metering)
    CREATE TABLE IF NOT EXISTS token_usage (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      endpoint TEXT NOT NULL,
      model TEXT NOT NULL,
      input_tokens INTEGER NOT NULL,
      output_tokens INTEGER NOT NULL,
      estimated_cost NUMERIC(10,6) DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_token_usage_user_created ON token_usage(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_token_usage_project_created ON token_usage(project_id, created_at);
  `);

  // ── Schema v29: Topics table + topic_id on yops_log ──
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS topics (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL REFERENCES conversations(conversation_id) ON DELETE CASCADE,
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_topics_conv ON topics(conversation_id);
    CREATE INDEX IF NOT EXISTS idx_topics_project ON topics(project_id);

    ALTER TABLE yops_log ADD COLUMN IF NOT EXISTS topic_id TEXT;
  `);

  // ── Schema v30: Trees + Tree Relations tables (live tree state) ──
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS trees (
      conversation_id TEXT NOT NULL REFERENCES conversations(conversation_id) ON DELETE CASCADE,
      tree_id TEXT NOT NULL,
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      topic_id TEXT,
      type TEXT NOT NULL,
      slots JSONB NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      source TEXT NOT NULL,
      slot_quotes JSONB,
      slot_sources JSONB,
      manual_edited BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (conversation_id, tree_id)
    );
    CREATE INDEX IF NOT EXISTS idx_trees_project ON trees(project_id);
    CREATE INDEX IF NOT EXISTS idx_trees_type ON trees(type);
    CREATE INDEX IF NOT EXISTS idx_trees_conv_topic ON trees(conversation_id, topic_id);
    CREATE INDEX IF NOT EXISTS idx_trees_manual ON trees(conversation_id, manual_edited) WHERE manual_edited = true;

    CREATE TABLE IF NOT EXISTS tree_relations (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL REFERENCES conversations(conversation_id) ON DELETE CASCADE,
      topic_id TEXT,
      from_tree_id TEXT NOT NULL,
      to_tree_id TEXT NOT NULL,
      type TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_trel_conversation ON tree_relations(conversation_id);
    CREATE INDEX IF NOT EXISTS idx_trel_topic ON tree_relations(conversation_id, topic_id);
    CREATE INDEX IF NOT EXISTS idx_trel_from ON tree_relations(from_tree_id);
    CREATE INDEX IF NOT EXISTS idx_trel_to ON tree_relations(to_tree_id);
  `);

  // ── Schema v32: Rename frames → trees (migration for existing databases) ──
  await sql.unsafe(`
    DO $$
    BEGIN
      -- Rename tables if old names still exist
      IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'frames') THEN
        ALTER TABLE frames RENAME TO trees;
        ALTER TABLE trees RENAME COLUMN frame_id TO tree_id;
      END IF;
      IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'frame_relations') THEN
        ALTER TABLE frame_relations RENAME TO tree_relations;
        ALTER TABLE tree_relations RENAME COLUMN from_frame_id TO from_tree_id;
        ALTER TABLE tree_relations RENAME COLUMN to_frame_id TO to_tree_id;
      END IF;
      -- Rename indexes (safe — no-op if already renamed)
      IF EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'idx_frames_project') THEN
        ALTER INDEX idx_frames_project RENAME TO idx_trees_project;
      END IF;
      IF EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'idx_frames_type') THEN
        ALTER INDEX idx_frames_type RENAME TO idx_trees_type;
      END IF;
      IF EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'idx_frames_conv_topic') THEN
        ALTER INDEX idx_frames_conv_topic RENAME TO idx_trees_conv_topic;
      END IF;
      IF EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'idx_frames_manual') THEN
        ALTER INDEX idx_frames_manual RENAME TO idx_trees_manual;
      END IF;
      IF EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'idx_frel_conversation') THEN
        ALTER INDEX idx_frel_conversation RENAME TO idx_trel_conversation;
      END IF;
      IF EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'idx_frel_topic') THEN
        ALTER INDEX idx_frel_topic RENAME TO idx_trel_topic;
      END IF;
      IF EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'idx_frel_from') THEN
        ALTER INDEX idx_frel_from RENAME TO idx_trel_from;
      END IF;
      IF EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'idx_frel_to') THEN
        ALTER INDEX idx_frel_to RENAME TO idx_trel_to;
      END IF;
    END
    $$;
  `);

  // ── Schema v34: Add slot_quotes column to trees table ──
  await sql.unsafe(`
    ALTER TABLE trees ADD COLUMN IF NOT EXISTS slot_quotes JSONB;
  `);

  // ── Schema v35: commit_rewrites — append-only rewrite log ──
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS commit_rewrites (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      branch TEXT NOT NULL,
      operation TEXT NOT NULL,
      source_hashes JSONB NOT NULL,
      result_hash TEXT NOT NULL,
      base_hash TEXT,
      ops_replayed INTEGER NOT NULL,
      yops_log_ids JSONB NOT NULL,
      author JSONB NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_commit_rewrites_project ON commit_rewrites(project_id);
    CREATE INDEX IF NOT EXISTS idx_commit_rewrites_result ON commit_rewrites(result_hash);

    -- ═══════════════════════════════════════════════════════════════
    -- Soft Delete support
    -- ═══════════════════════════════════════════════════════════════
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
  `);

  // ── Schema v38: Conversation alias (snake_case identifiers) ──
  await sql.unsafe(`
    ALTER TABLE conversations ADD COLUMN IF NOT EXISTS alias TEXT;

    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'conversations_alias_format'
      ) THEN
        ALTER TABLE conversations
          ADD CONSTRAINT conversations_alias_format
          CHECK (alias IS NULL OR alias ~ '^[a-z][a-z0-9_]{0,63}$');
      END IF;
    END $$;

    CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_project_alias
      ON conversations (project_id, alias) WHERE alias IS NOT NULL;
  `);

  // ── Schema v39: events outbox for cross-process realtime sync ──
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS events (
      id BIGSERIAL PRIMARY KEY,
      type TEXT NOT NULL,
      project_id TEXT NOT NULL,
      conversation_id TEXT,
      payload JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS events_project_id_idx ON events (project_id, id);
    CREATE INDEX IF NOT EXISTS events_conversation_id_idx ON events (conversation_id, id)
      WHERE conversation_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS events_created_at_idx ON events (created_at);
  `);

  // ── Schema v40: event triggers for cross-process realtime sync ──
  // Shared emit helper: inserts into events table.
  // pg_notify fires via the events-table AFTER INSERT trigger (defined below),
  // which means recordEvent() and table-trigger emissions both notify uniformly.
  await sql.unsafe(`
    CREATE OR REPLACE FUNCTION t3x_emit_event(
      p_type TEXT,
      p_project_id TEXT,
      p_conversation_id TEXT,
      p_payload JSONB
    ) RETURNS BIGINT AS $$
    DECLARE
      new_id BIGINT;
    BEGIN
      INSERT INTO events (type, project_id, conversation_id, payload)
      VALUES (p_type, p_project_id, p_conversation_id, p_payload)
      RETURNING id INTO new_id;
      RETURN new_id;
    END;
    $$ LANGUAGE plpgsql;

    -- drafts UPDATE → draft.changed (only when updated_at moves)
    CREATE OR REPLACE FUNCTION t3x_trg_draft_changed() RETURNS TRIGGER AS $$
    BEGIN
      IF NEW.updated_at IS DISTINCT FROM OLD.updated_at THEN
        PERFORM t3x_emit_event(
          'draft.changed',
          NEW.project_id,
          NULL,
          jsonb_build_object('draft_id', NEW.id, 'revision', NEW.revision)
        );
      END IF;
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;

    DROP TRIGGER IF EXISTS trg_drafts_event ON drafts;
    CREATE TRIGGER trg_drafts_event
      AFTER UPDATE ON drafts
      FOR EACH ROW EXECUTE FUNCTION t3x_trg_draft_changed();

    -- yops_log INSERT → yops.applied (project_id lives on the row; no join needed)
    CREATE OR REPLACE FUNCTION t3x_trg_yops_applied() RETURNS TRIGGER AS $$
    BEGIN
      PERFORM t3x_emit_event(
        'yops.applied',
        NEW.project_id,
        NEW.conversation_id,
        jsonb_build_object(
          'yops_log_id', NEW.id,
          'op_count', CASE
            WHEN jsonb_typeof(NEW.yops) = 'array' THEN jsonb_array_length(NEW.yops)
            ELSE 1
          END
        )
      );
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;

    DROP TRIGGER IF EXISTS trg_yops_log_event ON yops_log;
    CREATE TRIGGER trg_yops_log_event
      AFTER INSERT ON yops_log
      FOR EACH ROW EXECUTE FUNCTION t3x_trg_yops_applied();

    -- conversations.alias UPDATE → conversation.renamed
    CREATE OR REPLACE FUNCTION t3x_trg_conversation_renamed() RETURNS TRIGGER AS $$
    BEGIN
      IF NEW.alias IS DISTINCT FROM OLD.alias THEN
        PERFORM t3x_emit_event(
          'conversation.renamed',
          NEW.project_id,
          NEW.conversation_id,
          jsonb_build_object('alias', NEW.alias, 'previous_alias', OLD.alias)
        );
      END IF;
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;

    DROP TRIGGER IF EXISTS trg_conversations_alias_event ON conversations;
    CREATE TRIGGER trg_conversations_alias_event
      AFTER UPDATE ON conversations
      FOR EACH ROW EXECUTE FUNCTION t3x_trg_conversation_renamed();

    -- Trigger: events INSERT → pg_notify directly
    -- This fires when recordEvent() inserts complex events (extraction.*) so
    -- the LISTEN relay is notified the same way as trigger-driven events.
    -- Without this, recordEvent rows would silently fail to reach WS clients.
    CREATE OR REPLACE FUNCTION t3x_trg_events_notify() RETURNS TRIGGER AS $$
    BEGIN
      PERFORM pg_notify('t3x_events', NEW.id::text);
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;

    DROP TRIGGER IF EXISTS trg_events_notify ON events;
    CREATE TRIGGER trg_events_notify
      AFTER INSERT ON events
      FOR EACH ROW EXECUTE FUNCTION t3x_trg_events_notify();
  `);

  // ── Schema v45: conversation commit provenance and pending-window tracking ──
  await sql.unsafe(`
    ALTER TABLE conversations ADD COLUMN IF NOT EXISTS committed_as TEXT;
    ALTER TABLE conversations ADD COLUMN IF NOT EXISTS committed_at TIMESTAMPTZ;
    ALTER TABLE conversations ADD COLUMN IF NOT EXISTS commit_tracking_started_at TIMESTAMPTZ;
  `);

  // ── Schema v48: Soft archive support for reusable project materials ──
  await sql.unsafe(`
    ALTER TABLE materials ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;
    CREATE INDEX IF NOT EXISTS idx_materials_archived_at ON materials(archived_at);
  `);

  // ── Schema v50: Workspace staged state persisted through drafts ──
  await sql.unsafe(`
    ALTER TABLE drafts ADD COLUMN IF NOT EXISTS workspace_id TEXT;
    ALTER TABLE drafts ADD COLUMN IF NOT EXISTS workspace_state_json JSONB;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_drafts_workspace
      ON drafts(project_id, workspace_id)
      WHERE workspace_id IS NOT NULL;
  `);

  // ── Schema v52: one open Project Workspace per branch ──
  await sql.unsafe(`
    UPDATE drafts
    SET target_branch = 'main'
    WHERE target_branch IS NULL;

    ALTER TABLE drafts ALTER COLUMN target_branch SET DEFAULT 'main';
    ALTER TABLE drafts ALTER COLUMN target_branch SET NOT NULL;

    WITH ranked_open_workspaces AS (
      SELECT
        id,
        ROW_NUMBER() OVER (
          PARTITION BY project_id, target_branch
          ORDER BY updated_at DESC, id DESC
        ) AS workspace_rank
      FROM drafts
      WHERE workspace_id IS NOT NULL
        AND status <> 'abandoned'
        AND COALESCE(workspace_state_json->>'status', 'draft') <> 'committed'
    )
    UPDATE drafts AS draft
    SET status = 'abandoned', updated_at = NOW()
    FROM ranked_open_workspaces AS ranked
    WHERE draft.id = ranked.id
      AND ranked.workspace_rank > 1;

    CREATE UNIQUE INDEX IF NOT EXISTS idx_drafts_open_workspace_branch
      ON drafts(project_id, target_branch)
      WHERE workspace_id IS NOT NULL
        AND status <> 'abandoned'
        AND COALESCE(workspace_state_json->>'status', 'draft') <> 'committed';
  `);

  // ── Schema v53: immutable Transition objects, CommitV2 membership, and authority facts ──
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS transition_objects (
      digest TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      schema TEXT NOT NULL,
      canonical_json TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS transition_commits (
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      digest TEXT NOT NULL REFERENCES transition_objects(digest),
      media_type TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (project_id, digest)
    );
    CREATE INDEX IF NOT EXISTS idx_transition_commits_project_created
      ON transition_commits(project_id, created_at);

    CREATE TABLE IF NOT EXISTS transition_decision_authorizations (
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      ref_name TEXT NOT NULL,
      decision_digest TEXT NOT NULL REFERENCES transition_objects(digest),
      policy_uri TEXT NOT NULL,
      policy_digest TEXT NOT NULL,
      actor_kind TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      outcome TEXT NOT NULL,
      observation_scope JSONB NOT NULL,
      statement_issuers JSONB NOT NULL DEFAULT '[]'::jsonb,
      authorized_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (project_id, ref_name, decision_digest)
    );
    CREATE INDEX IF NOT EXISTS idx_transition_decision_authorizations_decision
      ON transition_decision_authorizations(decision_digest);
  `);

  // ── Schema v54: trusted issuer facts for committed Transition projections ──
  await sql.unsafe(`
    ALTER TABLE transition_decision_authorizations
      ADD COLUMN IF NOT EXISTS statement_issuers JSONB NOT NULL DEFAULT '[]'::jsonb;
  `);

  // ── Schema v55: append-only trusted Decision audit ledger ──
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS transition_decision_ledger (
      decision_digest TEXT PRIMARY KEY REFERENCES transition_objects(digest),
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      ref_name TEXT NOT NULL,
      policy_uri TEXT NOT NULL,
      policy_digest TEXT NOT NULL,
      actor_kind TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      outcome TEXT NOT NULL,
      observation_scope JSONB NOT NULL,
      statement_issuers JSONB NOT NULL,
      recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_transition_decision_ledger_project_ref_recorded
      ON transition_decision_ledger(project_id, ref_name, recorded_at, decision_digest);

    DO $$
    BEGIN
      IF EXISTS (
        SELECT decision_digest
        FROM transition_decision_authorizations
        GROUP BY project_id, decision_digest
        HAVING COUNT(*) > 1
      ) THEN
        RAISE EXCEPTION 'Cannot migrate a Decision authorized for multiple repository refs';
      END IF;
    END $$;

    INSERT INTO transition_decision_ledger (
      decision_digest,
      project_id,
      ref_name,
      policy_uri,
      policy_digest,
      actor_kind,
      actor_id,
      outcome,
      observation_scope,
      statement_issuers,
      recorded_at
    )
    SELECT
      decision_digest,
      project_id,
      ref_name,
      policy_uri,
      policy_digest,
      actor_kind,
      actor_id,
      outcome,
      observation_scope,
      statement_issuers,
      authorized_at
    FROM transition_decision_authorizations
    ON CONFLICT DO NOTHING;

    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1
        FROM transition_decision_authorizations AS source_authorization
        LEFT JOIN transition_decision_ledger AS ledger
          ON ledger.decision_digest = source_authorization.decision_digest
          AND ledger.project_id = source_authorization.project_id
        WHERE ledger.decision_digest IS NULL
          OR ledger.project_id IS DISTINCT FROM source_authorization.project_id
          OR ledger.ref_name IS DISTINCT FROM source_authorization.ref_name
          OR ledger.policy_uri IS DISTINCT FROM source_authorization.policy_uri
          OR ledger.policy_digest IS DISTINCT FROM source_authorization.policy_digest
          OR ledger.actor_kind IS DISTINCT FROM source_authorization.actor_kind
          OR ledger.actor_id IS DISTINCT FROM source_authorization.actor_id
          OR ledger.outcome IS DISTINCT FROM source_authorization.outcome
          OR ledger.observation_scope IS DISTINCT FROM source_authorization.observation_scope
          OR ledger.statement_issuers IS DISTINCT FROM source_authorization.statement_issuers
          OR ledger.recorded_at IS DISTINCT FROM source_authorization.authorized_at
      ) THEN
        RAISE EXCEPTION 'Cannot migrate a conflicting existing Decision ledger row';
      END IF;
    END $$;
  `);

  // ── Schema v56: Transition credential authority and policy bindings ──
  await sql.unsafe(`
    ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS principal_kind TEXT NOT NULL DEFAULT 'human';
    ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS transition_scopes JSONB NOT NULL DEFAULT '[]'::jsonb;
    DO $$
    BEGIN
      ALTER TABLE api_keys
        ADD CONSTRAINT api_keys_principal_kind_check
        CHECK (principal_kind IN ('human', 'agent', 'service'));
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
    DO $$
    BEGIN
      ALTER TABLE api_keys
        ADD CONSTRAINT api_keys_transition_scopes_array_check
        CHECK (jsonb_typeof(transition_scopes) = 'array');
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
    DO $$
    BEGIN
      ALTER TABLE api_keys
        ADD CONSTRAINT api_keys_transition_scopes_closed_check
        CHECK (transition_scopes <@ '["transition:propose","transition:inspect","transition:verify","transition:statement:issue","transition:decide:accept","transition:decide:override","transition:decide:reject","transition:commit:create","transition:ref:advance"]'::jsonb);
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;

    CREATE TABLE IF NOT EXISTS transition_policy_resources (
      digest TEXT PRIMARY KEY,
      canonical_json TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS transition_policy_bindings (
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      ref_name TEXT NOT NULL,
      policy_digest TEXT NOT NULL REFERENCES transition_policy_resources(digest),
      policy_uri TEXT NOT NULL,
      actor_kind TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (project_id, ref_name),
      CHECK (actor_kind IN ('human', 'agent', 'service'))
    );
    CREATE INDEX IF NOT EXISTS idx_transition_policy_bindings_digest
      ON transition_policy_bindings(policy_digest);
  `);

  // ── Schema v57: append-only Proposal and Statement project memberships ──
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS transition_proposal_memberships (
      transition_id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      workspace_id TEXT NOT NULL,
      workspace_revision INTEGER NOT NULL,
      ref_name TEXT NOT NULL,
      ref_head TEXT,
      proposal_digest TEXT NOT NULL REFERENCES transition_objects(digest),
      effect_digest TEXT NOT NULL REFERENCES transition_objects(digest),
      request_kind TEXT NOT NULL
        CHECK (request_kind IN ('structured_yops', 'exact_source_import', 'exact_source_edit', 'exact_source_revert')),
      request_canonical_json TEXT NOT NULL,
      request_digest TEXT NOT NULL,
      actor_kind TEXT NOT NULL CHECK (actor_kind IN ('human', 'agent', 'service')),
      actor_id TEXT NOT NULL,
      request_id TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_transition_proposal_memberships_idempotency
      ON transition_proposal_memberships(project_id, actor_kind, actor_id, request_id);
    CREATE INDEX IF NOT EXISTS idx_transition_proposal_memberships_project_created
      ON transition_proposal_memberships(project_id, created_at, transition_id);
    CREATE INDEX IF NOT EXISTS idx_transition_proposal_memberships_workspace_revision_created
      ON transition_proposal_memberships(
        project_id, workspace_id, workspace_revision, created_at, transition_id
      );

    CREATE TABLE IF NOT EXISTS transition_statement_memberships (
      transition_id TEXT NOT NULL
        REFERENCES transition_proposal_memberships(transition_id) ON DELETE CASCADE,
      statement_digest TEXT NOT NULL REFERENCES transition_objects(digest),
      source TEXT NOT NULL,
      issuer_kind TEXT NOT NULL CHECK (issuer_kind IN ('human', 'agent', 'service')),
      issuer_id TEXT NOT NULL,
      request_id TEXT NOT NULL,
      request_digest TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (transition_id, statement_digest)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_transition_statement_memberships_idempotency
      ON transition_statement_memberships(
        transition_id,
        source,
        issuer_kind,
        issuer_id,
        request_id
      );
    CREATE INDEX IF NOT EXISTS idx_transition_statement_memberships_transition_created
      ON transition_statement_memberships(transition_id, created_at, statement_digest);
  `);

  // ── Schema v58: append-only Decision/Commit command idempotency receipts ──
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS transition_command_receipts (
      transition_id TEXT NOT NULL
        REFERENCES transition_proposal_memberships(transition_id) ON DELETE CASCADE,
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      action TEXT NOT NULL CHECK (action IN ('decide', 'commit')),
      actor_kind TEXT NOT NULL CHECK (actor_kind IN ('human', 'agent', 'service')),
      actor_id TEXT NOT NULL,
      request_id TEXT NOT NULL,
      request_digest TEXT NOT NULL,
      result_kind TEXT NOT NULL CHECK (result_kind IN ('decision', 'commit')),
      result_digest TEXT NOT NULL REFERENCES transition_objects(digest),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (project_id, transition_id, actor_kind, actor_id, request_id),
      CONSTRAINT transition_command_receipts_action_result_check CHECK (
        (action = 'decide' AND result_kind = 'decision') OR
        (action = 'commit' AND result_kind = 'commit')
      )
    );
    CREATE INDEX IF NOT EXISTS idx_transition_command_receipts_result
      ON transition_command_receipts(project_id, transition_id, result_digest);
  `);

  // ── Schema v59: application-owned YOps consumption for CommitV2 ──
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS transition_yops_log_consumptions (
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      yops_log_id TEXT NOT NULL,
      commit_digest TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (project_id, yops_log_id, commit_digest),
      CONSTRAINT transition_yops_log_consumptions_commit_fk
        FOREIGN KEY (project_id, commit_digest)
        REFERENCES transition_commits(project_id, digest) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_transition_yops_log_consumptions_commit
      ON transition_yops_log_consumptions(project_id, commit_digest);
    CREATE INDEX IF NOT EXISTS idx_transition_yops_log_consumptions_log
      ON transition_yops_log_consumptions(project_id, yops_log_id);
  `);

  // ── Schema v60: one durable YOps row may be consumed by only one commit ──
  await sql.unsafe(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1
        FROM transition_yops_log_consumptions
        GROUP BY project_id, yops_log_id
        HAVING COUNT(*) > 1
      ) THEN
        RAISE EXCEPTION 'Cannot migrate multiply-consumed YOps log rows';
      END IF;
    END $$;

    ALTER TABLE transition_yops_log_consumptions
      DROP CONSTRAINT IF EXISTS transition_yops_log_consumptions_pkey;
    ALTER TABLE transition_yops_log_consumptions
      ADD CONSTRAINT transition_yops_log_consumptions_pkey
      PRIMARY KEY (project_id, yops_log_id);

    -- Recover only commit links backed by one unambiguous Transition YOps
    -- consumption. Historical rows without proof stay untracked rather than
    -- being guessed from timestamps and falsely reported as Pending.
    WITH proven_links AS (
      SELECT yl.conversation_id,
             MIN(consumption.commit_digest) AS commit_digest,
             MAX(consumption.created_at) AS committed_at
      FROM yops_log yl
      JOIN transition_yops_log_consumptions consumption
        ON consumption.project_id = yl.project_id
       AND consumption.yops_log_id = yl.id
      GROUP BY yl.conversation_id
      HAVING COUNT(DISTINCT consumption.commit_digest) = 1
    )
    UPDATE conversations conversation
    SET committed_as = proven_links.commit_digest,
        committed_at = proven_links.committed_at
    FROM proven_links
    WHERE conversation.conversation_id = proven_links.conversation_id
      AND conversation.committed_as IS NULL;

    -- Preserve legacy work that has objective, still-unconsumed operations.
    UPDATE conversations conversation
    SET commit_tracking_started_at = conversation.created_at
    WHERE conversation.commit_tracking_started_at IS NULL
      AND conversation.committed_as IS NULL
      AND EXISTS (
        SELECT 1
        FROM yops_log yl
        WHERE yl.conversation_id = conversation.conversation_id
          AND yl.superseded_at IS NULL
          AND NOT EXISTS (
            SELECT 1
            FROM transition_yops_log_consumptions consumption
            WHERE consumption.project_id = yl.project_id
              AND consumption.yops_log_id = yl.id
          )
      );
  `);

  // ── Schema v61: resolved Proposal preparation and Verify operation receipts ──
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS transition_proposal_preparations (
      transition_id TEXT PRIMARY KEY
        REFERENCES transition_proposal_memberships(transition_id) ON DELETE CASCADE,
      canonical_json TEXT NOT NULL,
      digest TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS transition_verification_receipts (
      transition_id TEXT NOT NULL
        REFERENCES transition_proposal_memberships(transition_id) ON DELETE CASCADE,
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      request_id TEXT NOT NULL,
      request_digest TEXT NOT NULL,
      operational_results JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (project_id, transition_id, request_id)
    );
  `);

  // ── Schema v63: mutable Schema identity catalog metadata ──
  await sql.unsafe(`
    ALTER TABLE yschema_artifacts ADD COLUMN IF NOT EXISTS display_name TEXT;
    ALTER TABLE yschema_artifacts ADD COLUMN IF NOT EXISTS description TEXT;
    ALTER TABLE yschema_artifacts ADD COLUMN IF NOT EXISTS tags JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE yschema_artifacts ADD COLUMN IF NOT EXISTS lifecycle_status TEXT NOT NULL DEFAULT 'active';
    ALTER TABLE yschema_artifacts ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;
    ALTER TABLE yschema_artifacts ADD COLUMN IF NOT EXISTS metadata_revision INTEGER NOT NULL DEFAULT 1;
    CREATE INDEX IF NOT EXISTS idx_yschema_artifacts_catalog
      ON yschema_artifacts(owner_project_id, kind, lifecycle_status, updated_at DESC);
  `);

  // ── Schema v64: Workspace-only Schema bindings ──
  await sql.unsafe(`
    UPDATE projects
    SET metadata_json = (metadata_json::jsonb - 'default_schema_binding')::text
    WHERE metadata_json IS NOT NULL
      AND jsonb_typeof(metadata_json::jsonb) = 'object'
      AND metadata_json::jsonb ? 'default_schema_binding';

    UPDATE drafts
    SET workspace_state_json = jsonb_set(
      workspace_state_json,
      '{schemaBindings}',
      (
        SELECT jsonb_agg(
          CASE
            WHEN binding->>'mode' = 'project_default'
              THEN jsonb_set(binding, '{mode}', '"pinned"'::jsonb)
            ELSE binding
          END
          ORDER BY position
        )
        FROM jsonb_array_elements(workspace_state_json->'schemaBindings')
          WITH ORDINALITY AS entries(binding, position)
      ),
      false
    )
    WHERE jsonb_typeof(workspace_state_json->'schemaBindings') = 'array'
      AND EXISTS (
        SELECT 1
        FROM jsonb_array_elements(workspace_state_json->'schemaBindings') AS entries(binding)
        WHERE binding->>'mode' = 'project_default'
      );
  `);

  // ── Schema v65: durable merge decisions with optimistic concurrency ──
  await sql.unsafe(`
    ALTER TABLE merge_drafts ADD COLUMN IF NOT EXISTS decision_json TEXT;
    ALTER TABLE merge_drafts
      ADD COLUMN IF NOT EXISTS decision_revision INTEGER NOT NULL DEFAULT 0;
  `);

  // ── Schema v66: immutable application ReviewSnapshot storage ──
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS transition_review_snapshots (
      snapshot_id TEXT PRIMARY KEY,
      snapshot_digest TEXT NOT NULL,
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      workspace_id TEXT NOT NULL,
      transition_id TEXT NOT NULL
        REFERENCES transition_proposal_memberships(transition_id) ON DELETE CASCADE,
      review_digest TEXT NOT NULL,
      supersedes_snapshot_id TEXT,
      supersedes_snapshot_digest TEXT,
      snapshot JSONB NOT NULL,
      change_projection JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL,
      CONSTRAINT transition_review_snapshots_snapshot_schema_check
        CHECK (snapshot->>'schema' = 't3x.application/review-snapshot/v1'),
      CONSTRAINT transition_review_snapshots_projection_schema_check
        CHECK (change_projection->>'schema' = 't3x.application/change-projection/v1')
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_transition_review_snapshots_digest
      ON transition_review_snapshots(snapshot_digest);
    CREATE INDEX IF NOT EXISTS idx_transition_review_snapshots_project_workspace_created
      ON transition_review_snapshots(project_id, workspace_id, created_at, snapshot_id);
    CREATE INDEX IF NOT EXISTS idx_transition_review_snapshots_transition_created
      ON transition_review_snapshots(project_id, transition_id, created_at, snapshot_id);
  `);

  // ── Schema v68: persistent namespaces and project isolation ──
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS namespaces (
      namespace_id TEXT PRIMARY KEY,
      slug TEXT NOT NULL,
      kind TEXT NOT NULL,
      owner_user_id TEXT,
      display_name TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT namespaces_kind_check CHECK (kind IN ('personal', 'organization')),
      CONSTRAINT namespaces_slug_format
        CHECK (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$' AND slug !~ '--')
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_namespaces_slug_unique ON namespaces(slug);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_namespaces_personal_owner_unique
      ON namespaces(owner_user_id)
      WHERE kind = 'personal' AND owner_user_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_namespaces_owner ON namespaces(owner_user_id);

    INSERT INTO namespaces (namespace_id, slug, kind, display_name)
    VALUES ('ns_t3x_dev', 't3x-dev', 'organization', 't3x-dev')
    ON CONFLICT (namespace_id) DO NOTHING;

    ALTER TABLE projects ADD COLUMN IF NOT EXISTS namespace_id TEXT;
    -- Only the original v68 upgrade owns this historical backfill. Later schema
    -- upgrades must not silently assign namespaces to anomalous imported rows.
    UPDATE projects SET namespace_id = 'ns_t3x_dev' WHERE namespace_id IS NULL
      AND ${(rows[0]?.version ?? 0) < 68 ? 'TRUE' : 'FALSE'};
    CREATE INDEX IF NOT EXISTS idx_projects_namespace_created
      ON projects(namespace_id, created_at);

    DO $$
    BEGIN
      ALTER TABLE projects
        ADD CONSTRAINT fk_projects_namespace
        FOREIGN KEY (namespace_id) REFERENCES namespaces(namespace_id) ON DELETE RESTRICT;
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;
  `);

  // ── Schema v69: canonical namespace memberships and project grants ──
  await sql.unsafe(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'uq_projects_id_namespace'
          AND conrelid = 'projects'::regclass
      ) THEN
        ALTER TABLE projects
          ADD CONSTRAINT uq_projects_id_namespace UNIQUE (project_id, namespace_id);
      END IF;
    END $$;

    CREATE TABLE IF NOT EXISTS namespace_memberships (
      membership_id TEXT PRIMARY KEY,
      namespace_id TEXT NOT NULL REFERENCES namespaces(namespace_id) ON DELETE RESTRICT,
      principal_kind TEXT NOT NULL,
      principal_id TEXT NOT NULL,
      role TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      revoked_at TIMESTAMPTZ,
      CONSTRAINT namespace_memberships_principal_kind_check
        CHECK (principal_kind IN ('human', 'agent', 'service')),
      CONSTRAINT namespace_memberships_role_check
        CHECK (role IN ('owner', 'admin', 'editor', 'viewer')),
      CONSTRAINT namespace_memberships_status_check
        CHECK (status IN ('active', 'revoked')),
      CONSTRAINT namespace_memberships_owner_human_check
        CHECK (role <> 'owner' OR principal_kind = 'human'),
      CONSTRAINT namespace_memberships_revocation_check
        CHECK (
          (status = 'active' AND revoked_at IS NULL)
          OR (status = 'revoked' AND revoked_at IS NOT NULL)
        )
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_namespace_memberships_principal
      ON namespace_memberships(namespace_id, principal_kind, principal_id);
    CREATE INDEX IF NOT EXISTS idx_namespace_memberships_active_principal
      ON namespace_memberships(principal_kind, principal_id, namespace_id)
      WHERE status = 'active';
    CREATE INDEX IF NOT EXISTS idx_namespace_memberships_active_namespace
      ON namespace_memberships(namespace_id, role)
      WHERE status = 'active';

    CREATE TABLE IF NOT EXISTS project_grants (
      grant_id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      namespace_id TEXT NOT NULL,
      principal_kind TEXT NOT NULL,
      principal_id TEXT NOT NULL,
      role TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      revoked_at TIMESTAMPTZ,
      CONSTRAINT project_grants_project_namespace_fk
        FOREIGN KEY (project_id, namespace_id)
        REFERENCES projects(project_id, namespace_id) ON DELETE CASCADE,
      CONSTRAINT project_grants_principal_kind_check
        CHECK (principal_kind IN ('human', 'agent', 'service')),
      CONSTRAINT project_grants_role_check
        CHECK (role IN ('admin', 'editor', 'viewer')),
      CONSTRAINT project_grants_status_check
        CHECK (status IN ('active', 'revoked')),
      CONSTRAINT project_grants_revocation_check
        CHECK (
          (status = 'active' AND revoked_at IS NULL)
          OR (status = 'revoked' AND revoked_at IS NOT NULL)
        )
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_project_grants_principal
      ON project_grants(project_id, principal_kind, principal_id);
    CREATE INDEX IF NOT EXISTS idx_project_grants_active_principal
      ON project_grants(principal_kind, principal_id, project_id)
      WHERE status = 'active';
    CREATE INDEX IF NOT EXISTS idx_project_grants_active_project
      ON project_grants(project_id, role)
      WHERE status = 'active';

    INSERT INTO namespace_memberships (
      membership_id,
      namespace_id,
      principal_kind,
      principal_id,
      role,
      status
    )
    SELECT
      'nsm_' || md5(namespace.namespace_id || ':' || namespace.owner_user_id),
      namespace.namespace_id,
      'human',
      namespace.owner_user_id,
      'owner',
      'active'
    FROM namespaces AS namespace
    INNER JOIN users AS owner_user ON owner_user.id = namespace.owner_user_id
    WHERE namespace.kind = 'personal'
      AND namespace.owner_user_id IS NOT NULL
    ON CONFLICT (namespace_id, principal_kind, principal_id) DO NOTHING;
  `);

  // ── Schema v70: expiring grants and recipient-bound invitations ──
  await sql.unsafe(`
    ALTER TABLE project_grants
      ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;

    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'project_grants_expiry_check'
          AND conrelid = 'project_grants'::regclass
      ) THEN
        ALTER TABLE project_grants
          ADD CONSTRAINT project_grants_expiry_check
          CHECK (expires_at IS NULL OR expires_at > created_at);
      END IF;
    END $$;

    CREATE TABLE IF NOT EXISTS collaboration_invitations (
      invitation_id TEXT PRIMARY KEY,
      namespace_id TEXT NOT NULL REFERENCES namespaces(namespace_id) ON DELETE RESTRICT,
      project_id TEXT,
      recipient_user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
      recipient_email TEXT,
      role TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'pending',
      created_by_principal_kind TEXT NOT NULL,
      created_by_principal_id TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL,
      accepted_at TIMESTAMPTZ,
      accepted_by_user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
      revoked_at TIMESTAMPTZ,
      expired_at TIMESTAMPTZ,
      CONSTRAINT collaboration_invitations_project_namespace_fk
        FOREIGN KEY (project_id, namespace_id)
        REFERENCES projects(project_id, namespace_id) ON DELETE CASCADE,
      CONSTRAINT collaboration_invitations_recipient_check
        CHECK (recipient_user_id IS NOT NULL OR recipient_email IS NOT NULL),
      CONSTRAINT collaboration_invitations_email_check
        CHECK (
          recipient_email IS NULL
          OR (recipient_email = lower(btrim(recipient_email)) AND length(recipient_email) > 0)
        ),
      CONSTRAINT collaboration_invitations_principal_kind_check
        CHECK (created_by_principal_kind IN ('human', 'agent', 'service')),
      CONSTRAINT collaboration_invitations_role_check
        CHECK (role IN ('admin', 'editor', 'viewer')),
      CONSTRAINT collaboration_invitations_status_check
        CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
      CONSTRAINT collaboration_invitations_expiry_check
        CHECK (expires_at > created_at),
      CONSTRAINT collaboration_invitations_recipient_acceptance_check
        CHECK (
          recipient_user_id IS NULL
          OR accepted_by_user_id IS NULL
          OR recipient_user_id = accepted_by_user_id
        ),
      CONSTRAINT collaboration_invitations_lifecycle_check
        CHECK (
          (status = 'pending' AND accepted_at IS NULL AND accepted_by_user_id IS NULL
            AND revoked_at IS NULL AND expired_at IS NULL)
          OR (status = 'accepted' AND accepted_at IS NOT NULL AND accepted_by_user_id IS NOT NULL
            AND revoked_at IS NULL AND expired_at IS NULL)
          OR (status = 'revoked' AND accepted_at IS NULL AND accepted_by_user_id IS NULL
            AND revoked_at IS NOT NULL AND expired_at IS NULL)
          OR (status = 'expired' AND accepted_at IS NULL AND accepted_by_user_id IS NULL
            AND revoked_at IS NULL AND expired_at IS NOT NULL)
        )
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_collaboration_invitations_pending_user
      ON collaboration_invitations(
        namespace_id,
        COALESCE(project_id, ''),
        recipient_user_id
      )
      WHERE status = 'pending' AND recipient_user_id IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS uq_collaboration_invitations_pending_email
      ON collaboration_invitations(
        namespace_id,
        COALESCE(project_id, ''),
        recipient_email
      )
      WHERE status = 'pending' AND recipient_email IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_collaboration_invitations_pending_user
      ON collaboration_invitations(recipient_user_id, expires_at)
      WHERE status = 'pending' AND recipient_user_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_collaboration_invitations_pending_email
      ON collaboration_invitations(recipient_email, expires_at)
      WHERE status = 'pending' AND recipient_email IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_collaboration_invitations_pending_target
      ON collaboration_invitations(namespace_id, project_id, expires_at)
      WHERE status = 'pending';
  `);

  // ── Schema v71: explicit fail-closed project visibility ──
  await sql.unsafe(`
    ALTER TABLE projects
      ADD COLUMN IF NOT EXISTS visibility TEXT;

    -- Every pre-v71 project is private. Legacy ownership, owner-null rows, and
    -- the shared bootstrap namespace are provenance, never publication intent.
    UPDATE projects
      SET visibility = 'private'
      WHERE visibility IS NULL;

    ALTER TABLE projects
      ALTER COLUMN visibility SET DEFAULT 'private',
      ALTER COLUMN visibility SET NOT NULL;

    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'projects_visibility_check'
          AND conrelid = 'projects'::regclass
      ) THEN
        ALTER TABLE projects
          ADD CONSTRAINT projects_visibility_check
          CHECK (visibility IN ('private', 'unlisted', 'public'));
      END IF;
    END $$;

    CREATE INDEX IF NOT EXISTS idx_projects_visibility_created
      ON projects(visibility, created_at);
  `);

  // ── Schema v72: transactional project visibility audit evidence ──
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS project_visibility_events (
      event_id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      namespace_id TEXT NOT NULL,
      from_visibility TEXT NOT NULL,
      to_visibility TEXT NOT NULL,
      actor_kind TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      publication_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT project_visibility_events_project_namespace_fk
        FOREIGN KEY (project_id, namespace_id)
        REFERENCES projects(project_id, namespace_id) ON DELETE CASCADE,
      CONSTRAINT project_visibility_events_from_check
        CHECK (from_visibility IN ('private', 'unlisted', 'public')),
      CONSTRAINT project_visibility_events_to_check
        CHECK (to_visibility IN ('private', 'unlisted', 'public')),
      CONSTRAINT project_visibility_events_actor_kind_check
        CHECK (actor_kind IN ('human', 'agent', 'service', 'local')),
      CONSTRAINT project_visibility_events_public_confirmation_check
        CHECK (to_visibility <> 'public' OR publication_confirmed = TRUE),
      CONSTRAINT project_visibility_events_transition_check
        CHECK (from_visibility <> to_visibility)
    );
    CREATE INDEX IF NOT EXISTS idx_project_visibility_events_project_created
      ON project_visibility_events(project_id, created_at, event_id);
  `);

  await ensureSourceTextRevisionsSchema(sql);
  await ensurePullRequestsSchema(sql);

  // Schema v73: immutable application receipts for exact workspace downloads.
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS workspace_deliveries (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      workspace_id TEXT NOT NULL,
      target_id TEXT NOT NULL,
      commit_digest TEXT NOT NULL,
      idempotency_key TEXT NOT NULL,
      request_digest TEXT NOT NULL,
      adapter TEXT NOT NULL CHECK (adapter = 't3x.download/v1'),
      format TEXT NOT NULL CHECK (format IN ('json', 'yaml')),
      artifact_digest TEXT,
      status TEXT NOT NULL CHECK (status IN ('prepared', 'failed')),
      error_code TEXT,
      retry_of TEXT REFERENCES workspace_deliveries(id),
      attempt INTEGER NOT NULL CHECK (attempt >= 1),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK ((status = 'prepared' AND artifact_digest IS NOT NULL AND error_code IS NULL)
        OR (status = 'failed' AND artifact_digest IS NULL AND error_code IS NOT NULL))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS workspace_deliveries_idempotency
      ON workspace_deliveries(project_id, workspace_id, idempotency_key);
    CREATE INDEX IF NOT EXISTS workspace_deliveries_history
      ON workspace_deliveries(project_id, workspace_id, created_at);
  `);

  await ensurePortableDeliverySchema(sql);

  // Versioned author sidecars: payload stays separate from protocol State.
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS state_presentations (
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE RESTRICT,
      commit_digest TEXT NOT NULL,
      presentation_digest TEXT NOT NULL,
      document JSONB NOT NULL,
      created_by TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (project_id, commit_digest)
    );
  `);

  await ensureMachineWorkflowSchema(sql);

  // Studio candidates retain exact references, never private manifest/resource copies.
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS schema_studio_candidates (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      source_project_id TEXT,
      canonical_name TEXT NOT NULL,
      version TEXT NOT NULL,
      artifact_version_id TEXT NOT NULL,
      artifact_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (project_id, artifact_version_id, artifact_hash)
    );
    CREATE INDEX IF NOT EXISTS schema_studio_candidates_project
      ON schema_studio_candidates(project_id, created_at, id);
  `);

  // Public releases retain namespace ownership independently of their source repository.
  // Existing project-owned/private releases are deliberately not made public.
  await sql.unsafe(`
    ALTER TABLE yschema_artifacts ADD COLUMN IF NOT EXISTS publisher_namespace_id TEXT
      REFERENCES namespaces(namespace_id) ON DELETE RESTRICT;
  `);

  // v76 reserves addresses; v77 releases linked claims on permanent deletion.
  // Abnormal names and unattributed legacy claims stay untouched.
  await ensureRepositoryPaths(sql as postgres.TransactionSql);

  // Schema v81 replaces browser-shaped API keys with independently revocable Sessions.
  // Revoking legacy browser credentials forces a one-time login without touching real API keys.
  if ((rows[0]?.version ?? 0) < 81) {
    await sql.unsafe(`
      UPDATE api_keys
      SET revoked_at = NOW()
      WHERE revoked_at IS NULL AND name LIKE 'session:%'
    `);
  }

  // Schema v82 makes api_keys the compatibility-backed Credential store.
  // Browser Sessions remain isolated in sessions and never use these rows.
  if ((rows[0]?.version ?? 0) < 82) {
    await sql.unsafe(`
      ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS credential_kind TEXT NOT NULL DEFAULT 'api_key';
      ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS namespace_id TEXT
        REFERENCES namespaces(namespace_id) ON DELETE CASCADE;
      ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS delegator_user_id TEXT;
      ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
      ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS revocation_reason TEXT;

      UPDATE api_keys
      SET credential_kind = principal_kind
      WHERE credential_kind = 'api_key' AND principal_kind IN ('agent', 'service');

      UPDATE api_keys
      SET delegator_user_id = user_id
      WHERE principal_kind <> 'human'
        AND delegator_user_id IS NULL
        AND user_id IS NOT NULL;

      UPDATE api_keys
      SET revoked_at = COALESCE(revoked_at, NOW()),
          revocation_reason = COALESCE(
            revocation_reason,
            'migration: machine credential missing project scope'
          )
      WHERE principal_kind <> 'human' AND project_id IS NULL;

      DO $$
      BEGIN
        ALTER TABLE api_keys
          ADD CONSTRAINT api_keys_credential_kind_check
          CHECK (credential_kind IN ('api_key', 'pat', 'mcp', 'agent', 'service'));
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
      DO $$
      BEGIN
        ALTER TABLE api_keys
          ADD CONSTRAINT api_keys_resource_scope_check
          CHECK (project_id IS NULL OR namespace_id IS NULL);
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
      DO $$
      BEGIN
        ALTER TABLE api_keys
          ADD CONSTRAINT api_keys_machine_project_scope_check
          CHECK (principal_kind = 'human' OR project_id IS NOT NULL OR revoked_at IS NOT NULL);
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
      DO $$
      BEGIN
        ALTER TABLE api_keys
          ADD CONSTRAINT api_keys_expiry_check
          CHECK (expires_at IS NULL OR expires_at > created_at);
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;

      CREATE INDEX IF NOT EXISTS idx_api_keys_namespace ON api_keys(namespace_id);
      CREATE INDEX IF NOT EXISTS idx_api_keys_active_expiry ON api_keys(expires_at)
        WHERE revoked_at IS NULL;
    `);
  }

  // Schema v80: principal-private Workspaces. Legacy rows remain explicitly
  // unowned for AUTH_DISABLED recovery; authenticated access fails closed.
  await sql.unsafe(`
    ALTER TABLE drafts ADD COLUMN IF NOT EXISTS owner_principal_kind TEXT;
    ALTER TABLE drafts ADD COLUMN IF NOT EXISTS owner_principal_id TEXT;

    ALTER TABLE drafts DROP CONSTRAINT IF EXISTS drafts_owner_pair_check;
    ALTER TABLE drafts ADD CONSTRAINT drafts_owner_pair_check CHECK (
      (owner_principal_kind IS NULL) = (owner_principal_id IS NULL)
    );
    ALTER TABLE drafts DROP CONSTRAINT IF EXISTS drafts_owner_kind_check;
    ALTER TABLE drafts ADD CONSTRAINT drafts_owner_kind_check CHECK (
      owner_principal_kind IS NULL OR owner_principal_kind IN ('human', 'agent', 'service')
    );

    DROP INDEX IF EXISTS idx_drafts_open_workspace_branch;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_drafts_open_workspace_branch_owner
      ON drafts(project_id, target_branch, owner_principal_kind, owner_principal_id)
      WHERE workspace_id IS NOT NULL
        AND owner_principal_kind IS NOT NULL
        AND owner_principal_id IS NOT NULL
        AND status <> 'abandoned'
        AND COALESCE(workspace_state_json->>'status', 'draft') <> 'committed';
    CREATE INDEX IF NOT EXISTS idx_drafts_workspace_owner
      ON drafts(project_id, owner_principal_kind, owner_principal_id, updated_at DESC)
      WHERE workspace_id IS NOT NULL;

    -- Workspace realtime notifications carry only the minimum routing label
    -- needed by the WebSocket relay. The relay removes events whose owner does
    -- not match the authenticated subscription principal.
    CREATE OR REPLACE FUNCTION t3x_trg_draft_changed() RETURNS TRIGGER AS $$
    BEGIN
      IF NEW.updated_at IS DISTINCT FROM OLD.updated_at THEN
        PERFORM t3x_emit_event(
          'draft.changed',
          NEW.project_id,
          NULL,
          jsonb_build_object(
            'draft_id', NEW.id,
            'workspace_id', NEW.workspace_id,
            'revision', NEW.revision,
            'owner_principal_kind', NEW.owner_principal_kind,
            'owner_principal_id', NEW.owner_principal_id
          )
        );
      END IF;
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;
  `);

  // Schema v83: canonical human identifiers and account ownership integrity.
  // Abort instead of guessing when legacy case-folding would merge two users.
  await sql.unsafe(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM users
        WHERE email IS NOT NULL AND btrim(email) <> ''
        GROUP BY lower(btrim(email)) HAVING count(*) > 1
      ) THEN
        RAISE EXCEPTION 'canonical email collision requires operator resolution';
      END IF;
      IF EXISTS (
        SELECT 1 FROM users
        WHERE username IS NOT NULL AND btrim(username) <> ''
        GROUP BY lower(btrim(username)) HAVING count(*) > 1
      ) THEN
        RAISE EXCEPTION 'canonical username collision requires operator resolution';
      END IF;
    END $$;

    UPDATE users SET email = NULL WHERE email IS NOT NULL AND btrim(email) = '';
    UPDATE users SET username = NULL WHERE username IS NOT NULL AND btrim(username) = '';
    UPDATE users SET email = lower(btrim(email)) WHERE email IS NOT NULL;
    UPDATE users SET username = lower(btrim(username)) WHERE username IS NOT NULL;

    DROP INDEX IF EXISTS idx_users_email;
    DROP INDEX IF EXISTS idx_users_username;
    CREATE UNIQUE INDEX idx_users_email ON users(email) WHERE email IS NOT NULL;
    CREATE UNIQUE INDEX idx_users_username ON users(username) WHERE username IS NOT NULL;

    ALTER TABLE users DROP CONSTRAINT IF EXISTS users_email_canonical_check;
    ALTER TABLE users ADD CONSTRAINT users_email_canonical_check CHECK (
      email IS NULL OR (email = lower(btrim(email)) AND length(email) > 0)
    );
    ALTER TABLE users DROP CONSTRAINT IF EXISTS users_username_canonical_check;
    ALTER TABLE users ADD CONSTRAINT users_username_canonical_check CHECK (
      username IS NULL OR (username = lower(btrim(username)) AND length(username) > 0)
    );

    DO $$
    BEGIN
      ALTER TABLE accounts ADD CONSTRAINT accounts_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);

  await sql.unsafe(REPOSITORY_OBJECT_ADDRESSES_SQL);

  await recordSchemaVersion(sql, version);
  return true;
}

async function ensurePortableDeliverySchema(sql: postgres.Sql): Promise<void> {
  // Schema v84: the same immutable receipt can describe a portable State + Schema bundle.
  await sql.unsafe(`
    ALTER TABLE workspace_deliveries
      DROP CONSTRAINT IF EXISTS workspace_deliveries_adapter_check,
      DROP CONSTRAINT IF EXISTS workspace_deliveries_format_check;
    ALTER TABLE workspace_deliveries
      ADD CONSTRAINT workspace_deliveries_adapter_check
        CHECK (adapter IN ('t3x.download/v1', 't3x.portable/v1')),
      ADD CONSTRAINT workspace_deliveries_format_check
        CHECK (format IN ('json', 'yaml', 'bundle'));
  `);

  // Schema v85: append-only desired/actual history for fixed portable artifact deployment.
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS workspace_deployments (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      workspace_id TEXT NOT NULL,
      environment TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('deploy', 'rollback')),
      delivery_id TEXT NOT NULL REFERENCES workspace_deliveries(id) ON DELETE RESTRICT,
      artifact_digest TEXT NOT NULL,
      previous_artifact_digest TEXT,
      idempotency_key TEXT NOT NULL,
      request_digest TEXT NOT NULL,
      adapter TEXT NOT NULL CHECK (adapter = 't3x.fixed-slot/v1'),
      desired_artifact_digest TEXT NOT NULL,
      actual_artifact_digest TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK (artifact_digest = desired_artifact_digest),
      CHECK (desired_artifact_digest = actual_artifact_digest)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS workspace_deployments_idempotency
      ON workspace_deployments(project_id, workspace_id, environment, idempotency_key);
    CREATE INDEX IF NOT EXISTS workspace_deployments_history
      ON workspace_deployments(project_id, workspace_id, environment, created_at);
  `);
}

// v87–89 updates also run on the post-v83 path to preserve principal-owned drafts.
async function ensureMachineWorkflowSchema(sql: postgres.Sql): Promise<void> {
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS repository_run_requests (
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      actor_id TEXT NOT NULL,
      request_id TEXT NOT NULL,
      commit_digest TEXT NOT NULL,
      configuration_digest TEXT NOT NULL,
      run_id TEXT NOT NULL,
      PRIMARY KEY (project_id, actor_id, request_id)
    );

    CREATE TABLE IF NOT EXISTS source_ingestion_receipts (
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      actor_id TEXT NOT NULL,
      request_id TEXT NOT NULL,
      request_digest TEXT NOT NULL,
      result JSONB NOT NULL,
      PRIMARY KEY (project_id, actor_id, request_id)
    );

    ALTER TABLE state_presentations ADD COLUMN IF NOT EXISTS revision_parent_digest TEXT;
  `);
}

async function recordSchemaVersion(
  sql: postgres.Sql,
  previousVersion: number | undefined
): Promise<void> {
  await sql.unsafe(MCP_AUTHORIZATION_CODES_SQL);
  // v90. Legacy credentials do not acquire repository delegation.
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS repository_agent_delegations (
      key_id TEXT PRIMARY KEY REFERENCES api_keys(id) ON DELETE CASCADE,
      client_id TEXT NOT NULL,
      branch TEXT NOT NULL,
      branch_only BOOLEAN NOT NULL,
      mode TEXT NOT NULL CHECK (mode IN ('read','prepare','commit'))
    );
  `);
  if (previousVersion === undefined || previousVersion < 91)
    await ensureMcpAuthorizationAttempts(sql);
  if (previousVersion === undefined || previousVersion < 92) {
    // Source membership is iteration-specific. Preserve chats already known to this Workspace
    // even when a completed iteration has removed them from the current source bundle.
    await sql.unsafe(`
      CREATE TABLE IF NOT EXISTS workspace_chat_threads (
        draft_id TEXT NOT NULL REFERENCES drafts(id) ON DELETE CASCADE,
        conversation_id TEXT NOT NULL REFERENCES conversations(conversation_id) ON DELETE CASCADE,
        archived BOOLEAN NOT NULL DEFAULT FALSE,
        PRIMARY KEY(draft_id, conversation_id)
      );
      CREATE INDEX IF NOT EXISTS idx_workspace_chat_conversation ON workspace_chat_threads(conversation_id);
      INSERT INTO workspace_chat_threads(draft_id, conversation_id)
      SELECT d.id, c.conversation_id FROM drafts d
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d.workspace_state_json->'sourceBundle') = 'array'
        THEN d.workspace_state_json->'sourceBundle' ELSE '[]'::jsonb END) AS source
      JOIN conversations c ON c.conversation_id = source->>'conversationId'
      WHERE d.workspace_id IS NOT NULL AND d.project_id = c.project_id AND source->>'type' = 'chat'
      ON CONFLICT DO NOTHING;
      CREATE OR REPLACE FUNCTION pg_temp.chat_workspace_id(metadata text) RETURNS text
        LANGUAGE plpgsql IMMUTABLE STRICT AS $fn$
        BEGIN RETURN metadata::jsonb->>'workspace_id';
        EXCEPTION WHEN data_exception THEN RETURN NULL;
        END $fn$;
      INSERT INTO workspace_chat_threads(draft_id, conversation_id)
      SELECT d.id, c.conversation_id FROM conversations c JOIN drafts d
        ON d.project_id = c.project_id AND d.workspace_id = pg_temp.chat_workspace_id(c.metadata_json)
      ON CONFLICT DO NOTHING;
    `);
  }
  if (previousVersion === undefined || previousVersion < 93) {
    await sql.unsafe(`
      CREATE TABLE IF NOT EXISTS content_snapshots (
        snapshot_id TEXT PRIMARY KEY,
        namespace_id TEXT NOT NULL REFERENCES namespaces(namespace_id) ON DELETE RESTRICT,
        source_project_id TEXT NOT NULL,
        commit_digest TEXT NOT NULL,
        state_digest TEXT NOT NULL,
        preview_digest TEXT NOT NULL,
        show_source BOOLEAN NOT NULL,
        title TEXT NOT NULL, summary TEXT NOT NULL, tags JSONB NOT NULL,
        body_format TEXT NOT NULL, body JSONB NOT NULL, body_hash TEXT NOT NULL,
        schema_status TEXT NOT NULL CHECK (schema_status IN ('bound','unbound','unknown')),
        schema_hash TEXT, schema_release JSONB,
        published_at TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(), published_by TEXT NOT NULL,
        withdrawn_at TIMESTAMPTZ(3), withdrawn_by TEXT,
        CONSTRAINT content_snapshot_confirmation UNIQUE(namespace_id, source_project_id, preview_digest),
        CONSTRAINT content_snapshot_withdrawal_audit CHECK ((withdrawn_at IS NULL) = (withdrawn_by IS NULL))
      );
      CREATE INDEX IF NOT EXISTS idx_content_snapshots_page
        ON content_snapshots(published_at,snapshot_id) WHERE withdrawn_at IS NULL;
      CREATE INDEX IF NOT EXISTS idx_content_snapshots_space ON content_snapshots(namespace_id,published_at,snapshot_id);
      CREATE INDEX IF NOT EXISTS idx_content_snapshots_source
        ON content_snapshots(source_project_id,published_at,snapshot_id) WHERE show_source AND withdrawn_at IS NULL;
    `);
  }
  // v94. Workspaces are temporary, so commits keep these rows after a Workspace is deleted.
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS change_sources (
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      workspace_id TEXT NOT NULL,
      action_id TEXT NOT NULL,
      quote TEXT NOT NULL,
      url TEXT,
      created_at TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
      confirmed_by TEXT,
      confirmed_at TIMESTAMPTZ(3),
      PRIMARY KEY (project_id, workspace_id, action_id),
      CONSTRAINT change_sources_confirmation CHECK ((confirmed_at IS NULL) = (confirmed_by IS NULL))
    );
  `);
  // v95. Original files, so a quote can point to a page. T3X keeps the text around the quote only.
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS material_files (
      material_id TEXT PRIMARY KEY REFERENCES materials(id) ON DELETE CASCADE,
      sha256 TEXT NOT NULL,
      byte_length INTEGER NOT NULL,
      bytes BYTEA NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE change_sources ADD COLUMN IF NOT EXISTS material_id TEXT;
    ALTER TABLE change_sources ADD COLUMN IF NOT EXISTS page INTEGER;
    ALTER TABLE change_sources ADD COLUMN IF NOT EXISTS quote_check TEXT;
    ALTER TABLE change_sources ADD COLUMN IF NOT EXISTS text_before TEXT;
    ALTER TABLE change_sources ADD COLUMN IF NOT EXISTS text_after TEXT;
    ALTER TABLE change_sources DROP CONSTRAINT IF EXISTS change_sources_file;
    ALTER TABLE change_sources ADD CONSTRAINT change_sources_file CHECK (
      (material_id IS NULL) = (quote_check IS NULL)
      AND (material_id IS NOT NULL OR page IS NULL)
      AND (quote_check IS NULL OR quote_check IN ('found', 'unreadable'))
      AND (page IS NULL OR page > 0)
      AND (quote_check IS NOT DISTINCT FROM 'found' OR (text_before IS NULL AND text_after IS NULL))
    );
  `);
  // v96. One row for each connected app and UTC day, so requests can be shown without a log.
  // An AI call outside a project is counted too, so token_usage no longer needs a project.
  await sql.unsafe(`
    ALTER TABLE token_usage ALTER COLUMN project_id DROP NOT NULL;
    CREATE TABLE IF NOT EXISTS connected_app_requests (
      key_id TEXT NOT NULL,
      day DATE NOT NULL,
      user_id TEXT,
      project_id TEXT REFERENCES projects(project_id) ON DELETE SET NULL,
      requests INTEGER NOT NULL,
      PRIMARY KEY (key_id, day)
    );
    CREATE INDEX IF NOT EXISTS idx_connected_app_requests_user
      ON connected_app_requests(user_id, day);
  `);
  // v97. One app connection can reach several projects. Its own key names no project and holds no
  // project grant. Each project it reaches has a separate key that points back to it.
  await sql.unsafe(`
    ALTER TABLE repository_agent_delegations ADD COLUMN IF NOT EXISTS connection_id TEXT
      REFERENCES api_keys(id) ON DELETE CASCADE;
    ALTER TABLE repository_agent_delegations ADD COLUMN IF NOT EXISTS all_projects BOOLEAN NOT NULL DEFAULT FALSE;
    CREATE INDEX IF NOT EXISTS idx_agent_delegations_connection
      ON repository_agent_delegations(connection_id) WHERE connection_id IS NOT NULL;
    ALTER TABLE api_keys DROP CONSTRAINT IF EXISTS api_keys_machine_project_scope_check;
    ALTER TABLE api_keys ADD CONSTRAINT api_keys_machine_project_scope_check CHECK (
      principal_kind = 'human' OR project_id IS NOT NULL OR revoked_at IS NOT NULL
      OR (principal_kind = 'agent' AND starts_with(id, 'ak_con_'))
    );
  `);
  // v98. A public project shares its introduction only, until its owner agrees to share its values.
  await sql.unsafe(`
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS public_reading TEXT NOT NULL DEFAULT 'introduction';
    ALTER TABLE projects DROP CONSTRAINT IF EXISTS projects_public_reading_check;
    ALTER TABLE projects ADD CONSTRAINT projects_public_reading_check CHECK (
      public_reading = 'introduction' OR (public_reading = 'values' AND visibility = 'public')
    );
    ALTER TABLE project_visibility_events ADD COLUMN IF NOT EXISTS public_reading TEXT;
    ALTER TABLE project_visibility_events
      DROP CONSTRAINT IF EXISTS project_visibility_events_transition_check;
    ALTER TABLE project_visibility_events
      ADD CONSTRAINT project_visibility_events_transition_check CHECK (
        from_visibility <> to_visibility
        OR (to_visibility = 'public' AND public_reading IS NOT NULL)
      );
  `);
  // v99. Every way to sign in uses the same Session record.
  await sql.unsafe(`
    ALTER TABLE sessions DROP CONSTRAINT IF EXISTS sessions_auth_method_check;
    ALTER TABLE sessions ADD CONSTRAINT sessions_auth_method_check CHECK (
      auth_method IN ('local_password', 'email', 'google', 'github')
    );
  `);
  // v100. An app writes by default, but a person approves unless the project lets apps approve.
  // Projects where an app can approve today keep that. This part runs once, with the new column.
  await sql.unsafe(`
    ALTER TABLE repository_agent_delegations
      ADD COLUMN IF NOT EXISTS schema_write BOOLEAN NOT NULL DEFAULT TRUE;
    DO $$ BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'projects'
          AND column_name = 'apps_may_approve'
      ) THEN
        ALTER TABLE projects ADD COLUMN apps_may_approve BOOLEAN NOT NULL DEFAULT FALSE;
        UPDATE projects SET apps_may_approve = TRUE WHERE project_id IN (
          SELECT project_id FROM api_keys
          WHERE principal_kind = 'agent' AND project_id IS NOT NULL AND revoked_at IS NULL
            AND (expires_at IS NULL OR expires_at > NOW())
            AND transition_scopes ?| ARRAY['transition:decide:accept', 'transition:decide:override']
        );
      END IF;
    END $$;
  `);
  // v101. What a project was copied from, and the commit that holds that exact version.
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS project_origins (
      project_id TEXT PRIMARY KEY REFERENCES projects(project_id) ON DELETE CASCADE,
      source_kind TEXT NOT NULL CHECK (source_kind IN ('template', 'project')),
      source_name TEXT NOT NULL,
      source_version TEXT NOT NULL,
      source_title TEXT NOT NULL,
      source_hash TEXT NOT NULL,
      with_content BOOLEAN NOT NULL,
      checkpoint_commit TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  // v102. A project can show its own logo. The project's icon names the picture by its SHA-256.
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS project_logos (
      project_id TEXT PRIMARY KEY REFERENCES projects(project_id) ON DELETE CASCADE,
      sha256 TEXT NOT NULL,
      media_type TEXT NOT NULL CHECK (media_type IN ('image/png', 'image/jpeg', 'image/webp')),
      byte_length INTEGER NOT NULL,
      bytes BYTEA NOT NULL
    );
  `);
  // v103. The version of a branch each person last saw, so State can list what changed since.
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS last_seen_versions (
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      person_id TEXT NOT NULL,
      ref_name TEXT NOT NULL,
      commit_digest TEXT NOT NULL,
      seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (project_id, person_id, ref_name)
    );
  `);
  // v104. A project's page design: the one in use, and the one waiting for a person.
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS page_designs (
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      status TEXT NOT NULL CHECK (status IN ('proposed', 'approved')),
      digest TEXT NOT NULL,
      source TEXT NOT NULL,
      created_by TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      approved_by TEXT,
      approved_at TIMESTAMPTZ,
      PRIMARY KEY (project_id, status),
      CHECK ((status = 'approved') = (approved_by IS NOT NULL AND approved_at IS NOT NULL))
    );
  `);
  // v105. What people like in Discover: a public project, or a T3X template by its name.
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS explore_likes (
      person_id TEXT NOT NULL,
      project_id TEXT REFERENCES projects(project_id) ON DELETE CASCADE,
      template_name TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT explore_likes_one_target CHECK ((project_id IS NULL) <> (template_name IS NULL)),
      CONSTRAINT explore_likes_project_once UNIQUE (project_id, person_id),
      CONSTRAINT explore_likes_template_once UNIQUE (template_name, person_id)
    );
  `);
  // v106. A conversation belongs to the person who started it. Only they can read it, until they
  // share it with the project.
  // Older ones get an owner only where the records leave one possible person. This runs once.
  await sql.unsafe(`
    CREATE OR REPLACE FUNCTION pg_temp.conversation_workspace_id(metadata text) RETURNS text
      LANGUAGE plpgsql IMMUTABLE STRICT AS $fn$
      BEGIN RETURN metadata::jsonb->>'workspace_id';
      EXCEPTION WHEN data_exception THEN RETURN NULL;
      END $fn$;
    DO $$ BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'conversations'
          AND column_name = 'owner_principal_id'
      ) THEN
        ALTER TABLE conversations ADD COLUMN owner_principal_kind TEXT;
        ALTER TABLE conversations ADD COLUMN owner_principal_id TEXT;
        ALTER TABLE conversations ADD COLUMN visibility TEXT NOT NULL DEFAULT 'private'
          CONSTRAINT conversations_visibility CHECK (visibility IN ('project', 'private'));
        -- The owner of the draft it was started in.
        UPDATE conversations c SET owner_principal_kind = d.kind, owner_principal_id = d.id
        FROM (
          SELECT project_id, workspace_id, MIN(owner_principal_kind) AS kind,
            MIN(owner_principal_id) AS id
          FROM drafts WHERE workspace_id IS NOT NULL
          GROUP BY project_id, workspace_id
          HAVING COUNT(DISTINCT (owner_principal_kind, owner_principal_id)) = 1
            AND COUNT(owner_principal_id) = COUNT(*)
        ) d
        WHERE d.project_id = c.project_id
          AND d.workspace_id = pg_temp.conversation_workspace_id(c.metadata_json);
        -- It names no draft: the owner of every draft that uses it, when that is one person.
        UPDATE conversations c SET owner_principal_kind = d.kind, owner_principal_id = d.id
        FROM (
          SELECT t.conversation_id, MIN(owner_principal_kind) AS kind,
            MIN(owner_principal_id) AS id
          FROM workspace_chat_threads t JOIN drafts ON drafts.id = t.draft_id
          GROUP BY t.conversation_id
          HAVING COUNT(DISTINCT (owner_principal_kind, owner_principal_id)) = 1
            AND COUNT(owner_principal_id) = COUNT(*)
        ) d
        WHERE d.conversation_id = c.conversation_id AND c.owner_principal_id IS NULL
          AND pg_temp.conversation_workspace_id(c.metadata_json) IS NULL;
        -- The only person who ever had access to the project.
        UPDATE conversations c SET owner_principal_kind = 'human', owner_principal_id = p.id
        FROM (
          SELECT project_id, MIN(principal_id) AS id FROM (
            SELECT projects.project_id, m.principal_id FROM projects
            JOIN namespace_memberships m ON m.namespace_id = projects.namespace_id
            WHERE m.principal_kind = 'human'
            UNION
            SELECT project_id, principal_id FROM project_grants WHERE principal_kind = 'human'
          ) people
          GROUP BY project_id HAVING COUNT(*) = 1
        ) p
        WHERE p.project_id = c.project_id AND c.owner_principal_id IS NULL;
      END IF;
    END $$;
  `);
  // v107. A project can come in from a file. It keeps its versions, and gets new ids of its own.
  await sql.unsafe(`
    ALTER TABLE transition_decision_ledger ADD COLUMN IF NOT EXISTS imported_as TEXT;
    -- Two projects can hold the same Decision, because both came from one file.
    DO $$ BEGIN
      IF (
        SELECT cardinality(conkey) FROM pg_constraint
        WHERE conrelid = 'transition_decision_ledger'::regclass AND contype = 'p'
      ) = 1 THEN
        ALTER TABLE transition_decision_ledger DROP CONSTRAINT transition_decision_ledger_pkey;
        ALTER TABLE transition_decision_ledger ADD PRIMARY KEY (project_id, decision_digest);
      END IF;
    END $$;
    CREATE TABLE IF NOT EXISTS project_import_ids (
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      source_id TEXT NOT NULL,
      local_id TEXT NOT NULL,
      PRIMARY KEY (project_id, kind, source_id)
    );
  `);
  // v108. Moves of files in a document stored as trees, so that a file keeps its history.
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS draft_moves (
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      workspace_id TEXT NOT NULL,
      action_id TEXT NOT NULL,
      moves JSONB NOT NULL,
      PRIMARY KEY (project_id, workspace_id, action_id)
    );
  `);
  // v109. When a person deleted their account, and when nothing personal was left of it.
  await sql.unsafe(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ(3);
    ALTER TABLE users ADD COLUMN IF NOT EXISTS erased_at TIMESTAMPTZ(3);
    CREATE INDEX IF NOT EXISTS idx_users_closed ON users(closed_at)
      WHERE closed_at IS NOT NULL AND erased_at IS NULL;
  `);
  // v110. The order in which people wrote the names in a project, for reading only.
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS project_field_orders (
      project_id TEXT PRIMARY KEY REFERENCES projects(project_id) ON DELETE CASCADE,
      field_order JSONB NOT NULL CHECK (jsonb_typeof(field_order) = 'array')
    );
  `);
  // v111. Issues of a project, and what happened to each of them.
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS project_issues (
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      number INTEGER NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open'
        CONSTRAINT project_issues_status_valid CHECK (status IN ('open', 'closed')),
      about JSONB,
      author_id TEXT NOT NULL,
      created_at TIMESTAMPTZ(3) NOT NULL,
      updated_at TIMESTAMPTZ(3) NOT NULL,
      PRIMARY KEY (project_id, number)
    );
    CREATE TABLE IF NOT EXISTS project_issue_events (
      event_id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      number INTEGER NOT NULL,
      kind TEXT NOT NULL
        CONSTRAINT project_issue_events_kind_valid CHECK (kind IN ('answer', 'closed', 'reopened')),
      body TEXT NOT NULL DEFAULT '',
      pull_request_number INTEGER,
      actor_id TEXT NOT NULL,
      created_at TIMESTAMPTZ(3) NOT NULL,
      FOREIGN KEY (project_id, number) REFERENCES project_issues(project_id, number) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_project_issue_events
      ON project_issue_events(project_id, number, created_at);
  `);
  // v112. A person can offer a repository to somebody else. When they accept, it moves together
  // with its guests, invitations and visibility history.
  await sql.unsafe(`
    ALTER TABLE collaboration_invitations
      DROP CONSTRAINT IF EXISTS collaboration_invitations_role_check;
    ALTER TABLE collaboration_invitations
      ADD CONSTRAINT collaboration_invitations_role_check CHECK (
        role IN ('admin', 'editor', 'viewer')
        OR (role = 'owner' AND project_id IS NOT NULL AND recipient_user_id IS NOT NULL)
      );
    DO $$ DECLARE part TEXT; BEGIN
      FOREACH part IN ARRAY
        ARRAY['project_grants', 'collaboration_invitations', 'project_visibility_events']
      LOOP
        IF EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conrelid = part::regclass AND conname = part || '_project_namespace_fk'
            AND confupdtype <> 'c'
        ) THEN
          EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', part, part || '_project_namespace_fk');
          EXECUTE format(
            'ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (project_id, namespace_id)
              REFERENCES projects(project_id, namespace_id) ON UPDATE CASCADE ON DELETE CASCADE',
            part, part || '_project_namespace_fk'
          );
        END IF;
      END LOOP;
    END $$;
  `);
  // v113. An app connected from now on commits on its own branch and opens pull requests. Whether
  // it may also merge is up to the owner. Projects and connections from before keep their rights.
  // The older column says what the switch means for connections from before.
  await sql.unsafe(`
    ALTER TABLE repository_agent_delegations
      ADD COLUMN IF NOT EXISTS branch_work BOOLEAN NOT NULL DEFAULT FALSE;
    DO $$ BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'projects'
          AND column_name = 'apps_may_merge'
      ) THEN
        ALTER TABLE projects ADD COLUMN apps_may_merge BOOLEAN NOT NULL DEFAULT TRUE;
        UPDATE projects SET apps_may_merge = apps_may_approve;
      END IF;
    END $$;
  `);
  await sql.unsafe(`
    INSERT INTO _schema_version (singleton, version, applied_at)
    VALUES (TRUE, ${POSTGRES_SCHEMA_VERSION}, NOW())
    ON CONFLICT (singleton) DO UPDATE SET version = ${POSTGRES_SCHEMA_VERSION}, applied_at = NOW()
  `);
}

async function ensurePullRequestsSchema(sql: postgres.Sql): Promise<void> {
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS pull_requests (
      pull_request_id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE,
      number INTEGER NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      source_branch TEXT NOT NULL,
      target_branch TEXT NOT NULL,
      source_commit_hash TEXT NOT NULL,
      target_base_commit_hash TEXT NOT NULL,
      merge_draft_id TEXT REFERENCES merge_drafts(draft_id) ON DELETE SET NULL,
      merge_commit_hash TEXT,
      status TEXT NOT NULL DEFAULT 'open'
        CHECK (status IN ('draft', 'open', 'checking', 'ready', 'blocked', 'merged', 'closed')),
      author_id TEXT NOT NULL,
      author_kind TEXT NOT NULL DEFAULT 'human'
        CHECK (author_kind IN ('human', 'agent', 'service')),
      author_delegator_id TEXT,
      review_owner_id TEXT,
      linked_work TEXT,
      diff_summary JSONB NOT NULL DEFAULT '{"changed_nodes":0,"yops_operations":0,"output_impacts":0,"source_refs":0}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL,
      merged_at TIMESTAMPTZ,
      closed_at TIMESTAMPTZ,
      UNIQUE(project_id, number),
      CONSTRAINT pull_requests_merged_commit_required
        CHECK (status <> 'merged' OR merge_commit_hash IS NOT NULL)
    );
    CREATE INDEX IF NOT EXISTS idx_pull_requests_project_status
      ON pull_requests(project_id, status);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_pull_requests_active_pair
      ON pull_requests(project_id, source_branch, target_branch)
      WHERE status IN ('draft', 'open', 'checking', 'ready', 'blocked');

    CREATE TABLE IF NOT EXISTS pull_request_checks (
      check_id TEXT PRIMARY KEY,
      pull_request_id TEXT NOT NULL REFERENCES pull_requests(pull_request_id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      status TEXT NOT NULL
        CHECK (status IN ('pending', 'running', 'passed', 'warning', 'blocked', 'failed')),
      title TEXT NOT NULL,
      message TEXT,
      started_at TIMESTAMPTZ,
      completed_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS idx_pull_request_checks_pr
      ON pull_request_checks(pull_request_id);

    CREATE TABLE IF NOT EXISTS pull_request_activity (
      activity_id TEXT PRIMARY KEY,
      pull_request_id TEXT NOT NULL REFERENCES pull_requests(pull_request_id) ON DELETE CASCADE,
      actor_id TEXT NOT NULL,
      type TEXT NOT NULL,
      message TEXT NOT NULL,
      details JSONB,
      created_at TIMESTAMPTZ NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_pull_request_activity_pr
      ON pull_request_activity(pull_request_id, created_at);

    ALTER TABLE pull_requests
      ADD COLUMN IF NOT EXISTS author_kind TEXT NOT NULL DEFAULT 'human';
    ALTER TABLE pull_requests
      ADD COLUMN IF NOT EXISTS author_delegator_id TEXT;
    ALTER TABLE pull_request_activity
      ADD COLUMN IF NOT EXISTS details JSONB;
    DO $$
    BEGIN
      ALTER TABLE pull_requests
        ADD CONSTRAINT pull_requests_author_kind_valid
        CHECK (author_kind IN ('human', 'agent', 'service'));
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;
  `);
}

async function ensureSourceTextRevisionsSchema(sql: postgres.Sql): Promise<void> {
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS source_text_revisions (
      revision_id TEXT PRIMARY KEY,
      project_id TEXT REFERENCES projects(project_id) ON DELETE CASCADE,
      conversation_id TEXT REFERENCES conversations(conversation_id) ON DELETE CASCADE,
      turn_hash TEXT REFERENCES turns(turn_hash) ON DELETE CASCADE,
      turn_role TEXT NOT NULL DEFAULT 'assistant',
      action TEXT NOT NULL DEFAULT 'edit',
      start_char INTEGER NOT NULL DEFAULT 0,
      end_char INTEGER NOT NULL DEFAULT 0,
      selected_text TEXT NOT NULL DEFAULT '',
      replacement_text TEXT NOT NULL DEFAULT '',
      base_content TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL DEFAULT '',
      spans JSONB NOT NULL DEFAULT '[]'::jsonb,
      base_content_hash TEXT NOT NULL DEFAULT 'sha256:legacy',
      status TEXT NOT NULL DEFAULT 'saved',
      patch_ops JSONB,
      patch_error TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS revision_id TEXT;
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS project_id TEXT;
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS conversation_id TEXT;
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS turn_hash TEXT;
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS turn_role TEXT;
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS action TEXT;
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS start_char INTEGER;
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS end_char INTEGER;
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS selected_text TEXT;
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS replacement_text TEXT;
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS base_content TEXT;
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS content TEXT;
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS spans JSONB DEFAULT '[]'::jsonb;
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS base_content_hash TEXT;
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'saved';
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS patch_ops JSONB;
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS patch_error TEXT;
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
    ALTER TABLE source_text_revisions ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

    DO $$ BEGIN
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'source_text_revisions' AND column_name = 'base_turn_hash'
      ) THEN
        ALTER TABLE source_text_revisions ALTER COLUMN base_turn_hash DROP NOT NULL;
        UPDATE source_text_revisions
        SET turn_hash = COALESCE(turn_hash, base_turn_hash)
        WHERE turn_hash IS NULL;
      END IF;
    END $$;

    UPDATE source_text_revisions
    SET
      revision_id = COALESCE(
        revision_id,
        'str_' || substr(md5(random()::text || clock_timestamp()::text), 1, 12)
      ),
      turn_role = COALESCE(turn_role, 'assistant'),
      action = COALESCE(action, 'edit'),
      start_char = COALESCE(start_char, 0),
      end_char = COALESCE(end_char, 0),
      selected_text = COALESCE(selected_text, ''),
      replacement_text = COALESCE(replacement_text, ''),
      base_content = COALESCE(base_content, content, ''),
      content = COALESCE(content, base_content, ''),
      spans = COALESCE(spans, '[]'::jsonb),
      base_content_hash = COALESCE(base_content_hash, 'sha256:legacy'),
      status = COALESCE(status, 'saved'),
      created_at = COALESCE(created_at, NOW()),
      updated_at = COALESCE(updated_at, NOW());

    CREATE INDEX IF NOT EXISTS idx_source_text_revisions_conversation
      ON source_text_revisions(conversation_id, updated_at);
    CREATE INDEX IF NOT EXISTS idx_source_text_revisions_turn
      ON source_text_revisions(turn_hash, updated_at);
    CREATE INDEX IF NOT EXISTS idx_source_text_revisions_project
      ON source_text_revisions(project_id);
  `);
}
