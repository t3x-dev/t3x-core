import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { projects } from './schema';

/** Immutable canonical AcceptancePolicy bytes, addressed by their digest. */
export const transitionPolicyResources = pgTable('transition_policy_resources', {
  digest: text('digest').primaryKey(),
  canonicalJson: text('canonical_json').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Mutable server-selected policy pointer for one project ref. */
export const transitionPolicyBindings = pgTable(
  'transition_policy_bindings',
  {
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),
    refName: text('ref_name').notNull(),
    policyDigest: text('policy_digest')
      .notNull()
      .references(() => transitionPolicyResources.digest),
    policyUri: text('policy_uri').notNull(),
    actorKind: text('actor_kind').notNull(),
    actorId: text('actor_id').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.refName] }),
    index('idx_transition_policy_bindings_digest').on(table.policyDigest),
    check(
      'transition_policy_bindings_actor_kind_check',
      sql`${table.actorKind} IN ('human', 'agent', 'service')`
    ),
  ]
);

/** Canonical bytes for all content-addressed Transition protocol objects. */
export const transitionObjects = pgTable('transition_objects', {
  digest: text('digest').primaryKey(),
  kind: text('kind').notNull(),
  schema: text('schema').notNull(),
  canonicalJson: text('canonical_json').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Append-only project membership for a server-built Proposal graph.
 *
 * The request bytes and trusted actor facts are application metadata. They do
 * not participate in protocol identity and must never be interpreted as a
 * mutable lifecycle status.
 */
export const transitionProposalMemberships = pgTable(
  'transition_proposal_memberships',
  {
    transitionId: text('transition_id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),
    workspaceId: text('workspace_id').notNull(),
    workspaceRevision: integer('workspace_revision').notNull(),
    refName: text('ref_name').notNull(),
    refHead: text('ref_head'),
    proposalDigest: text('proposal_digest')
      .notNull()
      .references(() => transitionObjects.digest),
    effectDigest: text('effect_digest')
      .notNull()
      .references(() => transitionObjects.digest),
    requestKind: text('request_kind').notNull(),
    requestCanonicalJson: text('request_canonical_json').notNull(),
    requestDigest: text('request_digest').notNull(),
    /** Of the bytes that are left, when a person removed words. */
    reducedRequestDigest: text('reduced_request_digest'),
    actorKind: text('actor_kind').notNull(),
    actorId: text('actor_id').notNull(),
    requestId: text('request_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('idx_transition_proposal_memberships_idempotency').on(
      table.projectId,
      table.actorKind,
      table.actorId,
      table.requestId
    ),
    index('idx_transition_proposal_memberships_project_created').on(
      table.projectId,
      table.createdAt,
      table.transitionId
    ),
    index('idx_transition_proposal_memberships_workspace_revision_created').on(
      table.projectId,
      table.workspaceId,
      table.workspaceRevision,
      table.createdAt,
      table.transitionId
    ),
    check(
      'transition_proposal_memberships_actor_kind_check',
      sql`${table.actorKind} IN ('human', 'agent', 'service')`
    ),
    check(
      'transition_proposal_memberships_request_kind_check',
      sql`${table.requestKind} IN ('structured_yops', 'exact_source_import', 'exact_source_edit', 'exact_source_revert')`
    ),
  ]
);

/**
 * Immutable server-resolved preparation facts for one Proposal membership.
 *
 * These bytes are deliberately separate from the client request identity so an
 * exact retry remains reusable even after mutable application state changes.
 */
export const transitionProposalPreparations = pgTable('transition_proposal_preparations', {
  transitionId: text('transition_id')
    .primaryKey()
    .references(() => transitionProposalMemberships.transitionId, { onDelete: 'cascade' }),
  canonicalJson: text('canonical_json').notNull(),
  /** Of the first bytes, also after a person removed words from them. Others refer to it. */
  digest: text('digest').notNull(),
  /** Of the bytes that are left, when a person removed words. */
  reducedDigest: text('reduced_digest'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Append-only trusted issuer membership for an observed Statement.
 * Array ordering and derived assurance are deliberately absent from storage.
 */
export const transitionStatementMemberships = pgTable(
  'transition_statement_memberships',
  {
    transitionId: text('transition_id')
      .notNull()
      .references(() => transitionProposalMemberships.transitionId, { onDelete: 'cascade' }),
    statementDigest: text('statement_digest')
      .notNull()
      .references(() => transitionObjects.digest),
    source: text('source').notNull(),
    issuerKind: text('issuer_kind').notNull(),
    issuerId: text('issuer_id').notNull(),
    requestId: text('request_id').notNull(),
    requestDigest: text('request_digest').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.transitionId, table.statementDigest] }),
    uniqueIndex('idx_transition_statement_memberships_idempotency').on(
      table.transitionId,
      table.source,
      table.issuerKind,
      table.issuerId,
      table.requestId
    ),
    index('idx_transition_statement_memberships_transition_created').on(
      table.transitionId,
      table.createdAt,
      table.statementDigest
    ),
    check(
      'transition_statement_memberships_issuer_kind_check',
      sql`${table.issuerKind} IN ('human', 'agent', 'service')`
    ),
  ]
);

/**
 * Application receipt for one completed Verify request.
 *
 * Provider failures and no-statement outcomes are operational diagnostics, not
 * protocol Statements. Persisting them here makes an idempotent retry return
 * the same application facts without promoting diagnostics into the kernel.
 */
export const transitionVerificationReceipts = pgTable(
  'transition_verification_receipts',
  {
    transitionId: text('transition_id')
      .notNull()
      .references(() => transitionProposalMemberships.transitionId, { onDelete: 'cascade' }),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),
    requestId: text('request_id').notNull(),
    requestDigest: text('request_digest').notNull(),
    operationalResults: jsonb('operational_results')
      .$type<
        Array<{
          source: string;
          outcome: 'no_statement' | 'failed';
          code: string;
          message: string;
        }>
      >()
      .notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.transitionId, table.requestId] })]
);

/**
 * Append-only application review snapshots.
 *
 * These are durable product review artifacts derived from the immutable
 * Transition graph. They deliberately keep the full snapshot/projection JSON
 * out of protocol identity while pinning the exact snapshot digest and review
 * digest used by client surfaces.
 */
export const transitionReviewSnapshots = pgTable(
  'transition_review_snapshots',
  {
    snapshotId: text('snapshot_id').primaryKey(),
    snapshotDigest: text('snapshot_digest').notNull(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),
    workspaceId: text('workspace_id').notNull(),
    transitionId: text('transition_id')
      .notNull()
      .references(() => transitionProposalMemberships.transitionId, { onDelete: 'cascade' }),
    reviewDigest: text('review_digest').notNull(),
    supersedesSnapshotId: text('supersedes_snapshot_id'),
    supersedesSnapshotDigest: text('supersedes_snapshot_digest'),
    snapshot: jsonb('snapshot').$type<Record<string, unknown>>().notNull(),
    changeProjection: jsonb('change_projection').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex('idx_transition_review_snapshots_digest').on(table.snapshotDigest),
    index('idx_transition_review_snapshots_project_workspace_created').on(
      table.projectId,
      table.workspaceId,
      table.createdAt,
      table.snapshotId
    ),
    index('idx_transition_review_snapshots_transition_created').on(
      table.projectId,
      table.transitionId,
      table.createdAt,
      table.snapshotId
    ),
    check(
      'transition_review_snapshots_snapshot_schema_check',
      sql`${table.snapshot}->>'schema' = 't3x.application/review-snapshot/v1'`
    ),
    check(
      'transition_review_snapshots_projection_schema_check',
      sql`${table.changeProjection}->>'schema' = 't3x.application/change-projection/v1'`
    ),
  ]
);

/**
 * Append-only idempotency receipt for trusted Transition commands.
 *
 * A receipt binds an authenticated application request to the immutable object
 * it produced. It is neither protocol identity nor repository authority, and
 * deliberately carries no mutable lifecycle status.
 */
export const transitionCommandReceipts = pgTable(
  'transition_command_receipts',
  {
    transitionId: text('transition_id')
      .notNull()
      .references(() => transitionProposalMemberships.transitionId, { onDelete: 'cascade' }),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),
    action: text('action').notNull(),
    actorKind: text('actor_kind').notNull(),
    actorId: text('actor_id').notNull(),
    requestId: text('request_id').notNull(),
    requestDigest: text('request_digest').notNull(),
    resultKind: text('result_kind').notNull(),
    resultDigest: text('result_digest')
      .notNull()
      .references(() => transitionObjects.digest),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({
      columns: [
        table.projectId,
        table.transitionId,
        table.actorKind,
        table.actorId,
        table.requestId,
      ],
    }),
    index('idx_transition_command_receipts_result').on(
      table.projectId,
      table.transitionId,
      table.resultDigest
    ),
    check('transition_command_receipts_action_check', sql`${table.action} IN ('decide', 'commit')`),
    check(
      'transition_command_receipts_actor_kind_check',
      sql`${table.actorKind} IN ('human', 'agent', 'service')`
    ),
    check(
      'transition_command_receipts_result_kind_check',
      sql`${table.resultKind} IN ('decision', 'commit')`
    ),
    check(
      'transition_command_receipts_action_result_check',
      sql`(${table.action} = 'decide' AND ${table.resultKind} = 'decision') OR (${table.action} = 'commit' AND ${table.resultKind} = 'commit')`
    ),
  ]
);

/** Project membership for immutable CommitV2 objects. Refs remain separate. */
export const transitionCommits = pgTable(
  'transition_commits',
  {
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),
    digest: text('digest')
      .notNull()
      .references(() => transitionObjects.digest),
    mediaType: text('media_type').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.digest] }),
    index('idx_transition_commits_project_created').on(table.projectId, table.createdAt),
  ]
);

/**
 * Application-owned provenance/consumption link for durable YOps rows.
 *
 * This deliberately stays outside CommitV2 identity. It preserves the
 * operational invariant that a YOps row used by committed history cannot be
 * superseded while letting the immutable Effect carry only replay semantics.
 */
export const transitionYOpsLogConsumptions = pgTable(
  'transition_yops_log_consumptions',
  {
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),
    yopsLogId: text('yops_log_id').notNull(),
    commitDigest: text('commit_digest').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.yopsLogId] }),
    foreignKey({
      columns: [table.projectId, table.commitDigest],
      foreignColumns: [transitionCommits.projectId, transitionCommits.digest],
      name: 'transition_yops_log_consumptions_commit_fk',
    }).onDelete('cascade'),
    index('idx_transition_yops_log_consumptions_commit').on(table.projectId, table.commitDigest),
    index('idx_transition_yops_log_consumptions_log').on(table.projectId, table.yopsLogId),
  ]
);

/**
 * Server-side authority fact. This record is intentionally outside Decision
 * and Commit identity and is written only from a trusted issued capability.
 */
export const transitionDecisionAuthorizations = pgTable(
  'transition_decision_authorizations',
  {
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),
    refName: text('ref_name').notNull(),
    decisionDigest: text('decision_digest')
      .notNull()
      .references(() => transitionObjects.digest),
    policyUri: text('policy_uri').notNull(),
    policyDigest: text('policy_digest').notNull(),
    actorKind: text('actor_kind').notNull(),
    actorId: text('actor_id').notNull(),
    outcome: text('outcome').notNull(),
    observationScope: jsonb('observation_scope')
      .$type<{ completeness: 'complete' | 'partial'; sources: string[] }>()
      .notNull(),
    statementIssuers: jsonb('statement_issuers')
      .$type<
        Array<{
          statement: { kind: 'statement'; schema: 't3x/statement/v1'; digest: string };
          actor: { kind: 'human' | 'agent' | 'service'; id: string };
        }>
      >()
      .notNull(),
    authorizedAt: timestamp('authorized_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.refName, table.decisionDigest] }),
    index('idx_transition_decision_authorizations_decision').on(table.decisionDigest),
  ]
);

/**
 * Repository-API append-only membership for every trusted Decision outcome.
 * Soft-deleting a project preserves this audit history. Explicit permanent
 * project deletion removes it through the project foreign-key cascade so
 * tenant data can still be erased deliberately.
 *
 * This is audit metadata, never CommitV2 authorization or protocol identity.
 */
export const transitionDecisionLedger = pgTable(
  'transition_decision_ledger',
  {
    decisionDigest: text('decision_digest')
      .notNull()
      .references(() => transitionObjects.digest),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),
    refName: text('ref_name').notNull(),
    policyUri: text('policy_uri').notNull(),
    policyDigest: text('policy_digest').notNull(),
    actorKind: text('actor_kind').notNull(),
    actorId: text('actor_id').notNull(),
    outcome: text('outcome').notNull(),
    observationScope: jsonb('observation_scope')
      .$type<{ completeness: 'complete' | 'partial'; sources: string[] }>()
      .notNull(),
    statementIssuers: jsonb('statement_issuers')
      .$type<
        Array<{
          statement: { kind: 'statement'; schema: 't3x/statement/v1'; digest: string };
          actor: { kind: 'human' | 'agent' | 'service'; id: string };
        }>
      >()
      .notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
    /** Set when the Decision came in with a project file: the name written in that file. */
    importedAs: text('imported_as'),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.decisionDigest] }),
    index('idx_transition_decision_ledger_project_ref_recorded').on(
      table.projectId,
      table.refName,
      table.recordedAt,
      table.decisionDigest
    ),
  ]
);

/** Which id something from a project file has here. Its saved versions still name the old one. */
export const projectImportIds = pgTable(
  'project_import_ids',
  {
    projectId: text('project_id')
      .notNull()
      .references(() => projects.projectId, { onDelete: 'cascade' }),
    kind: text('kind', {
      // A `schema` has the same id on both sides, its hash. Its revision number may differ.
      enum: ['project', 'conversation', 'turn', 'material', 'transition', 'workspace', 'schema'],
    }).notNull(),
    sourceId: text('source_id').notNull(),
    localId: text('local_id').notNull(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.kind, table.sourceId] })]
);

export type TransitionObjectRecord = typeof transitionObjects.$inferSelect;
export type TransitionProposalMembershipRecord = typeof transitionProposalMemberships.$inferSelect;
export type TransitionProposalPreparationRecord =
  typeof transitionProposalPreparations.$inferSelect;
export type TransitionStatementMembershipRecord =
  typeof transitionStatementMemberships.$inferSelect;
export type TransitionVerificationReceiptRecord =
  typeof transitionVerificationReceipts.$inferSelect;
export type TransitionReviewSnapshotRecord = typeof transitionReviewSnapshots.$inferSelect;
export type TransitionCommandReceiptRecord = typeof transitionCommandReceipts.$inferSelect;
export type TransitionCommitRecord = typeof transitionCommits.$inferSelect;
export type TransitionYOpsLogConsumptionRecord = typeof transitionYOpsLogConsumptions.$inferSelect;
export type TransitionDecisionAuthorizationRecord =
  typeof transitionDecisionAuthorizations.$inferSelect;
export type TransitionDecisionLedgerRecord = typeof transitionDecisionLedger.$inferSelect;
export type TransitionPolicyResourceRecord = typeof transitionPolicyResources.$inferSelect;
export type TransitionPolicyBindingRecord = typeof transitionPolicyBindings.$inferSelect;
