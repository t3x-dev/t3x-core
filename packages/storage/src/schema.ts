/**
 * T3X Storage Schema (Drizzle ORM)
 *
 * PostgreSQL schema definition that works with:
 * - Embedded PostgreSQL (local development)
 * - PostgreSQL (Docker)
 * - Supabase (cloud)
 */

import type { ContentSchemaRelease } from '@t3x-dev/application';
import type { ContentBlock } from '@t3x-dev/core';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  customType,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// Custom type for vector embeddings (bytea in Postgres)
export const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea';
  },
});

// ============================================================
// Core Tables
// ============================================================

export const repositoryRunRequests = pgTable(
  'repository_run_requests',
  {
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),
    actorId: text('actor_id').notNull(),
    requestId: text('request_id').notNull(),
    commitDigest: text('commit_digest').notNull(),
    configurationDigest: text('configuration_digest').notNull(),
    runId: text('run_id').notNull(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.actorId, table.requestId] })]
);

export const sourceIngestionReceipts = pgTable(
  'source_ingestion_receipts',
  {
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),
    actorId: text('actor_id').notNull(),
    requestId: text('request_id').notNull(),
    requestDigest: text('request_digest').notNull(),
    result: jsonb('result').$type<Record<string, unknown>>().notNull(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.actorId, table.requestId] })]
);

/** At most two page designs for each project: the one in use and the one waiting for a person. */
export const pageDesigns = pgTable(
  'page_designs',
  {
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),
    status: text('status').notNull().$type<'proposed' | 'approved'>(),
    digest: text('digest').notNull(),
    source: text('source').notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    approvedBy: text('approved_by'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.status] })]
);

/** One like for each person: on a public project, or on a T3X template by its name. */
export const exploreLikes = pgTable(
  'explore_likes',
  {
    personId: text('person_id').notNull(),
    projectId: text('project_id').references(() => projects.projectId, { onDelete: 'cascade' }),
    templateName: text('template_name'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('explore_likes_project_once').on(table.projectId, table.personId),
    unique('explore_likes_template_once').on(table.templateName, table.personId),
  ]
);

/** The version of a branch each person last saw. */
export const lastSeenVersions = pgTable(
  'last_seen_versions',
  {
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),
    personId: text('person_id').notNull(),
    refName: text('ref_name').notNull(),
    commitDigest: text('commit_digest').notNull(),
    seenAt: timestamp('seen_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.personId, table.refName] })]
);

/**
 * The order people wrote names in, for reading only. Versions sort their names, so it is kept here.
 * It holds names and no values, and only from changes that were committed.
 */
export const projectFieldOrders = pgTable('project_field_orders', {
  projectId: text('project_id')
    .primaryKey()
    .references(() => projects.projectId, { onDelete: 'cascade' }),
  fieldOrder: jsonb('field_order').$type<unknown[]>().notNull(),
});

/**
 * What a person said, or read, that led to one saved Draft edit, as reported with that edit.
 * It is kept beside the immutable authoring ledger and never counts as verified evidence.
 */
export const changeSources = pgTable(
  'change_sources',
  {
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),
    // No reference: a commit keeps its sources after its Workspace is deleted.
    workspaceId: text('workspace_id').notNull(),
    actionId: text('action_id').notNull(),
    quote: text('quote').notNull(),
    url: text('url'),
    /** The saved file the words were quoted from. No reference, for the same reason. */
    materialId: text('material_id'),
    page: integer('page'),
    /** 'found' means T3X found the words in that file. 'unreadable' means it had no text to check. */
    quoteCheck: text('quote_check'),
    /** A little of the original text on each side of the words, copied when T3X found them. */
    textBefore: text('text_before'),
    textAfter: text('text_after'),
    createdAt: timestamp('created_at', { withTimezone: true, precision: 3 }).notNull().defaultNow(),
    confirmedBy: text('confirmed_by'),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true, precision: 3 }),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.workspaceId, table.actionId] }),
    check(
      'change_sources_confirmation',
      sql`(${table.confirmedAt} IS NULL) = (${table.confirmedBy} IS NULL)`
    ),
    check(
      'change_sources_file',
      sql`(${table.materialId} IS NULL) = (${table.quoteCheck} IS NULL) AND (${table.materialId} IS NOT NULL OR ${table.page} IS NULL) AND (${table.quoteCheck} IS NULL OR ${table.quoteCheck} IN ('found', 'unreadable')) AND (${table.page} IS NULL OR ${table.page} > 0) AND (${table.quoteCheck} IS NOT DISTINCT FROM 'found' OR (${table.textBefore} IS NULL AND ${table.textAfter} IS NULL))`
    ),
  ]
);

/**
 * Where one saved Draft edit moved entries, when its stored operations cannot say so because the
 * document is stored as trees. Kept beside the authoring ledger, for as long as the project.
 */
export const savedDraftMoves = pgTable(
  'draft_moves',
  {
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),
    // No reference: a commit keeps its moves after its Workspace is deleted.
    workspaceId: text('workspace_id').notNull(),
    actionId: text('action_id').notNull(),
    moves: jsonb('moves').$type<SavedMove[]>().notNull(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.workspaceId, table.actionId] })]
);

/** The names that led to an entry before and after it moved. */
export interface SavedMove {
  from: string[];
  to: string[];
}

export const namespaces = pgTable(
  'namespaces',
  {
    namespaceId: text('namespace_id').primaryKey(),
    slug: text('slug').notNull(),
    kind: text('kind').notNull(),
    ownerUserId: text('owner_user_id'),
    displayName: text('display_name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('idx_namespaces_slug_unique').on(table.slug),
    uniqueIndex('idx_namespaces_personal_owner_unique')
      .on(table.ownerUserId)
      .where(sql`${table.kind} = 'personal' AND ${table.ownerUserId} IS NOT NULL`),
    index('idx_namespaces_owner').on(table.ownerUserId),
    check('namespaces_kind_check', sql`${table.kind} IN ('personal', 'organization')`),
    check(
      'namespaces_slug_format',
      sql`${table.slug} ~ '^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$' AND ${table.slug} !~ '--'`
    ),
  ]
);

// Keep source evidence after repository deletion. Only the publishing space owns this row.
export const contentSnapshots = pgTable(
  'content_snapshots',
  {
    snapshotId: text('snapshot_id').primaryKey(),
    namespaceId: text('namespace_id')
      .notNull()
      .references(() => namespaces.namespaceId, { onDelete: 'restrict' }),
    sourceProjectId: text('source_project_id').notNull(),
    commitDigest: text('commit_digest').notNull(),
    stateDigest: text('state_digest').notNull(),
    previewDigest: text('preview_digest').notNull(),
    showSource: boolean('show_source').notNull(),
    title: text('title').notNull(),
    summary: text('summary').notNull(),
    tags: jsonb('tags').$type<string[]>().notNull(),
    bodyFormat: text('body_format').notNull(),
    body: jsonb('body').notNull(),
    bodyHash: text('body_hash').notNull(),
    schemaStatus: text('schema_status', { enum: ['bound', 'unbound', 'unknown'] }).notNull(),
    schemaHash: text('schema_hash'),
    schemaRelease: jsonb('schema_release').$type<ContentSchemaRelease>(),
    publishedAt: timestamp('published_at', { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
    publishedBy: text('published_by').notNull(),
    withdrawnAt: timestamp('withdrawn_at', { withTimezone: true, precision: 3 }),
    withdrawnBy: text('withdrawn_by'),
  },
  (table) => [
    unique('content_snapshot_confirmation').on(
      table.namespaceId,
      table.sourceProjectId,
      table.previewDigest
    ),
    index('idx_content_snapshots_page')
      .on(table.publishedAt, table.snapshotId)
      .where(sql`${table.withdrawnAt} IS NULL`),
    index('idx_content_snapshots_space').on(table.namespaceId, table.publishedAt, table.snapshotId),
    index('idx_content_snapshots_source')
      .on(table.sourceProjectId, table.publishedAt, table.snapshotId)
      .where(sql`${table.showSource} AND ${table.withdrawnAt} IS NULL`),
    check(
      'content_snapshots_schema_status_check',
      sql`${table.schemaStatus} IN ('bound', 'unbound', 'unknown')`
    ),
    check(
      'content_snapshot_withdrawal_audit',
      sql`(${table.withdrawnAt} IS NULL) = (${table.withdrawnBy} IS NULL)`
    ),
  ]
);

/**
 * Projects - Top level container for conversations and commits
 */
export const projects = pgTable(
  'projects',
  {
    projectId: text('project_id').primaryKey(),
    name: text('name').notNull(),
    /** Owner user ID. null = public/legacy data (AUTH_DISABLED era) */
    ownerId: text('owner_id'),
    namespaceId: text('namespace_id').references(() => namespaces.namespaceId, {
      onDelete: 'restrict',
    }),
    /** Explicit product visibility. Ownership or missing legacy identity never implies publication. */
    visibility: text('visibility', { enum: ['private', 'unlisted', 'public'] })
      .notNull()
      .default('private'),
    /** What a public project shows without access. Values need the owner's own confirmation. */
    publicReading: text('public_reading', { enum: ['introduction', 'values'] })
      .notNull()
      .default('introduction'),
    /** When false, only a person can merge. A connected app can still commit on its own branch. */
    appsMayMerge: boolean('apps_may_merge').notNull().default(true),
    /** The same switch for connections from before branch work. Off until the owner turns it on. */
    appsMayApprove: boolean('apps_may_approve').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    metadataJson: text('metadata_json'),
    providerConfig: text('provider_config'), // JSON: project-level provider overrides
    defaultProvider: text('default_provider'), // "anthropic" | "openai" | "google"
    defaultModel: text('default_model'), // model ID from catalog
    autopilotConfig: jsonb('autopilot_config').$type<{
      enabled: boolean;
      min_nodes: number;
      auto_create_leaf: boolean;
      target_branch: string;
    }>(),
    businessRules: jsonb('business_rules')
      .$type<
        Array<{
          id: string;
          type: 'rule' | 'llm';
          rule?: string;
          prompt?: string;
          message?: string;
          severity: 'error' | 'warning';
        }>
      >()
      .default([]),
    extractionStyle: jsonb('extraction_style').$type<{
      granularity: 'concise' | 'balanced' | 'detailed';
      quote_length: 'minimal' | 'contextual';
      update_stance: 'conservative' | 'balanced' | 'aggressive';
      tier3: 'skip' | 'extract';
    }>(),
  },
  (table) => [
    index('idx_projects_owner').on(table.ownerId),
    index('idx_projects_namespace_created').on(table.namespaceId, table.createdAt),
    index('idx_projects_visibility_created').on(table.visibility, table.createdAt),
    unique('uq_projects_id_namespace').on(table.projectId, table.namespaceId),
    check(
      'projects_visibility_check',
      sql`${table.visibility} IN ('private', 'unlisted', 'public')`
    ),
    check(
      'projects_public_reading_check',
      sql`${table.publicReading} = 'introduction' OR (${table.publicReading} = 'values' AND ${table.visibility} = 'public')`
    ),
  ]
);

/**
 * Where a project was started from. `checkpointCommit` is this project's commit that holds the
 * template exactly as it was copied, so a later version can be compared with both sides.
 */
export const projectOrigins = pgTable('project_origins', {
  projectId: text('project_id')
    .primaryKey()
    .references(() => projects.projectId, { onDelete: 'cascade' }),
  sourceKind: text('source_kind').$type<'template' | 'project'>().notNull(),
  /** `owner/name`, as it was when the copy was made. */
  sourceName: text('source_name').notNull(),
  /** A release version, or the commit of a project. */
  sourceVersion: text('source_version').notNull(),
  sourceTitle: text('source_title').notNull(),
  sourceHash: text('source_hash').notNull(),
  withContent: boolean('with_content').notNull(),
  checkpointCommit: text('checkpoint_commit').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Current and historical addresses stay reserved through soft deletion and are
 * released on permanent deletion. Unattributed legacy claims remain blocked. */
export const repositoryPaths = pgTable(
  'repository_paths',
  {
    namespaceId: text('namespace_id')
      .notNull()
      .references(() => namespaces.namespaceId, { onDelete: 'restrict' }),
    nameKey: text('name_key').notNull(),
    resolvable: boolean('resolvable').notNull().default(false),
    projectId: text('project_id').references(() => projects.projectId, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.namespaceId, table.nameKey] }),
    index('repository_paths_project').on(table.projectId),
    check(
      'repository_paths_name_key_check',
      sql`${table.nameKey} = lower(${table.nameKey} COLLATE "C")`
    ),
  ]
);

/** Append-only evidence for explicit project visibility transitions. */
export const projectVisibilityEvents = pgTable(
  'project_visibility_events',
  {
    eventId: text('event_id').primaryKey(),
    projectId: text('project_id').notNull(),
    namespaceId: text('namespace_id').notNull(),
    fromVisibility: text('from_visibility', { enum: ['private', 'unlisted', 'public'] }).notNull(),
    toVisibility: text('to_visibility', { enum: ['private', 'unlisted', 'public'] }).notNull(),
    /** What a public project showed after this event. Older events never shared values. */
    publicReading: text('public_reading', { enum: ['introduction', 'values'] }),
    actorKind: text('actor_kind', { enum: ['human', 'agent', 'service', 'local'] }).notNull(),
    actorId: text('actor_id').notNull(),
    publicationConfirmed: boolean('publication_confirmed').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'project_visibility_events_project_namespace_fk',
      columns: [table.projectId, table.namespaceId],
      foreignColumns: [projects.projectId, projects.namespaceId],
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    index('idx_project_visibility_events_project_created').on(
      table.projectId,
      table.createdAt,
      table.eventId
    ),
    check(
      'project_visibility_events_from_check',
      sql`${table.fromVisibility} IN ('private', 'unlisted', 'public')`
    ),
    check(
      'project_visibility_events_to_check',
      sql`${table.toVisibility} IN ('private', 'unlisted', 'public')`
    ),
    check(
      'project_visibility_events_actor_kind_check',
      sql`${table.actorKind} IN ('human', 'agent', 'service', 'local')`
    ),
    check(
      'project_visibility_events_public_confirmation_check',
      sql`${table.toVisibility} <> 'public' OR ${table.publicationConfirmed} = TRUE`
    ),
    check(
      'project_visibility_events_transition_check',
      sql`${table.fromVisibility} <> ${table.toVisibility} OR (${table.toVisibility} = 'public' AND ${table.publicReading} IS NOT NULL)`
    ),
  ]
);

/**
 * Global Settings - Key-value store for app-wide configuration
 * Used for provider registry config, feature flags, etc.
 */
export const globalSettings = pgTable('global_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(), // JSON as text
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Persistent fixed-window rate-limit counters.
 *
 * Only opaque identity hashes are stored. The composite key makes PostgreSQL
 * the serialization point shared by every API instance.
 */
export const rateLimitBuckets = pgTable(
  'rate_limit_buckets',
  {
    scope: text('scope').notNull(),
    keyHash: text('key_hash').notNull(),
    windowStart: timestamp('window_start', { withTimezone: true }).notNull(),
    count: integer('count').notNull().default(1),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({
      name: 'rate_limit_buckets_pkey',
      columns: [table.scope, table.keyHash, table.windowStart],
    }),
    index('idx_rate_limit_buckets_expires').on(table.expiresAt),
  ]
);

/**
 * Conversations - Container for turns within a project
 */
export type ConversationVisibility = 'project' | 'private';

export const conversations = pgTable(
  'conversations',
  {
    conversationId: text('conversation_id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),
    title: text('title'),
    alias: text('alias'),
    parentCommitHash: text('parent_commit_hash'),
    committedAs: text('committed_as'),
    committedAt: timestamp('committed_at', { withTimezone: true }),
    // A commit clears this watermark; the next turn reopens a pending window.
    // NULL also identifies legacy rows whose pending state cannot be proven.
    commitTrackingStartedAt: timestamp('commit_tracking_started_at', { withTimezone: true }),
    positionX: real('position_x'),
    positionY: real('position_y'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    metadataJson: text('metadata_json'),
    // Who started it. Only they list it, write in it and share it. NULL means nobody knows.
    ownerPrincipalKind: text('owner_principal_kind'),
    ownerPrincipalId: text('owner_principal_id'),
    // 'project': its members can also read it, from a link its owner gives them.
    visibility: text('visibility').$type<ConversationVisibility>().notNull().default('private'),
    provider: text('provider'), // override, null = inherit project default
    model: text('model'), // override, null = inherit project default
  },
  (table) => [
    index('idx_conversations_project').on(table.projectId),
    uniqueIndex('idx_conversations_project_alias')
      .on(table.projectId, table.alias)
      .where(sql`alias IS NOT NULL`),
    // Mirrors the production migration constraint declared in
    // adapters/postgres.ts (schema v38). Format: `^[a-z][a-z0-9_]{0,63}$`.
    // Keeping this in the Drizzle schema ensures all three places
    // (Drizzle, test SQL, production migration) agree on both shape AND name.
    check('conversations_visibility', sql`${table.visibility} IN ('project', 'private')`),
    check(
      'conversations_alias_format',
      sql`${table.alias} IS NULL OR ${table.alias} ~ '^[a-z][a-z0-9_]{0,63}$'`
    ),
  ]
);

/**
 * Turns - Individual conversation turns with hash chain
 */
export const turns = pgTable(
  'turns',
  {
    turnHash: text('turn_hash').primaryKey(),
    parentTurnHash: text('parent_turn_hash'),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.conversationId, { onDelete: 'cascade' }),
    role: text('role').notNull(), // 'user' | 'assistant' | 'system' | 'tool'
    content: text('content').notNull(),
    language: text('language'),
    ringsJson: text('rings_json'),
    contentBlocks: jsonb('content_blocks').$type<ContentBlock[]>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('idx_turns_conversation').on(table.conversationId),
    index('idx_turns_project').on(table.projectId),
    index('idx_turns_parent').on(table.parentTurnHash),
  ]
);

/**
 * Source Text Revisions - Human edits to immutable turn source text
 *
 * Turns remain append-only. A source text revision records a user's
 * controlled edit over a turn and lets clients derive the effective source
 * text used for later incremental YOps generation.
 */
export const sourceTextRevisions = pgTable(
  'source_text_revisions',
  {
    revisionId: text('revision_id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.conversationId, { onDelete: 'cascade' }),
    turnHash: text('turn_hash')
      .notNull()
      .references(() => turns.turnHash, { onDelete: 'cascade' }),
    turnRole: text('turn_role').notNull(),
    action: text('action').notNull(),
    startChar: integer('start_char').notNull(),
    endChar: integer('end_char').notNull(),
    selectedText: text('selected_text').notNull(),
    replacementText: text('replacement_text').notNull(),
    baseContent: text('base_content').notNull(),
    content: text('content').notNull(),
    spans: jsonb('spans')
      .$type<
        Array<{
          id: string;
          action: 'add' | 'edit' | 'delete';
          start: number;
          end: number;
          text: string;
          originalText: string;
        }>
      >()
      .notNull()
      .default([]),
    baseContentHash: text('base_content_hash').notNull(),
    status: text('status').notNull().default('saved'),
    patchOps: jsonb('patch_ops').$type<unknown[]>(),
    patchError: text('patch_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('idx_source_text_revisions_conversation').on(table.conversationId, table.updatedAt),
    index('idx_source_text_revisions_turn').on(table.turnHash, table.updatedAt),
    index('idx_source_text_revisions_project').on(table.projectId),
  ]
);

/**
 * Branches - Git-like branches for versioning
 */
export const branches = pgTable(
  'branches',
  {
    branchId: text('branch_id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    parentBranch: text('parent_branch'),
    headCommitHash: text('head_commit_hash'),
    description: text('description'),
    isCurrent: integer('is_current').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    unique('branches_project_name').on(table.projectId, table.name),
    index('idx_branches_project').on(table.projectId),
  ]
);

/**
 * Drafts V2 - LLM-generated drafts pending adoption
 */
export const agentDrafts = pgTable(
  'agent_drafts',
  {
    draftId: text('draft_id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.conversationId, { onDelete: 'cascade' }),
    baseCommitHash: text('base_commit_hash'),
    turnAnchorHash: text('turn_anchor_hash'),
    bridgeId: text('bridge_id').notNull(),
    bridgePayloadJson: text('bridge_payload_json').notNull(),
    mustHaveJson: text('must_have_json'),
    mustntHaveJson: text('mustnt_have_json'),
    llmConfigJson: text('llm_config_json').notNull(),
    text: text('text').notNull(),
    status: text('status').notNull().default('ephemeral'), // 'ephemeral' | 'adopted' | 'superseded'
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (table) => [
    index('idx_agent_drafts_project').on(table.projectId),
    index('idx_agent_drafts_base_commit').on(table.baseCommitHash),
  ]
);

/**
 * Merge Drafts - Pending merge operations with user decisions
 *
 * Stores the intermediate state of a merge operation, allowing users to:
 * - Save and resume merge decisions
 * - Preview final merge result before committing
 * - Track merge history
 */
export const mergeDrafts = pgTable(
  'merge_drafts',
  {
    draftId: text('draft_id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),
    sourceHash: text('source_hash').notNull(),
    targetHash: text('target_hash').notNull(),
    sourceBranch: text('source_branch'),
    targetBranch: text('target_branch'),
    preparedJson: text('prepared_json').notNull(), // Deterministic merge preparation only
    decisionJson: text('decision_json'), // Canonical MergeDecision; null until the user decides
    decisionRevision: integer('decision_revision').notNull().default(0),
    status: text('status').notNull().default('pending'), // 'pending' | 'committed' | 'cancelled'
    message: text('message'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('idx_merge_drafts_project').on(table.projectId),
    index('idx_merge_drafts_status').on(table.status),
  ]
);

/**
 * Pull Requests - Review lifecycle for merging one project branch into another.
 *
 * The source/target hashes are immutable review snapshots. A successful merge
 * records the resulting structured-state commit in mergeCommitHash.
 */
export const pullRequests = pgTable(
  'pull_requests',
  {
    pullRequestId: text('pull_request_id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),
    number: integer('number').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    sourceBranch: text('source_branch').notNull(),
    targetBranch: text('target_branch').notNull(),
    sourceCommitHash: text('source_commit_hash').notNull(),
    targetBaseCommitHash: text('target_base_commit_hash').notNull(),
    mergeDraftId: text('merge_draft_id').references(() => mergeDrafts.draftId, {
      onDelete: 'set null',
    }),
    mergeCommitHash: text('merge_commit_hash'),
    status: text('status').notNull().default('open'),
    authorId: text('author_id').notNull(),
    authorKind: text('author_kind').notNull().default('human'),
    authorDelegatorId: text('author_delegator_id'),
    reviewOwnerId: text('review_owner_id'),
    linkedWork: text('linked_work'),
    diffSummary: jsonb('diff_summary')
      .$type<{
        changed_nodes: number;
        yops_operations: number;
        output_impacts: number;
        source_refs: number;
      }>()
      .notNull()
      .default({ changed_nodes: 0, yops_operations: 0, output_impacts: 0, source_refs: 0 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
    mergedAt: timestamp('merged_at', { withTimezone: true }),
    closedAt: timestamp('closed_at', { withTimezone: true }),
  },
  (table) => [
    unique('pull_requests_project_number').on(table.projectId, table.number),
    uniqueIndex('idx_pull_requests_active_pair')
      .on(table.projectId, table.sourceBranch, table.targetBranch)
      .where(sql`${table.status} IN ('draft', 'open', 'checking', 'ready', 'blocked')`),
    index('idx_pull_requests_project_status').on(table.projectId, table.status),
    check(
      'pull_requests_status_valid',
      sql`${table.status} IN ('draft', 'open', 'checking', 'ready', 'blocked', 'merged', 'closed')`
    ),
    check(
      'pull_requests_merged_commit_required',
      sql`${table.status} <> 'merged' OR ${table.mergeCommitHash} IS NOT NULL`
    ),
    check(
      'pull_requests_author_kind_valid',
      sql`${table.authorKind} IN ('human', 'agent', 'service')`
    ),
  ]
);

/** Deterministic readiness results attached to a pull request. */
export const pullRequestChecks = pgTable(
  'pull_request_checks',
  {
    checkId: text('check_id').primaryKey(),
    pullRequestId: text('pull_request_id')
      .notNull()
      .references(() => pullRequests.pullRequestId, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    status: text('status').notNull(),
    title: text('title').notNull(),
    message: text('message'),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (table) => [
    index('idx_pull_request_checks_pr').on(table.pullRequestId),
    check(
      'pull_request_checks_status_valid',
      sql`${table.status} IN ('pending', 'running', 'passed', 'warning', 'blocked', 'failed')`
    ),
  ]
);

/** Append-only user-visible audit trail for a pull request. */
export const pullRequestActivity = pgTable(
  'pull_request_activity',
  {
    activityId: text('activity_id').primaryKey(),
    pullRequestId: text('pull_request_id')
      .notNull()
      .references(() => pullRequests.pullRequestId, { onDelete: 'cascade' }),
    actorId: text('actor_id').notNull(),
    type: text('type').notNull(),
    message: text('message').notNull(),
    details: jsonb('details').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (table) => [index('idx_pull_request_activity_pr').on(table.pullRequestId, table.createdAt)]
);

/** A question or problem about a project. It shares one count of numbers with the pull requests. */
export const projectIssues = pgTable(
  'project_issues',
  {
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),
    number: integer('number').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull().default(''),
    status: text('status').notNull().default('open').$type<'open' | 'closed'>(),
    /** The entry it is about, as it was called in this commit. Null for the whole project. */
    about: jsonb('about').$type<{
      path: string;
      branch: string;
      commit: string;
      /** The value at that time. Left out for a section. */
      value?: string | number | boolean | null;
    }>(),
    authorId: text('author_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.number] }),
    check('project_issues_status_valid', sql`${table.status} IN ('open', 'closed')`),
  ]
);

/** What happened to an issue after it was raised, oldest first: answers, closing and reopening. */
export const projectIssueEvents = pgTable(
  'project_issue_events',
  {
    eventId: text('event_id').primaryKey(),
    projectId: text('project_id').notNull(),
    number: integer('number').notNull(),
    kind: text('kind').notNull().$type<'answer' | 'closed' | 'reopened'>(),
    body: text('body').notNull().default(''),
    /** The merged pull request that closed it. */
    pullRequestNumber: integer('pull_request_number'),
    actorId: text('actor_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.projectId, table.number],
      foreignColumns: [projectIssues.projectId, projectIssues.number],
    }).onDelete('cascade'),
    index('idx_project_issue_events').on(table.projectId, table.number, table.createdAt),
    check(
      'project_issue_events_kind_valid',
      sql`${table.kind} IN ('answer', 'closed', 'reopened')`
    ),
  ]
);

/**
 * Deploy Agents - Registered agents for deployment and evaluation
 * Note: This is different from the "agent" layer (LLM draft generation)
 */
export const deployAgents = pgTable(
  'deploy_agents',
  {
    deployAgentId: text('deploy_agent_id').primaryKey(),
    projectId: text('project_id').references(() => projects.projectId, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    endpoint: text('endpoint').notNull(),
    type: text('type').notNull().default('http'), // 'http' | 'websocket' | 'grpc'
    authJson: text('auth_json'), // { type: 'bearer' | 'api_key', token, header? }
    status: text('status').notNull().default('idle'), // 'idle' | 'running' | 'error'
    lastRunId: text('last_run_id'),
    lastRunAt: timestamp('last_run_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  (table) => [index('idx_deploy_agents_project').on(table.projectId)]
);

/**
 * Runs - Engine run records for tracking workflow executions
 *
 * v2.0: Added trace storage fields for agent evaluation
 */
export const runs = pgTable(
  'runs',
  {
    runId: text('run_id').primaryKey(),
    projectId: text('project_id').references(() => projects.projectId, { onDelete: 'cascade' }),
    runnerRunId: text('runner_run_id'),
    commitRef: text('commit_ref'),
    leafId: text('leaf_id'), // Reference to leaves.id (source prompt for this run)
    leafJson: text('leaf_json'), // { id, type, content? }
    inputsJson: text('inputs_json'),
    workflowJson: text('workflow_json'), // { type, webhook_id? }
    status: text('status').notNull().default('queued'), // 'queued' | 'running' | 'completed' | 'failed'
    resultJson: text('result_json'), // { run_report, assertions, evidence_pack }
    // v2.0: Trace storage fields
    traceSummaryJson: text('trace_summary_json'), // Lightweight stats (always stored)
    tracePolicy: text('trace_policy').default('on_failure'), // 'always' | 'on_failure' | 'on_violation'
    fullTraceJson: text('full_trace_json'), // Complete RunRecord (conditional)
    // v2.1: Metadata for A/B test filtering
    metadataJson: text('metadata_json'), // { model, prompt_version, workflow_id, test_case }
    // v2.3: Report asset fields
    title: text('title'),
    description: text('description'),
    tags: jsonb('tags').$type<string[]>().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('idx_runs_project').on(table.projectId),
    index('idx_runs_status').on(table.status),
  ]
);

/**
 * Segment Embeddings - Pre-computed vectors for Ring 3 segments
 */
export const segmentEmbeddings = pgTable(
  'segment_embeddings',
  {
    segmentId: text('segment_id').primaryKey(), // "turn_hash:s-0", "turn_hash:s-1", etc.
    turnHash: text('turn_hash')
      .notNull()
      .references(() => turns.turnHash, { onDelete: 'cascade' }),
    segmentIndex: integer('segment_index').notNull(),
    segmentText: text('segment_text').notNull(),
    embeddingModel: text('embedding_model').notNull(),
    embeddingDim: integer('embedding_dim').notNull(),
    embedding: bytea('embedding').notNull(), // Float32Array as binary
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('idx_segment_embeddings_turn').on(table.turnHash),
    index('idx_segment_embeddings_model').on(table.embeddingModel),
  ]
);

/**
 * Saved Comparisons - Persisted A/B comparison snapshots
 *
 * Stores a frozen copy of comparison results so users can revisit
 * historical A/B tests without recomputing.
 */
export const savedComparisons = pgTable(
  'saved_comparisons',
  {
    comparisonId: text('comparison_id').primaryKey(), // comp_xxxxxxxxxxxx
    projectId: text('project_id').references(() => projects.projectId, {
      onDelete: 'cascade',
    }),
    title: text('title').notNull(),
    controlConfig: jsonb('control_config')
      .notNull()
      .$type<{ model: string; prompt_version: string }>(),
    treatmentConfig: jsonb('treatment_config')
      .notNull()
      .$type<{ model: string; prompt_version: string }>(),
    controlRunIds: jsonb('control_run_ids').notNull().$type<string[]>(),
    treatmentRunIds: jsonb('treatment_run_ids').notNull().$type<string[]>(),
    resultSnapshot: jsonb('result_snapshot').notNull().$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('idx_saved_comparisons_project').on(table.projectId),
    index('idx_saved_comparisons_created_at').on(table.createdAt),
  ]
);

/**
 * Templates - Reusable prompt templates for leaf generation
 */
export const templates = pgTable(
  'templates',
  {
    templateId: text('template_id').primaryKey(), // tmpl_xxxxxxxxxxxx
    title: text('title').notNull(),
    description: text('description').notNull(),
    category: text('category').notNull(), // social|business|technical|creative
    leafType: text('leaf_type').notNull(), // tweet|linkedin|reddit|threads|article|email|slack
    systemPrompt: text('system_prompt').notNull(),
    userPrompt: text('user_prompt').notNull(),
    variables: jsonb('variables').notNull().$type<
      Array<{
        name: string;
        description: string;
        required: boolean;
        defaultValue?: string;
      }>
    >(),
    tags: jsonb('tags').$type<string[]>().notNull().default([]),
    isBuiltin: boolean('is_builtin').notNull().default(false),
    /** Human principal that created the template; null for builtin/legacy rows. */
    ownerId: text('owner_id'),
    /** Immutable origin facts captured when the template was created or migrated. */
    provenance: jsonb('provenance')
      .$type<{
        source: 'builtin' | 'human' | 'local' | 'legacy';
        actor_kind: 'human' | 'system' | 'local';
        actor_id: string;
      }>()
      .notNull()
      .default({ source: 'legacy', actor_kind: 'system', actor_id: 'schema-migration' }),
    /** Default constraints applied when using this template */
    defaultConstraints: jsonb('default_constraints')
      .$type<
        Array<{ type: 'require' | 'exclude'; match_mode: 'exact' | 'semantic'; value: string }>
      >()
      .default([]),
    /** Default semantic thresholds for validation */
    semanticThreshold: jsonb('semantic_threshold').$type<{
      require: number;
      exclude: number;
    } | null>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('idx_templates_category').on(table.category),
    index('idx_templates_leaf_type').on(table.leafType),
  ]
);

/** Append-only template mutation ledger retained even after template deletion. */
export const templateAuditLog = pgTable(
  'template_audit_log',
  {
    auditId: text('audit_id').primaryKey(),
    templateId: text('template_id').notNull(),
    action: text('action').notNull(),
    actorKind: text('actor_kind').notNull(),
    actorId: text('actor_id').notNull(),
    ownerId: text('owner_id'),
    provenance: jsonb('provenance').notNull().$type<Record<string, unknown>>(),
    snapshot: jsonb('snapshot').notNull().$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('idx_template_audit_template').on(table.templateId, table.createdAt),
    check(
      'template_audit_action_valid',
      sql`${table.action} IN ('create', 'delete', 'migrate', 'seed')`
    ),
  ]
);

/**
 * YSchema Validation Runs - Internal deterministic validation records
 *
 * Binds a validation result to a T3X commit, schema identity, and validator
 * version. External CI integrations should mirror this table later instead
 * of becoming the source of truth.
 */
export const yschemaValidationRuns = pgTable(
  'yschema_validation_runs',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),
    commitHash: text('commit_hash').notNull(),
    schemaName: text('schema_name').notNull(),
    schemaVersion: text('schema_version').notNull(),
    schemaHash: text('schema_hash').notNull(),
    validatorVersion: text('validator_version').notNull(),
    status: text('status').notNull(),
    valid: boolean('valid').notNull(),
    ready: boolean('ready').notNull(),
    errorCount: integer('error_count').notNull(),
    gapCount: integer('gap_count').notNull(),
    fixCount: integer('fix_count').notNull(),
    resultJson: jsonb('result_json').notNull().$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (table) => [
    index('idx_yschema_validation_runs_project').on(table.projectId, table.createdAt),
    index('idx_yschema_validation_runs_commit').on(table.projectId, table.commitHash),
    index('idx_yschema_validation_runs_schema').on(table.schemaName, table.schemaHash),
  ]
);

/** Immutable YSchema Core/Module registry identities. */
export const yschemaArtifacts = pgTable(
  'yschema_artifacts',
  {
    artifactId: text('artifact_id').primaryKey(),
    canonicalName: text('canonical_name').notNull().unique(),
    family: text('family').notNull(),
    kind: text('kind').notNull(),
    displayName: text('display_name'),
    description: text('description'),
    tags: jsonb('tags').notNull().default([]).$type<string[]>(),
    lifecycleStatus: text('lifecycle_status').notNull().default('active'),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    metadataRevision: integer('metadata_revision').notNull().default(1),
    ownerProjectId: text('owner_project_id').references(() => projects.projectId, {
      onDelete: 'cascade',
    }),
    // Public releases belong to a publisher namespace, never to a disposable repository.
    publisherNamespaceId: text('publisher_namespace_id').references(() => namespaces.namespaceId, {
      onDelete: 'restrict',
    }),
    visibility: text('visibility').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_yschema_artifacts_family_kind_visibility').on(
      table.family,
      table.kind,
      table.visibility
    ),
    index('idx_yschema_artifacts_owner').on(table.ownerProjectId),
    index('idx_yschema_artifacts_catalog').on(
      table.ownerProjectId,
      table.kind,
      table.lifecycleStatus,
      table.updatedAt
    ),
  ]
);

/** Published Artifact versions are immutable; changes require a new version. */
export const yschemaArtifactVersions = pgTable(
  'yschema_artifact_versions',
  {
    artifactVersionId: text('artifact_version_id').primaryKey(),
    artifactId: text('artifact_id')
      .notNull()
      .references(() => yschemaArtifacts.artifactId, { onDelete: 'cascade' }),
    version: text('version').notNull(),
    status: text('status').notNull(),
    manifestJson: jsonb('manifest_json').notNull().$type<Record<string, unknown>>(),
    artifactHash: text('artifact_hash').notNull(),
    pathCount: integer('path_count').notNull(),
    createdBy: text('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('uq_yschema_artifact_version').on(table.artifactId, table.version),
    unique('uq_yschema_artifact_hash').on(table.artifactId, table.artifactHash),
    uniqueIndex('uq_yschema_artifact_active_version')
      .on(table.artifactId)
      .where(sql`${table.status} = 'active'`),
    index('idx_yschema_artifact_versions_status').on(table.status, table.createdAt),
  ]
);

export const yschemaArtifactCapabilities = pgTable(
  'yschema_artifact_capabilities',
  {
    artifactVersionId: text('artifact_version_id')
      .notNull()
      .references(() => yschemaArtifactVersions.artifactVersionId, { onDelete: 'cascade' }),
    direction: text('direction').notNull(),
    capability: text('capability').notNull(),
  },
  (table) => [
    unique('uq_yschema_artifact_capability').on(
      table.artifactVersionId,
      table.direction,
      table.capability
    ),
    index('idx_yschema_artifact_capabilities_lookup').on(table.direction, table.capability),
  ]
);

/**
 * Exact immutable compiled contract used to revalidate a Commit after its
 * originating Workspace has moved on or been removed.
 */
export const yschemaCompositionSnapshots = pgTable(
  'yschema_composition_snapshots',
  {
    snapshotId: text('snapshot_id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),
    compositionId: text('composition_id').notNull(),
    compositionRevision: integer('composition_revision').notNull(),
    compositionHash: text('composition_hash').notNull(),
    compiledSchemaHash: text('compiled_schema_hash').notNull(),
    compilerVersion: text('compiler_version').notNull(),
    manifestJson: jsonb('manifest_json').notNull().$type<Record<string, unknown>>(),
    schemaJson: jsonb('schema_json').notNull().$type<Record<string, unknown>>(),
    renderPlanJson: jsonb('render_plan_json').notNull().$type<unknown[]>(),
    originsJson: jsonb('origins_json').notNull().$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('uq_yschema_composition_revision').on(
      table.projectId,
      table.compositionId,
      table.compositionRevision
    ),
    unique('uq_yschema_composition_hash').on(table.projectId, table.compositionHash),
    index('idx_yschema_composition_schema_hash').on(table.projectId, table.compiledSchemaHash),
  ]
);

/**
 * Workspace Validation Runs - Candidate-level validation workflow records
 *
 * Binds external validator evidence to a workspace candidate, workflow,
 * materialized input, and validator contract. Gate status is stored as a
 * summary for consumers, but freshness is calculated by workflow/API code.
 */
export const validationRuns = pgTable(
  'validation_runs',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),
    workspaceId: text('workspace_id').notNull(),
    subjectType: text('subject_type').notNull(),
    subjectHash: text('subject_hash').notNull(),
    workflowName: text('workflow_name').notNull(),
    workflowHash: text('workflow_hash').notNull(),
    inputHash: text('input_hash').notNull(),
    validatorHash: text('validator_hash').notNull(),
    environmentHash: text('environment_hash'),
    provider: text('provider').notNull(),
    status: text('status').notNull(),
    gateStatus: text('gate_status').notNull(),
    summary: text('summary'),
    resultJson: jsonb('result_json').notNull().$type<Record<string, unknown>>().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (table) => [
    index('idx_validation_runs_workspace_created').on(
      table.projectId,
      table.workspaceId,
      table.createdAt
    ),
    index('idx_validation_runs_subject').on(
      table.projectId,
      table.workspaceId,
      table.subjectType,
      table.subjectHash
    ),
    index('idx_validation_runs_workflow').on(table.workflowName, table.workflowHash),
  ]
);

/**
 * Workspace Validation Step Runs - Step-level evidence for a validation run.
 */
export const validationStepRuns = pgTable(
  'validation_step_runs',
  {
    id: text('id').primaryKey(),
    runId: text('run_id')
      .notNull()
      .references(() => validationRuns.id, { onDelete: 'cascade' }),
    stepId: text('step_id').notNull(),
    name: text('name').notNull(),
    status: text('status').notNull(),
    summary: text('summary'),
    errorCode: text('error_code'),
    exitCode: integer('exit_code'),
    durationMs: integer('duration_ms'),
    commandJson: jsonb('command_json').$type<unknown[] | null>(),
    logExcerpt: text('log_excerpt'),
    logTruncated: boolean('log_truncated').notNull().default(false),
    logArtifactId: text('log_artifact_id'),
    resultJson: jsonb('result_json').notNull().$type<Record<string, unknown>>().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (table) => [
    index('idx_validation_step_runs_run').on(table.runId),
    index('idx_validation_step_runs_run_step').on(table.runId, table.stepId),
  ]
);

/**
 * Workspace Validation Findings - Structured validator errors and evidence.
 */
export const validationFindings = pgTable(
  'validation_findings',
  {
    id: text('id').primaryKey(),
    runId: text('run_id')
      .notNull()
      .references(() => validationRuns.id, { onDelete: 'cascade' }),
    stepRunId: text('step_run_id').references(() => validationStepRuns.id, {
      onDelete: 'cascade',
    }),
    severity: text('severity').notNull(),
    file: text('file'),
    line: integer('line'),
    statePath: text('state_path'),
    code: text('code').notNull(),
    message: text('message').notNull(),
    logExcerpt: text('log_excerpt'),
    evidenceJson: jsonb('evidence_json').notNull().$type<Record<string, unknown>>().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_validation_findings_run').on(table.runId),
    index('idx_validation_findings_step').on(table.stepRunId),
  ]
);

// ============================================================
// Type Exports (for use in application code)
// ============================================================

export type Project = typeof projects.$inferSelect;
export type NewProject = typeof projects.$inferInsert;
export type ProjectVisibilityEvent = typeof projectVisibilityEvents.$inferSelect;
export type Namespace = typeof namespaces.$inferSelect;
export type NewNamespace = typeof namespaces.$inferInsert;

export type Conversation = typeof conversations.$inferSelect;
export type NewConversation = typeof conversations.$inferInsert;

export type Turn = typeof turns.$inferSelect;
export type NewTurn = typeof turns.$inferInsert;

export type SourceTextRevision = typeof sourceTextRevisions.$inferSelect;
export type NewSourceTextRevision = typeof sourceTextRevisions.$inferInsert;

export type Branch = typeof branches.$inferSelect;
export type NewBranch = typeof branches.$inferInsert;

export type AgentDraft = typeof agentDrafts.$inferSelect;
export type NewAgentDraft = typeof agentDrafts.$inferInsert;

export type SegmentEmbedding = typeof segmentEmbeddings.$inferSelect;
export type NewSegmentEmbedding = typeof segmentEmbeddings.$inferInsert;

export type DeployAgent = typeof deployAgents.$inferSelect;
export type NewDeployAgent = typeof deployAgents.$inferInsert;

export type Run = typeof runs.$inferSelect;
export type NewRun = typeof runs.$inferInsert;

export type MergeDraft = typeof mergeDrafts.$inferSelect;
export type NewMergeDraft = typeof mergeDrafts.$inferInsert;

export type PullRequest = typeof pullRequests.$inferSelect;
export type NewPullRequest = typeof pullRequests.$inferInsert;
export type PullRequestCheck = typeof pullRequestChecks.$inferSelect;
export type NewPullRequestCheck = typeof pullRequestChecks.$inferInsert;
export type PullRequestActivity = typeof pullRequestActivity.$inferSelect;
export type NewPullRequestActivity = typeof pullRequestActivity.$inferInsert;

export type SavedComparison = typeof savedComparisons.$inferSelect;
export type NewSavedComparison = typeof savedComparisons.$inferInsert;

export type YSchemaValidationRunRecord = typeof yschemaValidationRuns.$inferSelect;
export type NewYSchemaValidationRunRecord = typeof yschemaValidationRuns.$inferInsert;
export type YSchemaArtifactRecord = typeof yschemaArtifacts.$inferSelect;
export type YSchemaArtifactVersionRecord = typeof yschemaArtifactVersions.$inferSelect;
export type YSchemaArtifactCapabilityRecord = typeof yschemaArtifactCapabilities.$inferSelect;
export type YSchemaCompositionSnapshotRecord = typeof yschemaCompositionSnapshots.$inferSelect;

export type ValidationRunRecord = typeof validationRuns.$inferSelect;
export type NewValidationRunRecord = typeof validationRuns.$inferInsert;
export type ValidationStepRunRecord = typeof validationStepRuns.$inferSelect;
export type NewValidationStepRunRecord = typeof validationStepRuns.$inferInsert;
export type ValidationFindingRecord = typeof validationFindings.$inferSelect;
export type NewValidationFindingRecord = typeof validationFindings.$inferInsert;

export type Template = typeof templates.$inferSelect;
export type NewTemplate = typeof templates.$inferInsert;
export type TemplateAuditRecord = typeof templateAuditLog.$inferSelect;

export type GlobalSetting = typeof globalSettings.$inferSelect;
export type NewGlobalSetting = typeof globalSettings.$inferInsert;

export * from './schema-deliveries';
// Events outbox for realtime sync (see schema-events.ts)
export { type EventRow, events, type NewEventRow } from './schema-events';
export * from './schema-presentations';

export * from './schema-studio';
