/**
 * T3X Database Schema — Leaves, Pins, Contexts, Drafts
 *
 * Key tables:
 * - leaves: Application layer (owns constraints, output, validation)
 * - pins: Source selection mechanism
 * - conversation_contexts: Per-conversation context customization
 *
 * @see docs/specification/semantic-layer-architecture.md
 * @see docs/specification/memory-pin-system-design.md
 */

import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { conversations, namespaces, projects } from './schema';

// ═══════════════════════════════════════════════════════════════════════════
// users: Authentication (identity, keyed by email)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Registered users (identity records).
 *
 * Provider-specific info lives in the `accounts` table (many-to-one).
 * In AUTH_DISABLED mode, no users exist. Projects with owner_id=null
 * are public/legacy data accessible to everyone.
 */
export const users = pgTable(
  'users',
  {
    /** Unique ID: "user_" + nanoid(12) */
    id: text('id').primaryKey(),

    /** Email address (may be null if provider doesn't expose it) */
    email: text('email'),

    /** True when at least one provider has confirmed the email */
    emailVerified: boolean('email_verified').notNull().default(false),

    /** Display name */
    name: text('name'),

    /** Avatar URL */
    avatarUrl: text('avatar_url'),

    /** Username for local auth (null for OAuth-only users) */
    username: text('username'),

    /** Bcrypt password hash for local auth (null for OAuth-only users) */
    passwordHash: text('password_hash'),

    /** User's default extraction style (null = system default) */
    defaultExtractionStyle: jsonb('default_extraction_style').$type<{
      granularity: 'concise' | 'balanced' | 'detailed';
      quote_length: 'minimal' | 'contextual';
      update_stance: 'conservative' | 'balanced' | 'aggressive';
      tier3: 'skip' | 'extract';
    }>(),

    /** User's default generation provider (null = inherit global role order) */
    defaultProvider: text('default_provider'),

    /** User's default generation model (null = provider default model) */
    defaultModel: text('default_model'),

    /** Creation time */
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('idx_users_email').on(table.email).where(sql`${table.email} IS NOT NULL`),
    uniqueIndex('idx_users_username').on(table.username).where(sql`${table.username} IS NOT NULL`),
    check(
      'users_email_canonical_check',
      sql`${table.email} IS NULL OR (${table.email} = lower(btrim(${table.email})) AND length(${table.email}) > 0)`
    ),
    check(
      'users_username_canonical_check',
      sql`${table.username} IS NULL OR (${table.username} = lower(btrim(${table.username})) AND length(${table.username}) > 0)`
    ),
  ]
);

export type UserRecord = typeof users.$inferSelect;
export type UserInsert = typeof users.$inferInsert;

// ═══════════════════════════════════════════════════════════════════════════
// sessions: Browser authentication lifecycle
// ═══════════════════════════════════════════════════════════════════════════

export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    tokenHash: text('token_hash').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    authMethod: text('auth_method').notNull(),
    userAgent: text('user_agent'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => ({
    tokenHashIdx: uniqueIndex('idx_sessions_token_hash').on(table.tokenHash),
    userActiveIdx: index('idx_sessions_user_active').on(table.userId, table.expiresAt),
    authMethodCheck: check(
      'sessions_auth_method_check',
      sql`${table.authMethod} IN ('local_password')`
    ),
    expiryCheck: check('sessions_expiry_check', sql`${table.expiresAt} > ${table.createdAt}`),
  })
);

export type SessionRecord = typeof sessions.$inferSelect;
export type SessionInsert = typeof sessions.$inferInsert;

// ═══════════════════════════════════════════════════════════════════════════
// namespace_memberships / project_grants / collaboration_invitations:
// Canonical stored access facts
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Namespace-wide authority for a human, agent, or service principal.
 *
 * Rows are revoked in place so a former grant cannot disappear from the
 * authorization history. Billing and commercial eligibility deliberately do
 * not live in this shared Core table.
 */
export const namespaceMemberships = pgTable(
  'namespace_memberships',
  {
    membershipId: text('membership_id').primaryKey(),
    namespaceId: text('namespace_id')
      .notNull()
      .references(() => namespaces.namespaceId, { onDelete: 'restrict' }),
    principalKind: text('principal_kind').notNull(),
    principalId: text('principal_id').notNull(),
    role: text('role').notNull(),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('uq_namespace_memberships_principal').on(
      table.namespaceId,
      table.principalKind,
      table.principalId
    ),
    index('idx_namespace_memberships_active_principal')
      .on(table.principalKind, table.principalId, table.namespaceId)
      .where(sql`${table.status} = 'active'`),
    index('idx_namespace_memberships_active_namespace')
      .on(table.namespaceId, table.role)
      .where(sql`${table.status} = 'active'`),
    check(
      'namespace_memberships_principal_kind_check',
      sql`${table.principalKind} IN ('human', 'agent', 'service')`
    ),
    check(
      'namespace_memberships_role_check',
      sql`${table.role} IN ('owner', 'admin', 'editor', 'viewer')`
    ),
    check('namespace_memberships_status_check', sql`${table.status} IN ('active', 'revoked')`),
    check(
      'namespace_memberships_owner_human_check',
      sql`${table.role} <> 'owner' OR ${table.principalKind} = 'human'`
    ),
    check(
      'namespace_memberships_revocation_check',
      sql`(${table.status} = 'active' AND ${table.revokedAt} IS NULL) OR (${table.status} = 'revoked' AND ${table.revokedAt} IS NOT NULL)`
    ),
  ]
);

/** Project-scoped guest authority, isolated from namespace membership. */
export const projectGrants = pgTable(
  'project_grants',
  {
    grantId: text('grant_id').primaryKey(),
    projectId: text('project_id').notNull(),
    namespaceId: text('namespace_id').notNull(),
    principalKind: text('principal_kind').notNull(),
    principalId: text('principal_id').notNull(),
    role: text('role').notNull(),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      columns: [table.projectId, table.namespaceId],
      foreignColumns: [projects.projectId, projects.namespaceId],
      name: 'project_grants_project_namespace_fk',
    }).onDelete('cascade'),
    uniqueIndex('uq_project_grants_principal').on(
      table.projectId,
      table.principalKind,
      table.principalId
    ),
    index('idx_project_grants_active_principal')
      .on(table.principalKind, table.principalId, table.projectId)
      .where(sql`${table.status} = 'active'`),
    index('idx_project_grants_active_project')
      .on(table.projectId, table.role)
      .where(sql`${table.status} = 'active'`),
    check(
      'project_grants_principal_kind_check',
      sql`${table.principalKind} IN ('human', 'agent', 'service')`
    ),
    check('project_grants_role_check', sql`${table.role} IN ('admin', 'editor', 'viewer')`),
    check('project_grants_status_check', sql`${table.status} IN ('active', 'revoked')`),
    check(
      'project_grants_expiry_check',
      sql`${table.expiresAt} IS NULL OR ${table.expiresAt} > ${table.createdAt}`
    ),
    check(
      'project_grants_revocation_check',
      sql`(${table.status} = 'active' AND ${table.revokedAt} IS NULL) OR (${table.status} = 'revoked' AND ${table.revokedAt} IS NOT NULL)`
    ),
  ]
);

/**
 * Recipient-bound invitation to namespace membership or one project grant.
 *
 * `project_id = null` identifies a namespace invitation. The raw invitation
 * secret is never stored; callers persist only a one-way token hash. Owner is
 * deliberately excluded because ownership changes use the transfer workflow.
 */
export const collaborationInvitations = pgTable(
  'collaboration_invitations',
  {
    invitationId: text('invitation_id').primaryKey(),
    namespaceId: text('namespace_id')
      .notNull()
      .references(() => namespaces.namespaceId, { onDelete: 'restrict' }),
    projectId: text('project_id'),
    recipientUserId: text('recipient_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    recipientEmail: text('recipient_email'),
    role: text('role').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    status: text('status').notNull().default('pending'),
    createdByPrincipalKind: text('created_by_principal_kind').notNull(),
    createdByPrincipalId: text('created_by_principal_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    acceptedByUserId: text('accepted_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    expiredAt: timestamp('expired_at', { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      columns: [table.projectId, table.namespaceId],
      foreignColumns: [projects.projectId, projects.namespaceId],
      name: 'collaboration_invitations_project_namespace_fk',
    }).onDelete('cascade'),
    uniqueIndex('uq_collaboration_invitations_pending_user')
      .on(table.namespaceId, sql`COALESCE(${table.projectId}, '')`, table.recipientUserId)
      .where(sql`${table.status} = 'pending' AND ${table.recipientUserId} IS NOT NULL`),
    uniqueIndex('uq_collaboration_invitations_pending_email')
      .on(table.namespaceId, sql`COALESCE(${table.projectId}, '')`, table.recipientEmail)
      .where(sql`${table.status} = 'pending' AND ${table.recipientEmail} IS NOT NULL`),
    index('idx_collaboration_invitations_pending_user')
      .on(table.recipientUserId, table.expiresAt)
      .where(sql`${table.status} = 'pending' AND ${table.recipientUserId} IS NOT NULL`),
    index('idx_collaboration_invitations_pending_email')
      .on(table.recipientEmail, table.expiresAt)
      .where(sql`${table.status} = 'pending' AND ${table.recipientEmail} IS NOT NULL`),
    index('idx_collaboration_invitations_pending_target')
      .on(table.namespaceId, table.projectId, table.expiresAt)
      .where(sql`${table.status} = 'pending'`),
    check(
      'collaboration_invitations_recipient_check',
      sql`${table.recipientUserId} IS NOT NULL OR ${table.recipientEmail} IS NOT NULL`
    ),
    check(
      'collaboration_invitations_email_check',
      sql`${table.recipientEmail} IS NULL OR (${table.recipientEmail} = lower(btrim(${table.recipientEmail})) AND length(${table.recipientEmail}) > 0)`
    ),
    check(
      'collaboration_invitations_principal_kind_check',
      sql`${table.createdByPrincipalKind} IN ('human', 'agent', 'service')`
    ),
    check(
      'collaboration_invitations_role_check',
      sql`${table.role} IN ('admin', 'editor', 'viewer')`
    ),
    check(
      'collaboration_invitations_status_check',
      sql`${table.status} IN ('pending', 'accepted', 'revoked', 'expired')`
    ),
    check('collaboration_invitations_expiry_check', sql`${table.expiresAt} > ${table.createdAt}`),
    check(
      'collaboration_invitations_recipient_acceptance_check',
      sql`${table.recipientUserId} IS NULL OR ${table.acceptedByUserId} IS NULL OR ${table.recipientUserId} = ${table.acceptedByUserId}`
    ),
    check(
      'collaboration_invitations_lifecycle_check',
      sql`(${table.status} = 'pending' AND ${table.acceptedAt} IS NULL AND ${table.acceptedByUserId} IS NULL AND ${table.revokedAt} IS NULL AND ${table.expiredAt} IS NULL)
        OR (${table.status} = 'accepted' AND ${table.acceptedAt} IS NOT NULL AND ${table.acceptedByUserId} IS NOT NULL AND ${table.revokedAt} IS NULL AND ${table.expiredAt} IS NULL)
        OR (${table.status} = 'revoked' AND ${table.acceptedAt} IS NULL AND ${table.acceptedByUserId} IS NULL AND ${table.revokedAt} IS NOT NULL AND ${table.expiredAt} IS NULL)
        OR (${table.status} = 'expired' AND ${table.acceptedAt} IS NULL AND ${table.acceptedByUserId} IS NULL AND ${table.revokedAt} IS NULL AND ${table.expiredAt} IS NOT NULL)`
    ),
  ]
);

export type NamespaceMembershipRecord = typeof namespaceMemberships.$inferSelect;
export type NamespaceMembershipInsert = typeof namespaceMemberships.$inferInsert;
export type ProjectGrantRecord = typeof projectGrants.$inferSelect;
export type ProjectGrantInsert = typeof projectGrants.$inferInsert;
export type CollaborationInvitationRecord = typeof collaborationInvitations.$inferSelect;
export type CollaborationInvitationInsert = typeof collaborationInvitations.$inferInsert;

// ═══════════════════════════════════════════════════════════════════════════
// accounts: OAuth Provider Records (many-to-one with users)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * OAuth provider accounts linked to users.
 *
 * Multiple accounts can map to the same user when emails match
 * across providers (auto-linking).
 */
export const accounts = pgTable(
  'accounts',
  {
    /** Unique ID: "acct_" + nanoid(12) */
    id: text('id').primaryKey(),

    /** The user this account belongs to */
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),

    /** OAuth provider name (e.g., 'github', 'google') */
    provider: text('provider').notNull(),

    /** User ID from the OAuth provider */
    providerAccountId: text('provider_account_id').notNull(),

    /** Creation time */
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    providerUniqueIdx: uniqueIndex('idx_accounts_provider').on(
      table.provider,
      table.providerAccountId
    ),
    userIdx: index('idx_accounts_user').on(table.userId),
  })
);

export type AccountRecord = typeof accounts.$inferSelect;
export type AccountInsert = typeof accounts.$inferInsert;

// ═══════════════════════════════════════════════════════════════════════════
// leaves: Application Layer (Owns Constraints)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Leaf stores application-layer data: constraints, output, validation.
 *
 * Key insight: Same commit can have multiple leaves with different constraints.
 *
 * JSONB columns:
 * - constraints: Constraint[]
 * - config: LeafConfig
 * - assertions: Assertion[]
 */
export const leaves = pgTable(
  'leaves',
  {
    /** Unique ID: "leaf_" + nanoid(12) */
    id: text('id').primaryKey(),

    /**
     * The commit this leaf uses for knowledge.
     *
     * Fix 14 (no-fk note): No foreign key is declared here intentionally.
     * Leaves can reference commits from the CommitV2 storage,
     * so a single FK to one table would be incorrect. Application-level
     * validation (in the leaves query layer) is responsible for confirming that
     * the referenced commit exists before creating or updating a leaf.
     */
    commitHash: text('commit_hash').notNull(),

    /** Output type: 'deploy_agent' | 'tweet' | 'linkedin' | etc. */
    type: text('type').notNull(),

    /** Human-readable title */
    title: text('title'),

    // ─────────────────────────────────────────────────────────────────────────
    // Constraints (NOW OWNED BY LEAF)
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * Validation rules for output
     * Array of RequireConstraint | ExcludeConstraint
     */
    constraints: jsonb('constraints')
      .notNull()
      .$type<
        Array<{
          id: string;
          type: 'require' | 'exclude';
          match_mode: 'exact' | 'semantic';
          value: string;
          description?: string;
          /** Tree-based source reference */
          source_tree?: { tree_type: string; slot_key?: string };
          reason?: string;
        }>
      >()
      .default([]),

    // ─────────────────────────────────────────────────────────────────────────
    // Configuration
    // ─────────────────────────────────────────────────────────────────────────

    /** Leaf-specific config */
    config: jsonb('config')
      .notNull()
      .$type<{
        prompt_template?: string;
        model?: string;
        max_tokens?: number;
        [key: string]: unknown;
      }>()
      .default({}),

    // ─────────────────────────────────────────────────────────────────────────
    // Output
    // ─────────────────────────────────────────────────────────────────────────

    /** Generated content */
    output: text('output'),

    /** When output was generated */
    generatedAt: timestamp('generated_at', { withTimezone: true }),

    // ─────────────────────────────────────────────────────────────────────────
    // Validation
    // ─────────────────────────────────────────────────────────────────────────

    /** Validation results (local Generate & Verify / Re-validate) */
    assertions:
      jsonb('assertions').$type<
        Array<{
          id: string;
          constraint_id: string;
          passed: boolean;
          details: string;
          lesson?: string;
        }>
      >(),

    /** Runner evaluation results (written back by Runner ingest) */
    runnerAssertions:
      jsonb('runner_assertions').$type<
        Array<{
          id: string;
          constraint_id: string;
          passed: boolean;
          details: string;
          lesson?: string;
        }>
      >(),

    // ─────────────────────────────────────────────────────────────────────────
    // Metadata
    // ─────────────────────────────────────────────────────────────────────────

    /** Project ID */
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),

    /** Creation time */
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),

    /** Creator */
    createdBy: text('created_by'),
  },
  (table) => ({
    commitIdx: index('idx_leaves_commit').on(table.commitHash),
    projectIdx: index('idx_leaves_project').on(table.projectId),
    typeIdx: index('idx_leaves_type').on(table.type),
  })
);

// ═══════════════════════════════════════════════════════════════════════════
// leaf_history: Generation History
// ═══════════════════════════════════════════════════════════════════════════

/**
 * LeafHistory stores a snapshot of each generation for a Leaf.
 *
 * Each time a Leaf generates output, a history entry is created.
 * This allows viewing and restoring previous outputs.
 */
export const leafHistory = pgTable(
  'leaf_history',
  {
    /** Unique ID: "lhist_" + nanoid(12) */
    id: text('id').primaryKey(),

    /** The leaf this history belongs to */
    leafId: text('leaf_id')
      .notNull()
      .references(() => leaves.id, { onDelete: 'cascade' }),

    /** Generated output content */
    output: text('output').notNull(),

    /** Configuration used for this generation */
    config: jsonb('config').notNull().$type<{
      prompt_template?: string;
      model?: string;
      max_tokens?: number;
      [key: string]: unknown;
    }>(),

    /** LLM model used for generation */
    model: text('model').notNull(),

    /** When this output was generated */
    generatedAt: timestamp('generated_at', { withTimezone: true }).notNull().defaultNow(),

    /** Who triggered this generation */
    createdBy: text('created_by'),

    /** Attempt number within a generation cycle (1 = first attempt) */
    attemptNumber: integer('attempt_number').notNull().default(1),

    /** The actual prompt sent to LLM */
    promptUsed: text('prompt_used'),
  },
  (table) => ({
    leafIdx: index('idx_leaf_history_leaf').on(table.leafId),
    generatedAtIdx: index('idx_leaf_history_generated_at').on(table.generatedAt),
  })
);

// ═══════════════════════════════════════════════════════════════════════════
// materials: Raw Imported Source Objects
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Material stores raw imported source text that can be pinned with PinType "import".
 */
export const materials = pgTable(
  'materials',
  {
    /** Unique ID: "mat_" + 12 hex chars */
    id: text('id').primaryKey(),

    /** Which project owns this material */
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),

    /** Source class: document, url, or platform export */
    sourceType: text('source_type').notNull(),

    /** Human-readable title */
    title: text('title'),

    /** Original uploaded filename, when applicable */
    filename: text('filename'),

    /** Original MIME type, when applicable */
    mimeType: text('mime_type'),

    /** Parsed plain text or markdown content */
    contentText: text('content_text').notNull(),

    /** Hash of the parsed content or source bytes */
    contentHash: text('content_hash').notNull(),

    /** Parser/source metadata */
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),

    /** Approximate token count for prompt budgeting */
    tokenEstimate: integer('token_estimate').notNull().default(0),

    /** When the material was imported */
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),

    /** Soft archive timestamp; archived materials are hidden from source candidate lists */
    archivedAt: timestamp('archived_at', { withTimezone: true }),

    /** Who imported it */
    createdBy: text('created_by'),
  },
  (table) => ({
    projectIdx: index('idx_materials_project').on(table.projectId),
    createdAtIdx: index('idx_materials_created_at').on(table.createdAt),
    archivedAtIdx: index('idx_materials_archived_at').on(table.archivedAt),
    uniqueMaterial: uniqueIndex('idx_materials_unique_hash').on(table.projectId, table.contentHash),
  })
);

// ═══════════════════════════════════════════════════════════════════════════
// pins: Source Selection Mechanism
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Pin marks items as selected for commit sources and conversation context.
 *
 * One mechanism, dual purpose:
 * 1. Commit: pinned items become sources for next commit
 * 2. Conversation: pinned items become LLM background context
 */
export const pins = pgTable(
  'pins',
  {
    /** Unique ID: "pin_" + nanoid(12) */
    id: text('id').primaryKey(),

    /** Which project this pin belongs to */
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),

    /** Type of pinned item: 'conversation' | 'conversation_turn' | 'leaf' | 'import' */
    type: text('type').notNull(),

    /** ID of the pinned item */
    refId: text('ref_id').notNull(),

    /**
     * For leaf pins: which assertions to include
     * null = include all assertions with lessons
     */
    selectedAssertionIds: jsonb('selected_assertion_ids').$type<string[]>(),

    /** When pinned */
    pinnedAt: timestamp('pinned_at', { withTimezone: true }).notNull().defaultNow(),

    /** Who pinned it */
    pinnedBy: text('pinned_by'),
  },
  (table) => ({
    projectIdx: index('idx_pins_project').on(table.projectId),
    /** Ensure unique pin per project + type + ref */
    uniquePin: uniqueIndex('idx_pins_unique').on(table.projectId, table.type, table.refId),
  })
);

// ═══════════════════════════════════════════════════════════════════════════
// conversation_contexts: Per-conversation Context Customization
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Stores per-conversation context configuration.
 *
 * Each conversation can customize which pins are included in its LLM context.
 * Default (no row): no project pins.
 */
export const conversationContexts = pgTable('conversation_contexts', {
  /** The conversation this config belongs to */
  conversationId: text('conversation_id')
    .primaryKey()
    .references(() => conversations.conversationId, { onDelete: 'cascade' }),

  /**
   * Which pins to include in context
   * null = use all project pins
   * [] = no pins (fresh start)
   * [...ids] = specific pins only
   */
  selectedPinIds: jsonb('selected_pin_ids').$type<string[] | null>(),

  /** Last update time */
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// ═══════════════════════════════════════════════════════════════════════════
// leaf_output_edits: User Edit Tracking (Item 17 — Constraint Reverse Learning)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Tracks when a user manually edits a Leaf's output.
 * Each row stores the before/after text so the reverse-learning
 * pipeline can discover implicit constraints from edit patterns.
 */
export const leafOutputEdits = pgTable(
  'leaf_output_edits',
  {
    /** Unique ID: "ledit_" + uuid-slice */
    id: text('id').primaryKey(),

    /** The leaf whose output was edited */
    leafId: text('leaf_id')
      .notNull()
      .references(() => leaves.id, { onDelete: 'cascade' }),

    /**
     * Project for easy querying (denormalized from leafId's leaf row).
     *
     * Fix 19 (no-fk note): The FK to projects is intentionally omitted here.
     * Cascade integrity flows through leafId → leaves.id ON DELETE CASCADE,
     * which in turn cascades from projects. Adding a redundant FK to projects
     * would require explicit ordering during deletion and provides no additional
     * safety beyond what the leafId FK already guarantees.
     */
    projectId: text('project_id').notNull(),

    /** The output text before the edit */
    originalOutput: text('original_output').notNull(),

    /** The output text after the user's edit */
    modifiedOutput: text('modified_output').notNull(),

    /** When the edit was made */
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    leafIdx: index('idx_leaf_output_edits_leaf').on(table.leafId),
    projectIdx: index('idx_leaf_output_edits_project').on(table.projectId),
  })
);

// ═══════════════════════════════════════════════════════════════════════════
// Type Exports (for use in queries)
// ═══════════════════════════════════════════════════════════════════════════

export type LeafRecord = typeof leaves.$inferSelect;
export type LeafInsert = typeof leaves.$inferInsert;

export type LeafHistoryRecord = typeof leafHistory.$inferSelect;
export type LeafHistoryInsert = typeof leafHistory.$inferInsert;

export type MaterialRecord = typeof materials.$inferSelect;
export type MaterialInsert = typeof materials.$inferInsert;

export type PinRecord = typeof pins.$inferSelect;
export type PinInsert = typeof pins.$inferInsert;

export type ConversationContextRecord = typeof conversationContexts.$inferSelect;
export type ConversationContextInsert = typeof conversationContexts.$inferInsert;

export type LeafOutputEditRecord = typeof leafOutputEdits.$inferSelect;
export type LeafOutputEditInsert = typeof leafOutputEdits.$inferInsert;

// ═══════════════════════════════════════════════════════════════════════════
// api_keys: Authentication
// ═══════════════════════════════════════════════════════════════════════════

/**
 * API keys for authenticating API requests.
 *
 * The full key value is only shown once at creation.
 * We store a SHA-256 hash for verification and a short prefix for display.
 */
export const apiKeys = pgTable(
  'api_keys',
  {
    /** Unique ID: "ak_" + nanoid(12) */
    id: text('id').primaryKey(),

    /** First 8 chars of the key value for display */
    keyPrefix: text('key_prefix').notNull(),

    /** SHA-256 hash of the full key value */
    keyHash: text('key_hash').notNull(),

    /** Human-readable label */
    name: text('name').notNull(),

    /** Project scope (null = user-level key, can access all user's projects) */
    projectId: text('project_id').references(() => projects.projectId, {
      onDelete: 'cascade',
    }),

    /** Human Credential namespace scope (mutually exclusive with projectId). */
    namespaceId: text('namespace_id').references(() => namespaces.namespaceId, {
      onDelete: 'cascade',
    }),

    /** Owner user ID. null = legacy key (AUTH_DISABLED era) */
    userId: text('user_id'),

    /** Trusted principal kind; legacy credentials migrate to human. */
    principalKind: text('principal_kind').notNull().default('human'),

    /** Authenticator/purpose kind; Session credentials live in the sessions table. */
    credentialKind: text('credential_kind').notNull().default('api_key'),

    /** Stored human delegation for machine actors. */
    delegatorUserId: text('delegator_user_id'),

    /** Closed Transition capabilities; no implicit grants for legacy credentials. */
    transitionScopes: jsonb('transition_scopes').$type<string[]>().notNull().default([]),

    /** Creation time */
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),

    /** Last usage time */
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),

    /** Optional hard expiry. */
    expiresAt: timestamp('expires_at', { withTimezone: true }),

    /** Revocation time (soft delete) */
    revokedAt: timestamp('revoked_at', { withTimezone: true }),

    /** Stable reason captured on first revocation. */
    revocationReason: text('revocation_reason'),
  },
  (table) => ({
    keyHashIdx: uniqueIndex('idx_api_keys_hash').on(table.keyHash),
    projectIdx: index('idx_api_keys_project').on(table.projectId),
    namespaceIdx: index('idx_api_keys_namespace').on(table.namespaceId),
    principalKindCheck: check(
      'api_keys_principal_kind_check',
      sql`${table.principalKind} IN ('human', 'agent', 'service')`
    ),
    credentialKindCheck: check(
      'api_keys_credential_kind_check',
      sql`${table.credentialKind} IN ('api_key', 'pat', 'mcp', 'agent', 'service')`
    ),
    resourceScopeCheck: check(
      'api_keys_resource_scope_check',
      sql`${table.projectId} IS NULL OR ${table.namespaceId} IS NULL`
    ),
    machineProjectScopeCheck: check(
      'api_keys_machine_project_scope_check',
      sql`${table.principalKind} = 'human' OR ${table.projectId} IS NOT NULL OR ${table.revokedAt} IS NOT NULL`
    ),
    transitionScopesArrayCheck: check(
      'api_keys_transition_scopes_array_check',
      sql`jsonb_typeof(${table.transitionScopes}) = 'array'`
    ),
    transitionScopesClosedCheck: check(
      'api_keys_transition_scopes_closed_check',
      sql`${table.transitionScopes} <@ '["transition:propose","transition:inspect","transition:verify","transition:statement:issue","transition:decide:accept","transition:decide:override","transition:decide:reject","transition:commit:create","transition:ref:advance"]'::jsonb`
    ),
  })
);

export const repositoryAgentDelegations = pgTable('repository_agent_delegations', {
  keyId: text('key_id')
    .primaryKey()
    .references(() => apiKeys.id, { onDelete: 'cascade' }),
  clientId: text('client_id').notNull(),
  revision: integer('revision').notNull().default(1),
  branch: text('branch').notNull(),
  branchOnly: boolean('branch_only').notNull(),
  mode: text('mode').$type<'read' | 'prepare' | 'commit'>().notNull(),
});

export type ApiKeyRecord = typeof apiKeys.$inferSelect;
export type ApiKeyInsert = typeof apiKeys.$inferInsert;

// ═══════════════════════════════════════════════════════════════════════════
// share_tokens: Share Links
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Share tokens grant read-only access to specific entities via URL.
 */
export const shareTokens = pgTable(
  'share_tokens',
  {
    /** Unique ID: "share_" + nanoid(12) */
    id: text('id').primaryKey(),

    /** Random URL-safe token for the share link */
    token: text('token').notNull(),

    /** Entity type being shared */
    entityType: text('entity_type').notNull(),

    /** ID of the shared entity */
    entityId: text('entity_id').notNull(),

    /** Associated project */
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),

    /** Who created the share link */
    createdBy: text('created_by'),

    /** Creation time */
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),

    /** Expiration time (null = never) */
    expiresAt: timestamp('expires_at', { withTimezone: true }),

    /** Revocation time (soft delete) */
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => ({
    tokenIdx: uniqueIndex('idx_share_tokens_token').on(table.token),
    entityIdx: index('idx_share_tokens_entity').on(table.entityType, table.entityId),
    projectIdx: index('idx_share_tokens_project').on(table.projectId),
  })
);

export type ShareTokenRecord = typeof shareTokens.$inferSelect;
export type ShareTokenInsert = typeof shareTokens.$inferInsert;

// ═══════════════════════════════════════════════════════════════════════════
// webhooks: Event Subscription System
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Webhooks for subscribing to T3X events.
 *
 * Receives POST callbacks when events occur (commit.created, merge.completed, etc.).
 * Secret is stored as plaintext (needed for HMAC signing).
 */
export const webhooks = pgTable(
  'webhooks',
  {
    /** Unique ID: "wh_" + nanoid(12) */
    webhookId: text('webhook_id').primaryKey(),

    /** Project scope (null = global — receives events from all projects) */
    projectId: text('project_id').references(() => projects.projectId, {
      onDelete: 'cascade',
    }),

    /** Target URL to receive POST callbacks */
    url: text('url').notNull(),

    /** List of event types to subscribe to (JSONB) */
    events: jsonb('events').notNull().$type<string[]>(),

    /** Secret for HMAC-SHA256 signature (null = no signing) */
    secret: text('secret'),

    /**
     * Whether the webhook is active.
     *
     * Fix 13: Stored as INTEGER (1 = active, 0 = inactive) to match the
     * project-wide integer-boolean convention (see branches.isCurrent).
     *
     * NOTE: Databases created before this fix used TEXT DEFAULT 'true'. A
     * migration is required for existing deployments:
     *   -- For PostgreSQL:
     *   ALTER TABLE webhooks ALTER COLUMN active TYPE INTEGER
     *     USING (CASE WHEN active = 'true' THEN 1 ELSE 0 END);
     *   ALTER TABLE webhooks ALTER COLUMN active SET DEFAULT 1;
     */
    active: integer('active').notNull().default(1),

    /** Creation time */
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),

    /** Last update time */
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    projectIdx: index('idx_webhooks_project').on(table.projectId),
    activeIdx: index('idx_webhooks_active').on(table.active),
  })
);

export type WebhookRecord = typeof webhooks.$inferSelect;
export type WebhookInsert = typeof webhooks.$inferInsert;

// ═══════════════════════════════════════════════════════════════════════════
// drafts: Workbench / Pre-commit Working Area
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Draft is a pre-commit workspace (like Git's working directory).
 *
 * Users compose nodes, add constraints, preview output, then commit.
 * Status lifecycle: editing → committed | abandoned.
 *
 * JSONB columns:
 * - nodes_json: DraftNode[]
 * - constraints_json: DraftConstraint[]
 */
export const drafts = pgTable(
  'drafts',
  {
    /** Unique ID: "draft_" + nanoid(12) */
    id: text('id').primaryKey(),

    /** Project ID */
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),

    /** Human-readable title */
    title: text('title').notNull(),

    /** Optional goal/intent description */
    goal: text('goal'),

    /** Parent commit to build upon */
    parentCommitHash: text('parent_commit_hash'),

    /** Source draft ID if forked from a committed draft */
    forkedFrom: text('forked_from'),

    /** Editable nodes (DraftNode[]) */
    nodesJson: jsonb('nodes_json')
      .notNull()
      .$type<
        Array<{
          id: string;
          text: string;
          origin:
            | { type: 'extracted'; segment_id: string }
            | { type: 'selected' }
            | { type: 'manual' };
          source?: {
            conversation_id: string;
            conversation_title?: string;
            turn_hash: string;
            role: string;
            start_char: number;
            end_char: number;
          };
          position: number;
          included: boolean;
        }>
      >()
      .default([]),

    /** Editable constraints (DraftConstraint[]) */
    constraintsJson: jsonb('constraints_json')
      .notNull()
      .$type<
        Array<{
          id: string;
          type: 'require' | 'exclude';
          match_mode: 'exact' | 'semantic';
          value: string;
          reason?: string;
        }>
      >()
      .default([]),

    /** Free-form instructions for generation */
    instructions: text('instructions'),

    /** Leaf type for preview generation */
    previewType: text('preview_type'),

    /** Cached preview output */
    previewOutput: text('preview_output'),

    /** When preview was generated */
    previewGeneratedAt: timestamp('preview_generated_at', { withTimezone: true }),

    /** Lifecycle status: 'editing' | 'committed' | 'abandoned' */
    status: text('status').notNull().default('editing'),

    /** Commit hash after committing */
    committedAs: text('committed_as'),

    /** Leaf ID created on commit */
    committedLeafId: text('committed_leaf_id'),

    /** Target branch for commit */
    targetBranch: text('target_branch').notNull().default('main'),

    /** Stable Workspace ID for Project Workspaces staged state */
    workspaceId: text('workspace_id'),

    /** Server-derived owner of this private Workspace. Null only for legacy/local rows. */
    ownerPrincipalKind: text('owner_principal_kind'),
    ownerPrincipalId: text('owner_principal_id'),

    /** Current Workspace staged state */
    workspaceStateJson: jsonb('workspace_state_json').$type<Record<string, unknown>>(),

    /** Optimistic lock revision counter */
    revision: integer('revision').notNull().default(1),

    /** LLM extraction mode: 'deterministic' | 'llm' */
    extractionMode: text('extraction_mode'),

    /** SemanticPoint[] (only when extraction_mode === 'llm') */
    semanticPointsJson: jsonb('semantic_points_json'),

    /** ExtractionCursor (only when extraction_mode === 'llm') */
    extractionCursorJson: jsonb('extraction_cursor_json'),

    /** Creation time */
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),

    /** Last update time */
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  (table) => ({
    projectIdx: index('idx_drafts_project').on(table.projectId),
    statusIdx: index('idx_drafts_status').on(table.status),
    workspaceIdx: uniqueIndex('idx_drafts_workspace')
      .on(table.projectId, table.workspaceId)
      .where(sql`${table.workspaceId} IS NOT NULL`),
    openWorkspaceBranchOwnerIdx: uniqueIndex('idx_drafts_open_workspace_branch_owner')
      .on(table.projectId, table.targetBranch, table.ownerPrincipalKind, table.ownerPrincipalId)
      .where(
        sql`${table.workspaceId} IS NOT NULL AND ${table.ownerPrincipalKind} IS NOT NULL AND ${table.ownerPrincipalId} IS NOT NULL AND ${table.status} <> 'abandoned' AND COALESCE(${table.workspaceStateJson}->>'status', 'draft') <> 'committed'`
      ),
    ownerPairCheck: check(
      'drafts_owner_pair_check',
      sql`(${table.ownerPrincipalKind} IS NULL) = (${table.ownerPrincipalId} IS NULL)`
    ),
    ownerKindCheck: check(
      'drafts_owner_kind_check',
      sql`${table.ownerPrincipalKind} IS NULL OR ${table.ownerPrincipalKind} IN ('human', 'agent', 'service')`
    ),
  })
);

export const workspaceChatThreads = pgTable(
  'workspace_chat_threads',
  {
    draftId: text('draft_id')
      .notNull()
      .references(() => drafts.id, { onDelete: 'cascade' }),
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.conversationId, { onDelete: 'cascade' }),
    archived: boolean('archived').notNull().default(false),
  },
  (table) => [
    primaryKey({ columns: [table.draftId, table.conversationId] }),
    index('idx_workspace_chat_conversation').on(table.conversationId),
  ]
);

export type DraftRecord = typeof drafts.$inferSelect;
export type DraftInsert = typeof drafts.$inferInsert;

// ═══════════════════════════════════════════════════════════════════════════
// recipes: Workflow Recipes
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Recipes define automated workflows triggered by T3X events.
 *
 * Each recipe has a trigger (event + optional filter) and a sequence of steps
 * (send_webhook, run_eval, export_report) that execute when the event fires.
 */
export const recipes = pgTable('recipes', {
  id: text('id').primaryKey(), // recipe_{nanoid}
  project_id: text('project_id')
    .notNull()
    .references(() => projects.projectId, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description'),
  trigger: jsonb('trigger').notNull().$type<{
    event: string; // e.g. 'merge.completed', 'leaf.generated', 'commit.created'
    filter?: Record<string, string>; // optional event field filters
  }>(),
  steps: jsonb('steps').notNull().$type<
    Array<{
      action: 'send_webhook' | 'run_eval' | 'export_report' | 'auto_commit_draft';
      config: Record<string, unknown>;
    }>
  >(),
  enabled: boolean('enabled').notNull().default(true),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export type RecipeRecord = typeof recipes.$inferSelect;
export type RecipeInsert = typeof recipes.$inferInsert;

// ═══════════════════════════════════════════════════════════════════════════
// notifications: Persistent notification system (Item 16)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Persistent notifications for proactive alerts.
 *
 * Events:
 * - commit.created: New knowledge committed
 * - merge.completed: Merge finished
 * - leaf.generated: Leaf output generated
 * - leaf.stale: Leaf references outdated commit
 * - conflict.detected: Conflicting knowledge found
 * - info: General information
 */
export const notifications = pgTable(
  'notifications',
  {
    /** Unique ID: "notif_" + uuid-slice */
    id: text('id').primaryKey(),

    /** Notification type */
    type: text('type').notNull(),

    /** Short title */
    title: text('title').notNull(),

    /** Detailed message */
    message: text('message').notNull(),

    /** Associated project (nullable for system-wide notifications) */
    projectId: text('project_id'),

    /** Reference ID for linking to the source entity (commit hash, leaf id, etc.) */
    refId: text('ref_id'),

    /** Read status */
    read: boolean('read').notNull().default(false),

    /** When the notification was created */
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    projectIdx: index('idx_notifications_project').on(table.projectId),
    readIdx: index('idx_notifications_read').on(table.read),
    createdAtIdx: index('idx_notifications_created').on(table.createdAt),
  })
);

export type NotificationRecord = typeof notifications.$inferSelect;
export type NotificationInsert = typeof notifications.$inferInsert;

// ═══════════════════════════════════════════════════════════════════════════
// yops_log: Append-only YOps Records (T3X dialect)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Append-only log of SourcedYOps produced during extraction and editing.
 *
 * Every op in the `yops` JSONB array MUST have a `source` field with
 * type ∈ {'llm','human'} — enforced by DB check constraint
 * `yops_log_source_required`, installed inline by `adapters/postgres.ts` so
 * legacy rows are backfilled before the constraint is added.
 *
 * Row-level `source` text column (values: 'pipeline'|'manual'|'answer'|
 * 'collapse'|'compress') is a separate, coarser provenance tag. Per-op
 * `source.type` is the fine-grained truth, but the row-level column is still
 * load-bearing for compression-v2 (which checks `source === 'manual'`) and
 * the OpenAPI contract. Treat them as two distinct concepts, not duplicates.
 */
export const yopsLog = pgTable(
  'yops_log',
  {
    /** Unique ID: "yl_" + nanoid(12) */
    id: text('id').primaryKey(),

    /** Conversation this yops entry belongs to */
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.conversationId, { onDelete: 'cascade' }),

    /** Project this yops entry belongs to */
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),

    /** YOps source: 'pipeline' | 'manual' | 'answer' | 'collapse' | 'compress' */
    source: text('source').notNull(),

    /** Turn hash (only for pipeline source) */
    turnHash: text('turn_hash'),

    /** The YOps content (JSONB) */
    yops: jsonb('yops').notNull(),

    /** Which model produced this extraction (for pipeline source) */
    model: text('model'),

    /** When this yops entry was recorded */
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),

    // ── V2 columns ──

    /** Per-conversation auto-increment version number */
    version: integer('version'),

    /** Pipeline state at time of recording */
    pipelineState: text('pipeline_state'),

    /** Gate check result (Step 5 VALIDATE) */
    gateResultJson: jsonb('gate_result_json'),

    /** Extensible metadata */
    metadata: jsonb('metadata'),

    /** Topic ID for multi-topic conversations */
    topicId: text('topic_id'),

    /**
     * Marks an entry obsolete within the active draft (uncommitted)
     * window. NULL = active. Set by `supersedeActiveLLMSuggestions`
     * when a non-WebUI caller passes `replaceActiveLLMDraft: true`,
     * by `supersedeActiveUncommittedYOpsLogEntries` on an explicit
     * Replace (active_dirty Apply with `replaceActiveScript`), or by
     * `supersedeYOpsLogEntryForRepair` on a Repair flow. The WebUI
     * staged-Extract Apply path no longer triggers supersede — it
     * appends. Never set on committed entries — once an id appears
     * in a CommitV2 application consumption record it is part of the
     * immutable baseline and must stay `superseded_at = NULL` forever.
     * The CommitV2 insert path rejects rows whose `superseded_at IS NOT NULL`.
     */
    supersededAt: timestamp('superseded_at', { withTimezone: true }),
  },
  (table) => ({
    convIdx: index('idx_yops_log_conv').on(table.conversationId, table.createdAt),
    projectIdx: index('idx_yops_log_project').on(table.projectId),
    /**
     * Partial index for the hot path: replay the active draft, which
     * filters by conversation + WHERE superseded_at IS NULL. Skipped
     * for the audit / GET-all path which doesn't filter on supersede.
     */
    activeConvIdx: index('idx_yops_log_active')
      .on(table.conversationId)
      .where(sql`${table.supersededAt} IS NULL`),
    // Source enforcement — mirrors the inline auto-migrate in adapters/postgres.ts.
    // Uses jsonb_path_exists because Postgres CHECK forbids subqueries.
    sourceRequired: check(
      'yops_log_source_required',
      sql`
        jsonb_typeof(${table.yops}) = 'array'
        AND NOT jsonb_path_exists(
          ${table.yops},
          '$[*] ? (!exists(@.source) || !(@.source.type == "llm" || @.source.type == "human"))'
        )
      `
    ),
  })
);

export type YOpsLogRecord = typeof yopsLog.$inferSelect;
export type YOpsLogInsert = typeof yopsLog.$inferInsert;

// ═══════════════════════════════════════════════════════════════════════════
// Topics: Multi-topic Conversations
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Tracks distinct topics within a conversation.
 *
 * Each extraction can target a specific topic. The topic name
 * is auto-synced to the root tree type during extraction.
 */
export const topics = pgTable(
  'topics',
  {
    /** Unique ID: "topic_" + nanoid(12) */
    id: text('id').primaryKey(),

    /** Conversation this topic belongs to */
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.conversationId, { onDelete: 'cascade' }),

    /** Project for easy querying */
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),

    /** Topic display name (synced to root tree type) */
    name: text('name').notNull(),

    /** Status: active, archived */
    status: text('status').notNull().default('active'),

    /** When this topic was created */
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    convIdx: index('idx_topics_conv').on(table.conversationId),
    projectIdx: index('idx_topics_project').on(table.projectId),
  })
);

export type TopicRecord = typeof topics.$inferSelect;
export type TopicInsert = typeof topics.$inferInsert;

// ═══════════════════════════════════════════════════════════════════════════
// State index (cross-conversation entity/topic graph)
// ═══════════════════════════════════════════════════════════════════════════

export const knowledgeNodes = pgTable(
  'knowledge_nodes',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    type: text('type').notNull().default('topic'),
    summary: text('summary'),
    memberCount: integer('member_count').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    projectIdx: index('idx_kn_project').on(table.projectId),
  })
);

export type KnowledgeNodeRecord = typeof knowledgeNodes.$inferSelect;
export type KnowledgeNodeInsert = typeof knowledgeNodes.$inferInsert;

export const knowledgeNodeMembers = pgTable(
  'knowledge_node_members',
  {
    nodeId: text('node_id')
      .notNull()
      .references(() => knowledgeNodes.id, { onDelete: 'cascade' }),
    contentNodeId: text('content_node_id').notNull(),
    commitHash: text('commit_hash').notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.nodeId, table.contentNodeId] }),
    contentNodeIdx: index('idx_knm_content_node').on(table.contentNodeId),
  })
);

export type KnowledgeNodeMemberRecord = typeof knowledgeNodeMembers.$inferSelect;
export type KnowledgeNodeMemberInsert = typeof knowledgeNodeMembers.$inferInsert;

export const knowledgeEdges = pgTable(
  'knowledge_edges',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),
    sourceNodeId: text('source_node_id')
      .notNull()
      .references(() => knowledgeNodes.id, { onDelete: 'cascade' }),
    targetNodeId: text('target_node_id')
      .notNull()
      .references(() => knowledgeNodes.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    weight: real('weight').notNull().default(0),
    evidence:
      jsonb('evidence').$type<
        Array<{
          source_node_key: string;
          target_node_key: string;
          relation_type: string;
        }>
      >(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    projectIdx: index('idx_ke_project').on(table.projectId),
    sourceIdx: index('idx_ke_source').on(table.sourceNodeId),
    targetIdx: index('idx_ke_target').on(table.targetNodeId),
  })
);

export type KnowledgeEdgeRecord = typeof knowledgeEdges.$inferSelect;
export type KnowledgeEdgeInsert = typeof knowledgeEdges.$inferInsert;

// ═══════════════════════════════════════════════════════════════════════════
// token_usage: LLM Token Consumption Tracking
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Records per-call LLM token consumption for metering and cost estimation.
 */
export const tokenUsage = pgTable(
  'token_usage',
  {
    /** Unique ID: "tu_" + nanoid(12) */
    id: text('id').primaryKey(),

    /** Owner user ID (nullable — null = AUTH_DISABLED / legacy) */
    userId: text('user_id'),

    /** Project scope */
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),

    /** API endpoint that triggered the LLM call */
    endpoint: text('endpoint').notNull(),

    /** LLM model identifier */
    model: text('model').notNull(),

    /** Number of input (prompt) tokens */
    inputTokens: integer('input_tokens').notNull(),

    /** Number of output (completion) tokens */
    outputTokens: integer('output_tokens').notNull(),

    /** Estimated cost in USD */
    estimatedCost: numeric('estimated_cost', { precision: 10, scale: 6 }).default('0'),

    /** When the usage was recorded */
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    userCreatedIdx: index('idx_token_usage_user_created').on(table.userId, table.createdAt),
    projectCreatedIdx: index('idx_token_usage_project_created').on(
      table.projectId,
      table.createdAt
    ),
  })
);

export type TokenUsageRecord = typeof tokenUsage.$inferSelect;
export type TokenUsageInsert = typeof tokenUsage.$inferInsert;
