/**
 * Conversations Queries
 *
 * CRUD operations for conversations using Drizzle ORM.
 */

import { generateConversationId } from '@t3x-dev/core';
import { and, desc, eq, inArray, isNotNull, isNull, lt, or, type SQL, sql } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import {
  type Conversation,
  type ConversationVisibility,
  conversations,
  type NewConversation,
  turns,
} from '../schema';
import { drafts } from '../schema-trees';
import { updateDraft, type WorkspaceOwner } from './drafts';
import { type CursorPage, decodeCursor, toCursorPage } from './pagination';
import { hasConversationSourceCommitReferences } from './source-evidence-references';

export class ConversationHistoryReferencedError extends Error {
  readonly code = 'CONVERSATION_HISTORY_REFERENCED';

  constructor(readonly conversationId: string) {
    super(`Conversation ${conversationId} is referenced by immutable commit history`);
    this.name = 'ConversationHistoryReferencedError';
  }
}

export interface CreateConversationInput {
  projectId: string;
  title?: string;
  parentCommitHash?: string;
  positionX?: number;
  positionY?: number;
  metadata?: Record<string, unknown>;
  /** The person who starts it. Without one, nobody signed in can read it. */
  owner?: WorkspaceOwner | null;
}

/** Left out, a list holds every conversation. With null, nobody is asking, so it holds none. */
export type ConversationReader = WorkspaceOwner | null;

export interface ListConversationsOptions {
  projectId: string;
  /** Lists only what this person started. */
  reader?: ConversationReader;
  limit?: number;
  offset?: number;
  /** Opaque cursor for keyset pagination. Empty string = first page in cursor mode. */
  cursor?: string;
}

export interface UpdateConversationInput {
  title?: string;
  visibility?: ConversationVisibility;
  parentCommitHash?: string | null;
  positionX?: number;
  positionY?: number;
  metadata?: Record<string, unknown>;
  provider?: string | null;
  model?: string | null;
}

/**
 * Insert a new conversation
 */
export async function insertConversation(
  db: AnyDB,
  input: CreateConversationInput
): Promise<Conversation> {
  const conversationId = generateConversationId();
  const createdAt = new Date();
  const metadataJson = input.metadata ? JSON.stringify(input.metadata) : null;

  const [conversation] = await db
    .insert(conversations)
    .values({
      conversationId,
      projectId: input.projectId,
      title: input.title ?? null,
      parentCommitHash: input.parentCommitHash ?? null,
      positionX: input.positionX ?? null,
      positionY: input.positionY ?? null,
      createdAt,
      commitTrackingStartedAt: createdAt,
      metadataJson,
      ownerPrincipalKind: input.owner?.kind ?? null,
      ownerPrincipalId: input.owner?.id ?? null,
    })
    .returning();

  return conversation;
}

type ConversationAccess = Pick<
  Conversation,
  'visibility' | 'ownerPrincipalKind' | 'ownerPrincipalId'
>;

/** Only the person who started a conversation lists it, writes in it, changes it or shares it. */
export function isConversationOwner(conversation: ConversationAccess, person: ConversationReader) {
  return (
    person !== null &&
    conversation.ownerPrincipalKind === person.kind &&
    conversation.ownerPrincipalId === person.id
  );
}

/** Whether somebody who may read the project may read this conversation in it, given its link. */
export function canReadConversation(conversation: ConversationAccess, reader: ConversationReader) {
  return conversation.visibility === 'project' || isConversationOwner(conversation, reader);
}

export function ownConversations(reader: ConversationReader | undefined): SQL | undefined {
  if (reader === undefined) return undefined;
  if (reader === null) return sql`FALSE`;
  return and(
    eq(conversations.ownerPrincipalKind, reader.kind),
    eq(conversations.ownerPrincipalId, reader.id)
  );
}

/** Of the named conversations and turns, the first conversation this person may not read. */
export async function findWithheldConversation(
  db: AnyDB,
  reader: ConversationReader,
  named: { conversationIds: string[]; turnHashes: string[]; reading: boolean }
): Promise<Conversation | null> {
  const { conversationIds, turnHashes } = named;
  const allowed = named.reading ? canReadConversation : isConversationOwner;
  if (!conversationIds.length && !turnHashes.length) return null;
  const rows = await db
    .select()
    .from(conversations)
    .where(
      or(
        conversationIds.length ? inArray(conversations.conversationId, conversationIds) : undefined,
        turnHashes.length
          ? inArray(
              conversations.conversationId,
              db
                .select({ id: turns.conversationId })
                .from(turns)
                .where(inArray(turns.turnHash, turnHashes))
            )
          : undefined
      )
    );
  return rows.find((row) => !allowed(row, reader)) ?? null;
}

/**
 * Find conversation by ID
 */
export async function findConversationById(
  db: AnyDB,
  conversationId: string
): Promise<Conversation | null> {
  const [conversation] = await db
    .select()
    .from(conversations)
    .where(eq(conversations.conversationId, conversationId))
    .limit(1);

  return conversation ?? null;
}

/**
 * Find a conversation by either its conversationId (e.g. `conv_abc123`) or
 * its alias scoped to a project. ID lookup wins; alias is the fallback.
 *
 * Returns null when neither form matches inside the given project.
 */
export async function findConversationByAliasOrId(
  db: AnyDB,
  projectId: string,
  valueOrAlias: string
): Promise<Conversation | null> {
  // ID-shaped lookup first (cheap and unambiguous)
  if (valueOrAlias.startsWith('conv_')) {
    const [byId] = await db
      .select()
      .from(conversations)
      .where(
        and(eq(conversations.conversationId, valueOrAlias), eq(conversations.projectId, projectId))
      )
      .limit(1);
    if (byId) return byId;
  }

  // Alias fallback — scoped to project
  const [byAlias] = await db
    .select()
    .from(conversations)
    .where(and(eq(conversations.alias, valueOrAlias), eq(conversations.projectId, projectId)))
    .limit(1);

  return byAlias ?? null;
}

const ALIAS_FORMAT = /^[a-z][a-z0-9_]{0,63}$/;
const MAX_COLLISION_SUFFIX = 99;

function isUniqueViolation(err: unknown): boolean {
  // postgres.js exposes `code`; Drizzle 0.45 wraps that error as `cause`.
  const seen = new Set<unknown>();
  let current: unknown = err;

  while (typeof current === 'object' && current !== null && !seen.has(current)) {
    seen.add(current);
    if ((current as { code?: unknown }).code === '23505') return true;
    current = (current as { cause?: unknown }).cause;
  }

  return false;
}

/**
 * Atomically set conversation.alias only when it is currently NULL. On unique
 * violation against another conversation in the same project, retries with
 * suffixes `_2`, `_3`, …, up to `_99`.
 *
 * Returns:
 *   - the alias actually written, on success
 *   - the alias another worker had already written, when the row's alias is
 *     no longer NULL by the time the UPDATE reaches the database
 *   - null when all 99 candidates collide
 */
export async function setAliasIfNull(
  db: AnyDB,
  conversationId: string,
  baseAlias: string
): Promise<string | null> {
  if (!ALIAS_FORMAT.test(baseAlias)) {
    throw new Error(`Invalid alias format: ${baseAlias}`);
  }

  for (let i = 1; i <= MAX_COLLISION_SUFFIX; i++) {
    const candidate = i === 1 ? baseAlias : `${baseAlias}_${i}`;
    try {
      const updated = await db
        .update(conversations)
        .set({ alias: candidate })
        .where(and(eq(conversations.conversationId, conversationId), isNull(conversations.alias)))
        .returning({ alias: conversations.alias });

      if (updated.length > 0) {
        return updated[0].alias ?? null;
      }

      // No row updated → either conversation does not exist OR alias was
      // already set by another worker. Re-fetch to distinguish and return.
      const [existing] = await db
        .select({ alias: conversations.alias })
        .from(conversations)
        .where(eq(conversations.conversationId, conversationId))
        .limit(1);
      return existing?.alias ?? null;
    } catch (err) {
      if (isUniqueViolation(err)) continue; // try next suffix
      throw err;
    }
  }

  return null;
}

/**
 * Manual rename — overwrites the current alias unconditionally.
 *
 * Throws:
 *   - "Invalid alias format" when newAlias does not match the canonical regex
 *   - the underlying postgres unique-violation error when the alias is taken
 *     in the same project (caller should translate to HTTP 409)
 */
export async function renameConversation(
  db: AnyDB,
  conversationId: string,
  newAlias: string
): Promise<void> {
  if (!ALIAS_FORMAT.test(newAlias)) {
    throw new Error(`Invalid alias format: ${newAlias}`);
  }

  await db
    .update(conversations)
    .set({ alias: newAlias })
    .where(eq(conversations.conversationId, conversationId));
}

/** Record the latest commit and close the current pending turn window. */
export async function markConversationCommitted(
  db: AnyDB,
  conversationId: string,
  commitHash: string,
  committedAt = new Date()
): Promise<Conversation | null> {
  const [updated] = await db
    .update(conversations)
    .set({ committedAs: commitHash, committedAt, commitTrackingStartedAt: null })
    .where(eq(conversations.conversationId, conversationId))
    .returning();

  return updated ?? null;
}

/** Record the latest project commit and close each source's pending turn window. */
export async function markProjectConversationsCommitted(
  db: AnyDB,
  projectId: string,
  conversationIds: string[],
  commitHash: string,
  committedAt = new Date()
): Promise<string[]> {
  const uniqueIds = [...new Set(conversationIds.filter(Boolean))];
  if (uniqueIds.length === 0) return [];

  const updated = await db
    .update(conversations)
    .set({ committedAs: commitHash, committedAt, commitTrackingStartedAt: null })
    .where(
      and(eq(conversations.projectId, projectId), inArray(conversations.conversationId, uniqueIds))
    )
    .returning({ conversationId: conversations.conversationId });

  return updated.map((row) => row.conversationId);
}

/**
 * Find conversations by project
 *
 * Supports two pagination modes:
 * - **Offset mode** (default): pass limit/offset, returns Conversation[]
 * - **Cursor mode**: pass cursor (empty string for first page), returns CursorPage<Conversation>
 */
export async function findConversationsByProject(
  db: AnyDB,
  options: ListConversationsOptions & { cursor: string }
): Promise<CursorPage<Conversation>>;
export async function findConversationsByProject(
  db: AnyDB,
  options: Omit<ListConversationsOptions, 'cursor'>
): Promise<Conversation[]>;
export async function findConversationsByProject(
  db: AnyDB,
  options: ListConversationsOptions
): Promise<Conversation[] | CursorPage<Conversation>> {
  const limit = options.limit ?? 100;

  if (options.cursor !== undefined) {
    // Cursor pagination mode
    const conditions = [
      eq(conversations.projectId, options.projectId),
      ownConversations(options.reader),
    ];

    if (options.cursor !== '') {
      const { t, k } = decodeCursor(options.cursor);
      const cursorDate = new Date(t);
      // Keyset: (created_at < t) OR (created_at = t AND conversation_id < k)
      conditions.push(
        or(
          lt(conversations.createdAt, cursorDate),
          and(eq(conversations.createdAt, cursorDate), lt(conversations.conversationId, k))
        )!
      );
    }

    const rows = await db
      .select()
      .from(conversations)
      .where(and(...conditions))
      .orderBy(desc(conversations.createdAt), desc(conversations.conversationId))
      .limit(limit + 1);

    return toCursorPage(rows, limit, (c) => ({
      t: c.createdAt.toISOString(),
      k: c.conversationId,
    }));
  }

  // Legacy offset/limit mode
  const offset = options.offset ?? 0;

  return db
    .select()
    .from(conversations)
    .where(and(eq(conversations.projectId, options.projectId), ownConversations(options.reader)))
    .orderBy(desc(conversations.createdAt))
    .limit(limit)
    .offset(offset);
}

/**
 * Update a conversation
 *
 * Fix 8: Removed the preliminary read (TOCTOU). The UPDATE itself returns the
 * updated row; if 0 rows are returned the conversation does not exist.
 */
export async function updateConversation(
  db: AnyDB,
  conversationId: string,
  updates: UpdateConversationInput
): Promise<Conversation | null> {
  const updateData: Partial<NewConversation> = {};
  if (updates.title !== undefined) {
    updateData.title = updates.title;
  }
  if (updates.visibility !== undefined) {
    updateData.visibility = updates.visibility;
  }
  if (updates.parentCommitHash !== undefined) {
    updateData.parentCommitHash = updates.parentCommitHash;
  }
  if (updates.positionX !== undefined) {
    updateData.positionX = updates.positionX;
  }
  if (updates.positionY !== undefined) {
    updateData.positionY = updates.positionY;
  }
  if (updates.metadata !== undefined) {
    updateData.metadataJson = JSON.stringify(updates.metadata);
  }
  if (updates.provider !== undefined) {
    updateData.provider = updates.provider;
  }
  if (updates.model !== undefined) {
    updateData.model = updates.model;
  }

  const [updated] = await db
    .update(conversations)
    .set(updateData)
    .where(eq(conversations.conversationId, conversationId))
    .returning();

  return updated ?? null;
}

/**
 * Delete an uncommitted, unreferenced conversation.
 *
 * The guard lives at the storage boundary as well as the HTTP boundary so a
 * new caller cannot erase source rows through cascading foreign keys. Project
 * erasure deliberately uses the project lifecycle instead of this function.
 */
export async function deleteConversation(db: AnyDB, conversationId: string): Promise<boolean> {
  const [existing] = await db
    .select({ projectId: conversations.projectId })
    .from(conversations)
    .where(eq(conversations.conversationId, conversationId));
  return existing
    ? (await deleteConversationAndUnlinkSources(db, existing.projectId, conversationId)) !== null
    : false;
}

export async function deleteConversationAndUnlinkSources(
  db: AnyDB,
  projectId: string,
  conversationId: string,
  receiptFor?: { workspaceId: string; owner: WorkspaceOwner | null }
): Promise<{ previous_workspace_revision?: number; workspace_revision?: number } | null> {
  return db.transaction(async (tx) => {
    const sources = sql`${drafts.workspaceStateJson}->'sourceBundle'`;
    // Older Chat sources encode the conversation as the last segment of their id.
    // A non-blank explicit conversationId takes precedence over that legacy id.
    const remainingSources = sql<unknown[]>`(
      SELECT coalesce(jsonb_agg(source ORDER BY position), '[]'::jsonb)
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(${sources}) = 'array'
        THEN ${sources} ELSE '[]'::jsonb END) WITH ORDINALITY AS item(source, position)
      WHERE (source->>'type' = 'chat' AND CASE
        WHEN jsonb_typeof(source->'conversationId') = 'string' AND source->>'conversationId' ~ '[^[:space:]]'
          THEN source->>'conversationId'
        ELSE substring(source->>'id' FROM '(?:^|:)(conv_[A-Za-z0-9_-]+)$')
        END = ${conversationId}) IS NOT TRUE
    )`;
    // Chat sends lock the Workspace before the conversation. Match that order,
    // including a stable order across Workspaces which share the same source.
    const linkedWorkspaces = await tx
      .select({
        id: drafts.id,
        workspaceId: drafts.workspaceId,
        state: drafts.workspaceStateJson,
        sourceBundle: remainingSources,
        revision: drafts.revision,
        ownerKind: drafts.ownerPrincipalKind,
        ownerId: drafts.ownerPrincipalId,
      })
      .from(drafts)
      .where(
        and(
          eq(drafts.projectId, projectId),
          isNotNull(drafts.workspaceId),
          eq(drafts.status, 'editing'),
          sql`COALESCE(${drafts.workspaceStateJson}->>'status','draft') <> 'committed'`,
          sql`jsonb_typeof(${sources}) = 'array' AND ${remainingSources} <> ${sources}`
        )
      )
      .orderBy(drafts.id)
      .for('no key update');
    const identity = and(
      eq(conversations.projectId, projectId),
      eq(conversations.conversationId, conversationId)
    );
    const [conversation] = await tx
      .select({ committedAs: conversations.committedAs })
      .from(conversations)
      .where(identity)
      .for('update');
    if (!conversation) return null;
    if (
      conversation.committedAs ||
      (await hasConversationSourceCommitReferences(tx, projectId, conversationId))
    )
      throw new ConversationHistoryReferencedError(conversationId);

    let receipt = {};
    for (const link of linkedWorkspaces) {
      const updated = await updateDraft(
        tx,
        link.id,
        {
          workspace_state: {
            ...link.state,
            sourceBundle: link.sourceBundle,
            updatedAt: new Date().toISOString(),
          },
        },
        link.revision
      );
      if (
        receiptFor &&
        receiptFor.workspaceId === link.workspaceId &&
        (!receiptFor.owner ||
          (receiptFor.owner.kind === link.ownerKind && receiptFor.owner.id === link.ownerId))
      )
        receipt = {
          previous_workspace_revision: link.revision,
          workspace_revision: updated.revision,
        };
    }
    await tx.delete(conversations).where(identity);
    return receipt;
  });
}

/**
 * Get turn count for a conversation
 */
export async function getConversationTurnCount(db: AnyDB, conversationId: string): Promise<number> {
  const [result] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(turns)
    .where(eq(turns.conversationId, conversationId));

  return Number(result?.count ?? 0);
}

/** Return turn counts for a page of conversations with one grouped query. */
export async function getConversationTurnCounts(
  db: AnyDB,
  conversationIds: string[]
): Promise<Map<string, number>> {
  if (conversationIds.length === 0) return new Map();

  const rows = await db
    .select({
      conversationId: turns.conversationId,
      count: sql<number>`count(*)::int`,
    })
    .from(turns)
    .where(inArray(turns.conversationId, conversationIds))
    .groupBy(turns.conversationId);

  return new Map(rows.map((row) => [row.conversationId, Number(row.count)]));
}
