/**
 * Draft Queries (Workbench)
 *
 * CRUD operations for the drafts table using Drizzle ORM.
 * Drafts are pre-commit working areas where users compose nodes,
 * add constraints, preview output, then commit.
 *
 * Key design:
 * - Optimistic locking via `revision` column
 * - Status lifecycle: editing → committed | abandoned
 * - Auto-draft lifecycle: auto → editing → committed | abandoned
 * - Fork creates a new draft from a committed draft
 */

import { isDeepStrictEqual } from 'node:util';
import type {
  ApiKeyPrincipalKind,
  CreateDraftInput,
  Draft,
  DraftConstraint,
  DraftStatus,
} from '@t3x-dev/core';
import { generateDraftId } from '@t3x-dev/core';
import { and, desc, eq, isNotNull, ne, sql } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import { branches } from '../schema';
import { type DraftRecord, drafts } from '../schema-trees';

// ============================================================
// Error Types
// ============================================================

/**
 * Thrown when an optimistic lock conflict occurs.
 * The draft was modified between read and update (revision mismatch).
 */
export class ConflictError extends Error {
  constructor(
    public readonly draftId: string,
    public readonly expectedRevision?: number
  ) {
    super(
      expectedRevision === undefined
        ? `Conflict: draft ${draftId} requires a revision before it can be updated`
        : `Conflict: draft ${draftId} has been modified (expected revision ${expectedRevision})`
    );
    this.name = 'ConflictError';
  }
}

/**
 * Thrown when the target draft does not exist (e.g. deleted before update).
 *
 * Fix 9: Distinguish "deleted" from "concurrent write conflict".
 */
export class NotFoundError extends Error {
  constructor(public readonly draftId: string) {
    super(`Draft not found: ${draftId}`);
    this.name = 'NotFoundError';
  }
}

// ============================================================
// Types
// ============================================================

export interface ListDraftOptions {
  status?: string;
  limit?: number;
  offset?: number;
}

export interface UpdateDraftInput {
  title?: string;
  goal?: string;
  parent_commit_hash?: string;
  nodes?: unknown[];
  constraints?: DraftConstraint[];
  instructions?: string;
  preview_type?: string;
  target_branch?: string;
  status?: DraftStatus;
  workspace_state?: Record<string, unknown>;
  extraction_mode?: 'deterministic' | 'llm';
  semantic_points?: unknown[];
  extraction_cursor?: unknown;
}

export interface WorkspaceDraftInput {
  project_id: string;
  workspace_id: string;
  title: string;
  parent_commit_hash?: string | null;
  target_branch?: string | null;
  workspace_state: Record<string, unknown>;
  owner?: WorkspaceOwner;
}

export interface WorkspaceOwner {
  kind: ApiKeyPrincipalKind;
  id: string;
}

// ============================================================
// Helpers
// ============================================================

/**
 * Convert database row to Draft API type
 */
export function rowToDraft(row: DraftRecord): Draft {
  return {
    id: row.id,
    project_id: row.projectId,
    title: row.title,
    goal: row.goal ?? undefined,
    parent_commit_hash: row.parentCommitHash ?? undefined,
    forked_from: row.forkedFrom ?? undefined,
    nodes: (row.nodesJson ?? []) as unknown[],
    constraints: (row.constraintsJson ?? []) as DraftConstraint[],
    instructions: row.instructions ?? undefined,
    preview_type: row.previewType ?? undefined,
    preview_output: row.previewOutput ?? undefined,
    preview_generated_at: row.previewGeneratedAt?.toISOString(),
    status: row.status as Draft['status'],
    committed_as: row.committedAs ?? undefined,
    committed_leaf_id: row.committedLeafId ?? undefined,
    target_branch: row.targetBranch ?? undefined,
    workspace_id: row.workspaceId ?? undefined,
    owner_principal_kind: (row.ownerPrincipalKind as ApiKeyPrincipalKind | null) ?? undefined,
    owner_principal_id: row.ownerPrincipalId ?? undefined,
    workspace_state: (row.workspaceStateJson ?? undefined) as Record<string, unknown> | undefined,
    revision: row.revision,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
    extraction_mode: (row.extractionMode as Draft['extraction_mode']) ?? undefined,
    semantic_points: (row.semanticPointsJson ?? undefined) as unknown[] | undefined,
    extraction_cursor: (row.extractionCursorJson ?? undefined) as unknown | undefined,
  };
}

// ============================================================
// Query Functions
// ============================================================

/**
 * Create a new Draft
 */
export async function insertDraft(db: AnyDB, input: CreateDraftInput): Promise<Draft> {
  if (
    input.workspace_state?.authoringLedger !== undefined ||
    input.workspace_state?.authoringBasis !== undefined
  )
    throw new DraftAuthoringConflictError('Authoring state requires the command service');
  const id = generateDraftId();
  const now = new Date();

  const [row] = await db
    .insert(drafts)
    .values({
      id,
      projectId: input.project_id,
      title: input.title,
      goal: input.goal ?? null,
      parentCommitHash: input.parent_commit_hash ?? null,
      forkedFrom: null,
      nodesJson: [],
      constraintsJson: [],
      instructions: null,
      previewType: input.preview_type ?? null,
      previewOutput: null,
      previewGeneratedAt: null,
      status: 'editing',
      committedAs: null,
      committedLeafId: null,
      targetBranch: input.target_branch ?? 'main',
      workspaceId: input.workspace_id ?? null,
      ownerPrincipalKind: input.owner_principal_kind ?? null,
      ownerPrincipalId: input.owner_principal_id ?? null,
      workspaceStateJson: input.workspace_state ?? null,
      revision: 1,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  return rowToDraft(row);
}

/**
 * Find a Draft by ID
 */
export async function findDraftById(db: AnyDB, draftId: string): Promise<Draft | null> {
  const [row] = await db.select().from(drafts).where(eq(drafts.id, draftId)).limit(1);

  return row ? rowToDraft(row) : null;
}

/**
 * List Drafts by project
 *
 * Fix 10: No default status filter. When status is provided it is applied;
 * when omitted all statuses are returned so callers can request committed,
 * abandoned, auto, etc. without having to know the 'editing' default.
 */
export async function listDraftsByProject(
  db: AnyDB,
  projectId: string,
  options: ListDraftOptions = {}
): Promise<Draft[]> {
  const limit = options.limit ?? 50;
  const offset = options.offset ?? 0;
  const status = options.status; // no default

  const conditions = [eq(drafts.projectId, projectId)];
  if (status) {
    conditions.push(eq(drafts.status, status));
  }

  const rows = await db
    .select()
    .from(drafts)
    .where(and(...conditions))
    .orderBy(desc(drafts.updatedAt))
    .limit(limit)
    .offset(offset);

  return rows.map(rowToDraft);
}

/**
 * Update a Draft with optimistic locking
 *
 * Fix 9: After 0-row update, SELECT to distinguish "deleted" from "concurrent
 * write conflict". If row no longer exists → NotFoundError. If it exists with
 * a different revision → ConflictError (concurrent write).
 *
 * @throws NotFoundError if the draft no longer exists
 * @throws ConflictError if revision doesn't match (concurrent modification, 409)
 */
export async function updateDraft(
  db: AnyDB,
  draftId: string,
  input: UpdateDraftInput,
  ifRevision: number
): Promise<Draft> {
  const previous = await findDraftById(db, draftId);
  if (!previous) throw new NotFoundError(draftId);
  assertLegacyDraftWrite(previous, input);
  const now = new Date();
  const updateData: Record<string, unknown> = { updatedAt: now };

  if (input.title !== undefined) updateData.title = input.title;
  if (input.goal !== undefined) updateData.goal = input.goal;
  if (input.parent_commit_hash !== undefined)
    updateData.parentCommitHash = input.parent_commit_hash;
  if (input.nodes !== undefined) updateData.nodesJson = input.nodes;
  if (input.constraints !== undefined) updateData.constraintsJson = input.constraints;
  if (input.instructions !== undefined) updateData.instructions = input.instructions;
  if (input.preview_type !== undefined) updateData.previewType = input.preview_type;
  if (input.target_branch !== undefined) updateData.targetBranch = input.target_branch;
  if (input.status !== undefined) updateData.status = input.status;
  if (input.workspace_state !== undefined) updateData.workspaceStateJson = input.workspace_state;
  if (input.extraction_mode !== undefined) updateData.extractionMode = input.extraction_mode;
  if (input.semantic_points !== undefined) updateData.semanticPointsJson = input.semantic_points;
  if (input.extraction_cursor !== undefined)
    updateData.extractionCursorJson = input.extraction_cursor;

  // Increment revision
  // Note: Drizzle doesn't support SQL expressions in set(), so we use ifRevision + 1
  updateData.revision = ifRevision + 1;

  const rows = await db
    .update(drafts)
    .set(updateData)
    .where(and(eq(drafts.id, draftId), eq(drafts.revision, ifRevision)))
    .returning();

  if (rows.length === 0) {
    // Distinguish "deleted" from "concurrent write with revision mismatch"
    const existing = await findDraftById(db, draftId);
    if (!existing) {
      throw new NotFoundError(draftId);
    }
    throw new ConflictError(draftId, ifRevision);
  }

  return rowToDraft(rows[0]);
}

/**
 * Update preview output cache
 */
export async function updateDraftPreview(
  db: AnyDB,
  draftId: string,
  output: string
): Promise<void> {
  await db
    .update(drafts)
    .set({
      previewOutput: output,
      previewGeneratedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(drafts.id, draftId));
}

/**
 * Mark a Draft as committed
 */
export async function commitDraft(
  db: AnyDB,
  draftId: string,
  commitHash: string,
  leafId?: string
): Promise<boolean> {
  const result = await db
    .update(drafts)
    .set({
      status: 'committed',
      committedAs: commitHash,
      committedLeafId: leafId ?? null,
      updatedAt: new Date(),
    })
    .where(and(eq(drafts.id, draftId), eq(drafts.status, 'editing')))
    .returning();
  return result.length > 0;
}

/**
 * Mark a Draft as abandoned
 */
export async function abandonDraft(db: AnyDB, draftId: string): Promise<void> {
  await db
    .update(drafts)
    .set({
      status: 'abandoned',
      updatedAt: new Date(),
    })
    .where(eq(drafts.id, draftId));
}

/**
 * Fork a committed Draft into a new editing Draft
 *
 * @throws Error if source draft is not committed
 */
export async function forkDraft(db: AnyDB, sourceDraftId: string): Promise<Draft> {
  const source = await findDraftById(db, sourceDraftId);
  if (!source) {
    throw new Error(`Draft not found: ${sourceDraftId}`);
  }
  if (source.status !== 'committed') {
    throw new Error(`Cannot fork draft with status '${source.status}' (must be 'committed')`);
  }

  const id = generateDraftId();
  const now = new Date();

  const [row] = await db
    .insert(drafts)
    .values({
      id,
      projectId: source.project_id,
      title: `${source.title} (fork)`,
      goal: source.goal ?? null,
      parentCommitHash: source.committed_as ?? null,
      forkedFrom: source.id,
      nodesJson: source.nodes as DraftRecord['nodesJson'],
      constraintsJson: source.constraints as DraftRecord['constraintsJson'],
      instructions: source.instructions ?? null,
      previewType: source.preview_type ?? null,
      previewOutput: null,
      previewGeneratedAt: null,
      status: 'editing',
      committedAs: null,
      committedLeafId: null,
      targetBranch: source.target_branch ?? 'main',
      revision: 1,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  return rowToDraft(row);
}

/**
 * Find the Draft that backs a Project Workspaces staged state.
 */
export async function findWorkspaceDraft(
  db: AnyDB,
  projectId: string,
  workspaceId: string
): Promise<Draft | null> {
  const [row] = await db
    .select()
    .from(drafts)
    .where(and(eq(drafts.projectId, projectId), eq(drafts.workspaceId, workspaceId)))
    .limit(1);

  return row ? rowToDraft(row) : null;
}

/** Read only the private owner binding without projecting Draft content. */
export async function findWorkspaceDraftOwner(
  db: AnyDB,
  projectId: string,
  workspaceId: string
): Promise<WorkspaceOwner | null | undefined> {
  const [row] = await db
    .select({ kind: drafts.ownerPrincipalKind, id: drafts.ownerPrincipalId })
    .from(drafts)
    .where(and(eq(drafts.projectId, projectId), eq(drafts.workspaceId, workspaceId)))
    .limit(1);
  if (!row) return undefined;
  if (!row.kind || !row.id) return null;
  return { kind: row.kind as ApiKeyPrincipalKind, id: row.id };
}

/** Find a Workspace only when its persisted owner matches the trusted principal. */
export async function findWorkspaceDraftForOwner(
  db: AnyDB,
  projectId: string,
  workspaceId: string,
  owner: WorkspaceOwner
): Promise<Draft | null> {
  const [row] = await db
    .select()
    .from(drafts)
    .where(
      and(
        eq(drafts.projectId, projectId),
        eq(drafts.workspaceId, workspaceId),
        eq(drafts.ownerPrincipalKind, owner.kind),
        eq(drafts.ownerPrincipalId, owner.id)
      )
    )
    .limit(1);
  return row ? rowToDraft(row) : null;
}

/**
 * List Drafts that back Project Workspaces staged states.
 */
export async function listWorkspaceDrafts(
  db: AnyDB,
  projectId: string,
  branch?: string
): Promise<Draft[]> {
  const rows = await db
    .select()
    .from(drafts)
    .where(
      and(
        eq(drafts.projectId, projectId),
        isNotNull(drafts.workspaceId),
        ne(drafts.status, 'abandoned'),
        branch === undefined ? undefined : eq(drafts.targetBranch, branch)
      )
    )
    .orderBy(desc(drafts.updatedAt));

  return rows.map(rowToDraft);
}

/** What the server keeps to replay and check a Workspace. It grows with every change. */
const WORKSPACE_RECORD_FIELDS = [
  'assistantSchemaSettings',
  'authoringBasis',
  'authoringDeletionAuthorizations',
  'authoringHistory',
  'authoringLedger',
  'authoringReconciliations',
  'schemaEditCandidate',
  'schemaPending',
  'schemaPreparations',
  'workspaceSchemaBase',
];

export interface WorkspaceSummary {
  id: string;
  workspace_id: string;
  revision: number;
  /** The Workspace as people see it, without the server's own records. */
  workspace_state: Record<string, unknown>;
  has_authoring: boolean;
  has_schema_edit: boolean;
  has_schema_task: boolean;
  /** A chat has proposed Schema changes that nobody has applied or declined yet. */
  has_schema_proposal: boolean;
}

/**
 * List Workspaces for a screen. The database leaves the records out, so the list stays small however
 * long a Workspace has been edited. Without an owner it lists every Workspace of the project.
 */
export async function listWorkspaceSummaries(
  db: AnyDB,
  projectId: string,
  { owner, branch }: { owner?: WorkspaceOwner; branch?: string } = {}
): Promise<WorkspaceSummary[]> {
  const state = drafts.workspaceStateJson;
  const has = (field: string) =>
    sql<boolean>`COALESCE(jsonb_typeof(${state}->${field}::text), 'null') <> 'null'`;
  const records = sql.join(
    WORKSPACE_RECORD_FIELDS.map((field) => sql`${field}`),
    sql`, `
  );
  const rows = await db
    .select({
      id: drafts.id,
      workspaceId: drafts.workspaceId,
      revision: drafts.revision,
      state: sql<Record<string, unknown>>`${state} - ARRAY[${records}]::text[]`,
      hasAuthoring: has('authoringLedger'),
      hasSchemaEdit: has('schemaEditCandidate'),
      hasSchemaTask: sql<boolean>`${state}->'schemaPending' IS NOT NULL`,
      hasSchemaProposal: sql<boolean>`COALESCE(${state}->'assistantSchemaSettings'->>'status' IN ('pending', 'confirmed', 'generated') OR ${state}->'assistantSchemaSettings'->'cards' @> '[{"status":"queued"}]'::jsonb, false)`,
    })
    .from(drafts)
    .where(
      and(
        eq(drafts.projectId, projectId),
        isNotNull(drafts.workspaceId),
        isNotNull(state),
        ne(drafts.status, 'abandoned'),
        owner && eq(drafts.ownerPrincipalKind, owner.kind),
        owner && eq(drafts.ownerPrincipalId, owner.id),
        branch === undefined ? undefined : eq(drafts.targetBranch, branch)
      )
    )
    .orderBy(desc(drafts.updatedAt));
  return rows.map((row) => ({
    id: row.id,
    workspace_id: row.workspaceId!,
    revision: row.revision,
    workspace_state: row.state,
    has_authoring: row.hasAuthoring,
    has_schema_edit: row.hasSchemaEdit,
    has_schema_task: row.hasSchemaTask,
    has_schema_proposal: row.hasSchemaProposal,
  }));
}

/** List the Workspaces on a branch that people can still edit. Finished ones stay as they were. */
export async function listOpenWorkspaceDrafts(
  db: AnyDB,
  projectId: string,
  branch: string
): Promise<Draft[]> {
  const rows = await db
    .select()
    .from(drafts)
    .where(
      and(
        eq(drafts.projectId, projectId),
        eq(drafts.targetBranch, branch),
        eq(drafts.status, 'editing'),
        isNotNull(drafts.workspaceId),
        sql`COALESCE(${drafts.workspaceStateJson}->>'status', 'draft') <> 'committed'`
      )
    )
    .orderBy(desc(drafts.updatedAt));
  return rows.map(rowToDraft);
}

/** List only private Workspaces owned by the trusted principal. */
export async function listWorkspaceDraftsForOwner(
  db: AnyDB,
  projectId: string,
  owner: WorkspaceOwner,
  branch?: string
): Promise<Draft[]> {
  const rows = await db
    .select()
    .from(drafts)
    .where(
      and(
        eq(drafts.projectId, projectId),
        eq(drafts.ownerPrincipalKind, owner.kind),
        eq(drafts.ownerPrincipalId, owner.id),
        isNotNull(drafts.workspaceId),
        ne(drafts.status, 'abandoned'),
        branch === undefined ? undefined : eq(drafts.targetBranch, branch)
      )
    )
    .orderBy(desc(drafts.updatedAt));
  return rows.map(rowToDraft);
}

/** Read the same preferred editable Workspace as Studio, without listing other branches. */
export async function findSchemaStartupWorkspace(
  db: AnyDB,
  projectId: string,
  branch: string,
  workspaceId: string | undefined,
  owner: WorkspaceOwner | null
): Promise<Draft | null> {
  const [row] = await db
    .select()
    .from(drafts)
    .where(
      and(
        eq(drafts.projectId, projectId),
        eq(drafts.targetBranch, branch),
        workspaceId ? eq(drafts.workspaceId, workspaceId) : isNotNull(drafts.workspaceId),
        isNotNull(drafts.workspaceStateJson),
        sql`${drafts.status} <> 'abandoned'`,
        sql`COALESCE(${drafts.workspaceStateJson}->>'status', 'draft') <> 'committed'`,
        owner ? eq(drafts.ownerPrincipalKind, owner.kind) : undefined,
        owner ? eq(drafts.ownerPrincipalId, owner.id) : undefined
      )
    )
    .orderBy(desc(drafts.updatedAt))
    .limit(1);
  return row ? rowToDraft(row) : null;
}

/**
 * Create or update the Draft that backs a Workspace staged state.
 */
export async function upsertWorkspaceDraft(
  db: AnyDB,
  input: WorkspaceDraftInput,
  ifRevision?: number
): Promise<Draft> {
  const targetBranch = input.target_branch?.trim() || 'main';
  const existing = await findWorkspaceDraft(db, input.project_id, input.workspace_id);

  if (
    existing &&
    input.owner &&
    (existing.owner_principal_kind !== input.owner.kind ||
      existing.owner_principal_id !== input.owner.id)
  ) {
    throw new NotFoundError(input.workspace_id);
  }

  if (!existing) {
    if (ifRevision !== undefined) {
      throw new ConflictError(input.workspace_id, ifRevision);
    }
    return insertDraft(db, {
      project_id: input.project_id,
      title: input.title,
      parent_commit_hash: input.parent_commit_hash ?? undefined,
      target_branch: targetBranch,
      preview_type: 'workspace',
      workspace_id: input.workspace_id,
      owner_principal_kind: input.owner?.kind,
      owner_principal_id: input.owner?.id,
      workspace_state: input.workspace_state,
    });
  }

  if (ifRevision === undefined) {
    throw new ConflictError(existing.id);
  }

  return updateDraft(
    db,
    existing.id,
    {
      title: input.title,
      parent_commit_hash: input.parent_commit_hash ?? undefined,
      target_branch: targetBranch,
      status: 'editing',
      workspace_state: input.workspace_state,
    },
    ifRevision
  );
}

/** Server-only Schema preparation metadata. Never changes bindings, content, or authoring facts. */
export async function saveWorkspaceSchemaPreparation(
  db: AnyDB,
  input: {
    projectId: string;
    workspaceId: string;
    expectedRevision: number;
    schemaEditCandidate?: unknown;
    schemaPending?: unknown;
    schemaComposition?: unknown;
    assistantSchemaSettings?: unknown;
  }
): Promise<Draft> {
  const current = await findWorkspaceDraft(db, input.projectId, input.workspaceId);
  if (!current?.workspace_state) throw new NotFoundError(input.workspaceId);
  if (current.revision !== input.expectedRevision || current.status !== 'editing')
    throw new ConflictError(current.id, input.expectedRevision);
  const state = {
    ...current.workspace_state,
    ...(input.assistantSchemaSettings !== undefined
      ? { assistantSchemaSettings: input.assistantSchemaSettings }
      : {}),
    ...(input.schemaEditCandidate !== undefined
      ? { schemaEditCandidate: input.schemaEditCandidate }
      : {}),
    ...(input.schemaPending !== undefined ? { schemaPending: input.schemaPending } : {}),
    ...(input.schemaComposition !== undefined
      ? { schemaComposition: input.schemaComposition }
      : {}),
    updatedAt: new Date().toISOString(),
  };
  const [saved] = await db
    .update(drafts)
    .set({
      workspaceStateJson: state,
      revision: current.revision + 1,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(drafts.id, current.id),
        eq(drafts.projectId, input.projectId),
        eq(drafts.revision, input.expectedRevision),
        eq(drafts.status, 'editing')
      )
    )
    .returning();
  if (!saved) throw new ConflictError(current.id, input.expectedRevision);
  return rowToDraft(saved);
}

/**
 * Delete a Draft
 */
export async function deleteDraft(db: AnyDB, draftId: string): Promise<void> {
  // Authoring history is retained when a workspace is removed from active lists.
  // A single conditional DELETE also prevents racing initial ledger publication.
  const rows = await db
    .delete(drafts)
    .where(
      and(eq(drafts.id, draftId), sql`${drafts.workspaceStateJson}->'authoringLedger' IS NULL`)
    )
    .returning();
  if (rows.length === 0 && (await findDraftById(db, draftId))?.workspace_state?.authoringLedger)
    throw new DraftAuthoringConflictError(
      'Authoring history must be retained; abandon the Draft instead'
    );
}

// ============================================================
// Auto-Draft Functions (Upgrade #7)
// ============================================================

/**
 * Create an auto-draft for a conversation.
 *
 * Auto-drafts are created with status='auto' and store the conversation_id
 * in the `goal` field for reverse lookup.
 */
export async function insertAutoDraft(
  db: AnyDB,
  input: {
    project_id: string;
    conversation_id: string;
    title: string;
    nodes: unknown[];
    parent_commit_hash?: string;
    target_branch?: string;
  }
): Promise<Draft> {
  const id = generateDraftId();
  const now = new Date();

  const [row] = await db
    .insert(drafts)
    .values({
      id,
      projectId: input.project_id,
      title: input.title,
      goal: `auto:${input.conversation_id}`,
      parentCommitHash: input.parent_commit_hash ?? null,
      forkedFrom: null,
      nodesJson: input.nodes as DraftRecord['nodesJson'],
      constraintsJson: [],
      instructions: null,
      previewType: null,
      previewOutput: null,
      previewGeneratedAt: null,
      status: 'auto',
      committedAs: null,
      committedLeafId: null,
      targetBranch: input.target_branch ?? 'main',
      revision: 1,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  return rowToDraft(row);
}

/**
 * Find auto-drafts for a conversation.
 *
 * Uses the `goal` field pattern `auto:<conversation_id>` for lookup.
 *
 * Fix 18 (index note): The equality filter `eq(drafts.goal, 'auto:<id>')` performs a
 * full scan of drafts filtered to the project. For workloads with many
 * drafts per project, consider adding a partial index on (project_id, goal)
 * WHERE status = 'auto'. Example migration:
 *   CREATE INDEX IF NOT EXISTS idx_drafts_auto_goal
 *   ON drafts (project_id, goal) WHERE status = 'auto';
 */
export async function findAutoDraftsByConversation(
  db: AnyDB,
  projectId: string,
  conversationId: string
): Promise<Draft[]> {
  const rows = await db
    .select()
    .from(drafts)
    .where(
      and(
        eq(drafts.projectId, projectId),
        eq(drafts.status, 'auto'),
        eq(drafts.goal, `auto:${conversationId}`)
      )
    )
    .orderBy(desc(drafts.updatedAt));

  return rows.map(rowToDraft);
}

/**
 * Promote an auto-draft to editing status (for user review before commit).
 *
 * @throws Error if draft is not in 'auto' status
 */
export async function promoteDraft(db: AnyDB, draftId: string): Promise<Draft> {
  // Atomic check-and-update: WHERE id AND status='auto' prevents TOCTOU race
  const rows = await db
    .update(drafts)
    .set({
      status: 'editing',
      updatedAt: new Date(),
    })
    .where(and(eq(drafts.id, draftId), eq(drafts.status, 'auto')))
    .returning();

  if (rows.length === 0) {
    // Distinguish "not found" from "wrong status"
    const existing = await findDraftById(db, draftId);
    if (!existing) {
      throw new Error(`Draft not found: ${draftId}`);
    }
    throw new Error(`Cannot promote draft with status '${existing.status}' (must be 'auto')`);
  }

  return rowToDraft(rows[0]);
}

export class DraftAuthoringConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DraftAuthoringConflictError';
  }
}

const EDITABLE_WORKSPACE_METADATA = new Set([
  'title',
  'description',
  'sourceBundle',
  'updatedAt',
  'outputTargets',
]);
function withoutMetadata(value: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(value).filter(([key]) => !EDITABLE_WORKSPACE_METADATA.has(key))
  );
}

/** All legacy writers pass this guard before the same row revision CAS. */
export function assertLegacyDraftWrite(previous: Draft, input: UpdateDraftInput) {
  const stored = previous.workspace_state ?? {};
  const incoming = input.workspace_state;
  if (!stored.authoringLedger) {
    if (incoming?.authoringLedger !== undefined || incoming?.authoringBasis !== undefined)
      throw new DraftAuthoringConflictError('Authoring state requires the command service');
    return;
  }
  if (
    (incoming && !isDeepStrictEqual(withoutMetadata(stored), withoutMetadata(incoming))) ||
    (input.target_branch !== undefined && input.target_branch !== previous.target_branch) ||
    (input.parent_commit_hash !== undefined &&
      input.parent_commit_hash !== previous.parent_commit_hash) ||
    input.nodes !== undefined ||
    input.constraints !== undefined ||
    input.semantic_points !== undefined ||
    (input.status !== undefined && input.status !== previous.status)
  )
    throw new DraftAuthoringConflictError('This Draft is managed by immutable authoring commands');
}

type AuthoringLedgerStorage = {
  base: unknown;
  schema: string;
  version: number;
  compositionRevision: number;
  actions: unknown[];
  receipts?: unknown[];
};
function assertAppendOnlyWorkspace(
  previous: Record<string, unknown>,
  next: Record<string, unknown>
) {
  const before = previous.authoringLedger as AuthoringLedgerStorage | undefined;
  const after = next.authoringLedger as AuthoringLedgerStorage | undefined;
  if (
    !after ||
    !Array.isArray(after.actions) ||
    !Number.isInteger(after.compositionRevision) ||
    after.compositionRevision !== after.actions.length
  )
    throw new DraftAuthoringConflictError('Invalid authoring publication');
  if (!before) return;
  if (
    !isDeepStrictEqual(previous.authoringBasis, next.authoringBasis) ||
    !isDeepStrictEqual(previous.authoringHistory, next.authoringHistory) ||
    !isDeepStrictEqual(previous.authoringReconciliations, next.authoringReconciliations) ||
    !isDeepStrictEqual(before.base, after.base) ||
    before.schema !== after.schema ||
    before.version !== after.version ||
    after.actions.length < before.actions.length ||
    !isDeepStrictEqual(before.actions, after.actions.slice(0, before.actions.length)) ||
    !isDeepStrictEqual(
      before.receipts ?? [],
      (after.receipts ?? []).slice(0, (before.receipts ?? []).length)
    )
  )
    throw new DraftAuthoringConflictError('Published authoring facts cannot be changed');
}

/** Internal application transaction, never a client-selected write bypass.
 * Locks the target ref before the Draft. The callback must revalidate basis and
 * permissions; a callback failure rolls back both publication and outcome.
 */
export async function transactWorkspaceAuthoring<T>(
  db: AnyDB,
  input: { projectId: string; workspaceId: string; refName: string },
  command: (
    tx: AnyDB,
    draft: Draft
  ) => Promise<{ workspace: Record<string, unknown> | null; value: T }>,
  timings?: Record<string, number>
): Promise<{ draft: Draft; value: T }> {
  return transactAuthoring(db, input, command, false, timings);
}

/** Explicit basis changes must retain the exact retired ledger and all other Workspace data. */
export async function transactWorkspaceReconciliation<T>(
  db: AnyDB,
  input: { projectId: string; workspaceId: string; refName: string },
  command: (
    tx: AnyDB,
    draft: Draft
  ) => Promise<{ workspace: Record<string, unknown> | null; value: T }>
): Promise<{ draft: Draft; value: T }> {
  return transactAuthoring(db, input, command, true);
}

function assertReconciledWorkspace(
  previous: Record<string, unknown>,
  next: Record<string, unknown>
) {
  const before = (previous.authoringReconciliations ?? []) as unknown[];
  const after = next.authoringReconciliations as Array<{
    ledger: unknown;
    basis: unknown;
    schemaBindings: unknown;
    workspaceSchemaBase: unknown;
  }>;
  const changed = new Set([
    'authoringLedger',
    'authoringBasis',
    'authoringReconciliations',
    'baseCommitHash',
    'schemaBindings',
    'workspaceSchemaBase',
  ]);
  const retained = (value: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(value).filter(([key]) => !changed.has(key)));
  if (
    !Array.isArray(after) ||
    after.length !== before.length + 1 ||
    !isDeepStrictEqual(before, after.slice(0, -1)) ||
    !isDeepStrictEqual(after.at(-1)?.ledger, previous.authoringLedger) ||
    !isDeepStrictEqual(after.at(-1)?.basis, previous.authoringBasis) ||
    !isDeepStrictEqual(after.at(-1)?.schemaBindings, previous.schemaBindings) ||
    !isDeepStrictEqual(after.at(-1)?.workspaceSchemaBase, previous.workspaceSchemaBase) ||
    !isDeepStrictEqual(retained(previous), retained(next))
  )
    throw new DraftAuthoringConflictError('Reconciliation must preserve the previous Workspace');
  assertAppendOnlyWorkspace({}, next);
}

async function transactAuthoring<T>(
  db: AnyDB,
  input: { projectId: string; workspaceId: string; refName: string },
  command: (
    tx: AnyDB,
    draft: Draft
  ) => Promise<{ workspace: Record<string, unknown> | null; value: T }>,
  reconciliation: boolean,
  timings?: Record<string, number>
): Promise<{ draft: Draft; value: T }> {
  type TxRunner = { transaction<R>(fn: (tx: unknown) => Promise<R>): Promise<R> };
  const started = performance.now();
  let lockedAt: number | undefined;
  const transaction = (db as unknown as TxRunner).transaction(async (rawTx) => {
    const enteredAt = performance.now();
    if (timings) timings.transaction_begin_ms = enteredAt - started;
    const tx = rawTx as AnyDB;
    const [branch] = await tx
      .select()
      .from(branches)
      .where(and(eq(branches.projectId, input.projectId), eq(branches.name, input.refName)))
      .for('update');
    if (!branch) throw new DraftAuthoringConflictError('Target ref does not exist');
    const [row] = await tx
      .select()
      .from(drafts)
      .where(and(eq(drafts.projectId, input.projectId), eq(drafts.workspaceId, input.workspaceId)))
      .for('update');
    if (!row) throw new NotFoundError(input.workspaceId);
    lockedAt = performance.now();
    if (timings) timings.lock_acquire_ms = lockedAt - enteredAt;
    const draft = rowToDraft(row);
    const result = await command(tx, draft);
    if (!result.workspace) return { draft, value: result.value };
    if (draft.status !== 'editing') throw new DraftAuthoringConflictError('Draft is not editable');
    if (reconciliation) assertReconciledWorkspace(draft.workspace_state ?? {}, result.workspace);
    else assertAppendOnlyWorkspace(draft.workspace_state ?? {}, result.workspace);
    const writeStarted = performance.now();
    const [saved] = await tx
      .update(drafts)
      .set({
        workspaceStateJson: result.workspace,
        ...(reconciliation
          ? { parentCommitHash: result.workspace.baseCommitHash as string | null }
          : {}),
        revision: draft.revision + 1,
        updatedAt: new Date(),
      })
      .where(and(eq(drafts.id, draft.id), eq(drafts.revision, draft.revision)))
      .returning();
    if (timings) timings.write_ms = performance.now() - writeStarted;
    if (!saved) throw new ConflictError(draft.id, draft.revision);
    return { draft: rowToDraft(saved), value: result.value };
  });
  if (!timings) return transaction;
  return transaction.finally(() => {
    if (lockedAt !== undefined) timings.lock_held_ms = performance.now() - lockedAt;
  });
}

/** Used only inside the authorized canonical Commit transaction, after graph persistence. */
export async function sealWorkspaceAuthoring(
  db: AnyDB,
  input: { draft: Draft; commitDigest: string; workspace: Record<string, unknown> }
): Promise<Draft> {
  if (
    !input.draft.workspace_state?.authoringLedger ||
    !isDeepStrictEqual(
      input.draft.workspace_state.authoringLedger,
      input.workspace.authoringLedger
    ) ||
    !isDeepStrictEqual(input.draft.workspace_state.authoringBasis, input.workspace.authoringBasis)
  )
    throw new DraftAuthoringConflictError('Commit must retain the exact frozen authoring manifest');
  const [saved] = await db
    .update(drafts)
    .set({
      workspaceStateJson: input.workspace,
      status: 'committed',
      committedAs: input.commitDigest,
      revision: input.draft.revision + 1,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(drafts.id, input.draft.id),
        eq(drafts.projectId, input.draft.project_id),
        eq(drafts.revision, input.draft.revision),
        eq(drafts.status, 'editing')
      )
    )
    .returning();
  if (!saved) throw new ConflictError(input.draft.id, input.draft.revision);
  return rowToDraft(saved);
}

/** Used only inside the authorized canonical Commit transaction, after graph persistence.
 * The retired ledger stays frozen in the Commit preparation; the Workspace keeps a reference to it
 * and continues on a fresh ledger pinned at the new head.
 */
export async function renewWorkspaceAuthoring(
  db: AnyDB,
  input: { draft: Draft; commitDigest: string; workspace: Record<string, unknown> }
): Promise<Draft> {
  const previous = input.draft.workspace_state ?? {};
  const before = Array.isArray(previous.authoringHistory) ? previous.authoringHistory : [];
  const after = Array.isArray(input.workspace.authoringHistory)
    ? input.workspace.authoringHistory
    : [];
  const ledger = input.workspace.authoringLedger as AuthoringLedgerStorage | undefined;
  const basis = input.workspace.authoringBasis as { refHead?: unknown } | undefined;
  const retired = after.at(-1) as { commitDigest?: unknown; basis?: unknown } | undefined;
  if (
    !previous.authoringLedger ||
    after.length !== before.length + 1 ||
    !isDeepStrictEqual(before, after.slice(0, before.length)) ||
    retired?.commitDigest !== input.commitDigest ||
    !isDeepStrictEqual(retired.basis, previous.authoringBasis) ||
    !ledger ||
    !Array.isArray(ledger.actions) ||
    ledger.actions.length !== 0 ||
    ledger.compositionRevision !== 0 ||
    basis?.refHead !== input.commitDigest
  )
    throw new DraftAuthoringConflictError('Commit must retire the frozen authoring manifest');
  const [saved] = await db
    .update(drafts)
    .set({
      workspaceStateJson: input.workspace,
      parentCommitHash: input.commitDigest,
      committedAs: input.commitDigest,
      revision: input.draft.revision + 1,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(drafts.id, input.draft.id),
        eq(drafts.projectId, input.draft.project_id),
        eq(drafts.revision, input.draft.revision),
        eq(drafts.status, 'editing')
      )
    )
    .returning();
  if (!saved) throw new ConflictError(input.draft.id, input.draft.revision);
  return rowToDraft(saved);
}

/** Internal post-merge projection only. Never rebase unpublished actions or fabricate a retired manifest. */
export async function advanceCleanWorkspaceAfterMerge(
  db: AnyDB,
  input: {
    draft: Draft;
    expectedHead: string;
    commitDigest: string;
    result: unknown;
    workspace: Record<string, unknown>;
  }
): Promise<Draft> {
  const previous = input.draft.workspace_state ?? {};
  const before = previous.authoringLedger as AuthoringLedgerStorage | undefined;
  const after = input.workspace.authoringLedger as AuthoringLedgerStorage | undefined;
  const basis = previous.authoringBasis as { refHead?: unknown; refName?: unknown } | undefined;
  const nextBasis = input.workspace.authoringBasis as
    | { refHead?: unknown; refName?: unknown }
    | undefined;
  if (
    !before ||
    before.actions.length ||
    before.compositionRevision !== 0 ||
    !after ||
    after.actions.length ||
    after.compositionRevision !== 0 ||
    basis?.refHead !== input.expectedHead ||
    nextBasis?.refHead !== input.commitDigest ||
    basis.refName !== nextBasis.refName ||
    !isDeepStrictEqual(after.base, input.result) ||
    !isDeepStrictEqual(previous.authoringHistory, input.workspace.authoringHistory)
  )
    throw new DraftAuthoringConflictError(
      'Only a clean Workspace can follow an external merge Commit'
    );
  const [branch] = await db
    .select()
    .from(branches)
    .where(
      and(
        eq(branches.projectId, input.draft.project_id),
        eq(branches.name, input.draft.target_branch!)
      )
    )
    .for('update');
  if (branch?.headCommitHash !== input.commitDigest)
    throw new DraftAuthoringConflictError('Merge head changed before Workspace refresh');
  const [saved] = await db
    .update(drafts)
    .set({
      workspaceStateJson: input.workspace,
      parentCommitHash: input.commitDigest,
      revision: input.draft.revision + 1,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(drafts.id, input.draft.id),
        eq(drafts.revision, input.draft.revision),
        eq(drafts.status, 'editing')
      )
    )
    .returning();
  if (!saved) throw new ConflictError(input.draft.id, input.draft.revision);
  return rowToDraft(saved);
}
