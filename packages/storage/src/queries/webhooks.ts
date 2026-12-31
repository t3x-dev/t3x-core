/**
 * Webhook Queries
 *
 * CRUD operations for webhooks table using Drizzle ORM.
 * Webhooks subscribe to T3X events and receive POST callbacks.
 *
 * @see packages/storage/src/schema-trees.ts – webhooks table
 */

import { randomBytes, randomUUID } from 'node:crypto';
import { and, eq, isNull, or } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import { decryptCredential, encryptCredential } from '../lib/credential-encryption';
import { type WebhookRecord, webhooks } from '../schema-trees';

// ============================================================
// Constants
// ============================================================

const ID_PREFIX = 'wh_';
const ID_RANDOM_LENGTH = 12;

// ============================================================
// Types
// ============================================================

export interface WebhookOutput {
  webhook_id: string;
  project_id: string | null;
  url: string;
  events: string[];
  /** False for a webhook from before every message was signed. It needs a new secret to work. */
  signed: boolean;
  active: boolean;
  created_at: string;
  updated_at: string;
}

/** The secret is readable only in the answer that made it. */
export type WebhookWithSecret = WebhookOutput & { secret: string };

export interface CreateWebhookInput {
  url: string;
  events: string[];
  projectId?: string;
}

export interface UpdateWebhookInput {
  url?: string;
  events?: string[];
  active?: boolean;
}

// ============================================================
// Internal Helpers
// ============================================================

function generateWebhookId(): string {
  return `${ID_PREFIX}${randomUUID().replace(/-/g, '').slice(0, ID_RANDOM_LENGTH)}`;
}

// Binding the envelope to its webhook stops a copied row from signing for another one.
const secretContext = (id: string) => `webhook:${id}:secret`;
// The format of standardwebhooks.com, so its libraries can check the signature.
const newSecret = () => `whsec_${randomBytes(32).toString('base64')}`;

/**
 * Fix 13: active is now stored as INTEGER (1/0) to match the project-wide
 * integer-boolean convention. rowToWebhook converts 1 → true, 0 → false.
 */
export function rowToWebhook(row: WebhookRecord): WebhookOutput {
  return {
    webhook_id: row.webhookId,
    project_id: row.projectId ?? null,
    url: row.url,
    events: row.events as string[],
    signed: row.secret !== null,
    active: row.active === 1,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

// ============================================================
// Query Functions
// ============================================================

/** Create a webhook, with a secret that T3X makes and stores encrypted. */
export async function createWebhook(
  db: AnyDB,
  input: CreateWebhookInput
): Promise<WebhookWithSecret> {
  const id = generateWebhookId();
  const secret = newSecret();
  const now = new Date();

  const [row] = await db
    .insert(webhooks)
    .values({
      webhookId: id,
      projectId: input.projectId ?? null,
      url: input.url,
      events: input.events,
      secret: encryptCredential(secret, secretContext(id)),
      active: 1,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  return { ...rowToWebhook(row), secret };
}

/** Replace the secret. Messages signed with the old one stop at once. */
export async function renewWebhookSecret(db: AnyDB, id: string): Promise<WebhookWithSecret | null> {
  const secret = newSecret();
  const [row] = await db
    .update(webhooks)
    .set({ secret: encryptCredential(secret, secretContext(id)), updatedAt: new Date() })
    .where(eq(webhooks.webhookId, id))
    .returning();
  return row ? { ...rowToWebhook(row), secret } : null;
}

/** Server only: the bytes that sign a message, or null when the webhook has no secret in use. */
export async function getWebhookSigningKey(db: AnyDB, id: string): Promise<Buffer | null> {
  const [row] = await db
    .select({ secret: webhooks.secret })
    .from(webhooks)
    .where(eq(webhooks.webhookId, id))
    .limit(1);
  if (!row?.secret) return null;
  const { plaintext, needsRotation } = decryptCredential(row.secret, secretContext(id));
  // Rewrap with the current key, unless somebody replaced the secret meanwhile.
  if (needsRotation)
    await db
      .update(webhooks)
      .set({ secret: encryptCredential(plaintext, secretContext(id)) })
      .where(and(eq(webhooks.webhookId, id), eq(webhooks.secret, row.secret)));
  return plaintext.startsWith('whsec_')
    ? Buffer.from(plaintext.slice('whsec_'.length), 'base64')
    : Buffer.from(plaintext, 'utf8');
}

/**
 * List webhooks, optionally filtered by project.
 */
export async function listWebhooks(
  db: AnyDB,
  options: { projectId?: string } = {}
): Promise<WebhookOutput[]> {
  const conditions = [];

  if (options.projectId) {
    conditions.push(eq(webhooks.projectId, options.projectId));
  }

  const rows =
    conditions.length > 0
      ? await db
          .select()
          .from(webhooks)
          .where(and(...conditions))
      : await db.select().from(webhooks);

  return rows.map(rowToWebhook);
}

/**
 * Find a webhook by ID.
 */
export async function findWebhookById(db: AnyDB, id: string): Promise<WebhookOutput | null> {
  const [row] = await db.select().from(webhooks).where(eq(webhooks.webhookId, id)).limit(1);

  return row ? rowToWebhook(row) : null;
}

/**
 * Update a webhook.
 */
export async function updateWebhook(
  db: AnyDB,
  id: string,
  input: UpdateWebhookInput
): Promise<WebhookOutput | null> {
  const now = new Date();
  const updates: Record<string, unknown> = { updatedAt: now };

  if (input.url !== undefined) updates.url = input.url;
  if (input.events !== undefined) updates.events = input.events;
  // Fix 13: active stored as integer 1/0
  if (input.active !== undefined) updates.active = input.active ? 1 : 0;

  const [row] = await db
    .update(webhooks)
    .set(updates)
    .where(eq(webhooks.webhookId, id))
    .returning();

  return row ? rowToWebhook(row) : null;
}

/**
 * Delete a webhook.
 */
export async function deleteWebhook(db: AnyDB, id: string): Promise<boolean> {
  const [row] = await db.delete(webhooks).where(eq(webhooks.webhookId, id)).returning();
  return !!row;
}

/**
 * Find active webhooks matching a specific event, optionally filtered by project.
 *
 * Fix 12: Added limit(1000) to prevent unbounded scans when there are many
 * webhooks. Also pushes an OR filter (project_id IS NULL OR project_id = ?)
 * into the WHERE clause as an optimisation hint when a projectId is provided.
 *
 * Fix 13: Filters on active = 1 (integer) instead of active = 'true' (text).
 */
export async function findWebhooksByEvent(
  db: AnyDB,
  event: string,
  projectId?: string
): Promise<WebhookOutput[]> {
  // Fix 13: active stored as integer 1
  const conditions = [eq(webhooks.active, 1)];

  // Narrow to project-scoped + global (null project_id) webhooks when a
  // projectId is provided. This is an optimisation hint — the JS filter below
  // still enforces exact project matching for correctness.
  if (projectId) {
    conditions.push(or(isNull(webhooks.projectId), eq(webhooks.projectId, projectId))!);
  }

  const rows = await db
    .select()
    .from(webhooks)
    .where(and(...conditions))
    .limit(1000); // Fix 12: cap result set

  return rows
    .filter((row) => {
      const events = row.events as string[];
      if (!events.includes(event) && !events.includes('*')) return false;
      // If webhook is project-scoped, only match when projectId matches exactly
      if (row.projectId && row.projectId !== projectId) return false;
      return true;
    })
    .map(rowToWebhook);
}
