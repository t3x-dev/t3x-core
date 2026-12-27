import { createHash } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import {
  CredentialEncryptionError,
  decryptCredential,
  encryptCredential,
} from '../lib/credential-encryption';
import { globalSettings } from '../schema';
import { deleteGlobalSetting, getGlobalSetting, setGlobalSetting } from './global-settings';

export interface GitHubConnection {
  login: string;
  connectedAt: string;
}

interface StoredConnection extends GitHubConnection {
  encryptedToken: string;
}

const connectionKey = (ownerId: string) => `github_connection_v1_${ownerId}`;
// Binding the envelope to its owner stops a copied row from working for somebody else.
const tokenContext = (ownerId: string) => `github:${ownerId}:token`;

/** Writes only if the row still holds what was read. The hash keeps its value out of SQL logs. */
async function replaceUnchanged(db: AnyDB, key: string, expected: string, next: unknown) {
  const digest = createHash('sha256').update(expected).digest('hex');
  const updated = await db
    .update(globalSettings)
    .set({ value: JSON.stringify(next), updatedAt: new Date() })
    .where(
      and(
        eq(globalSettings.key, key),
        sql`encode(sha256(convert_to(${globalSettings.value}, 'UTF8')), 'hex') = ${digest}`
      )
    )
    .returning({ key: globalSettings.key });
  return updated.length > 0;
}

/** One person's GitHub connection, without its token. */
export async function getGitHubConnection(
  db: AnyDB,
  ownerId: string
): Promise<GitHubConnection | null> {
  const stored = await getGlobalSetting<StoredConnection>(db, connectionKey(ownerId));
  return stored ? { login: stored.login, connectedAt: stored.connectedAt } : null;
}

/** Server only. The token must never reach a response, a prompt or a log. */
export async function getGitHubToken(db: AnyDB, ownerId: string): Promise<string | null> {
  const key = connectionKey(ownerId);
  const [row] = await db
    .select({ value: globalSettings.value })
    .from(globalSettings)
    .where(eq(globalSettings.key, key))
    .limit(1);
  if (!row) return null;
  const stored: StoredConnection = JSON.parse(row.value);
  // decryptCredential accepts old plaintext records. This store never had any.
  if (typeof stored.encryptedToken !== 'string' || !stored.encryptedToken.startsWith('t3xenc:'))
    throw new CredentialEncryptionError('Stored GitHub connection is malformed');
  const { plaintext, needsRotation } = decryptCredential(
    stored.encryptedToken,
    tokenContext(ownerId)
  );
  // Rewrap with the current key, unless the person replaced or removed the token meanwhile.
  if (needsRotation)
    await replaceUnchanged(db, key, row.value, {
      ...stored,
      encryptedToken: encryptCredential(plaintext, tokenContext(ownerId)),
    });
  return plaintext;
}

export async function saveGitHubConnection(
  db: AnyDB,
  ownerId: string,
  input: { login: string; token: string }
): Promise<GitHubConnection> {
  const connection = { login: input.login, connectedAt: new Date().toISOString() };
  await setGlobalSetting(db, connectionKey(ownerId), {
    ...connection,
    encryptedToken: encryptCredential(input.token, tokenContext(ownerId)),
  } satisfies StoredConnection);
  return connection;
}

export async function deleteGitHubConnection(db: AnyDB, ownerId: string): Promise<void> {
  await deleteGlobalSetting(db, connectionKey(ownerId));
}

/**
 * What happened to one prepared GitHub change.
 * `running` is claimed before GitHub is called, so two clicks cannot both write.
 */
export interface GitHubChangeRecord {
  state: 'running' | 'done' | 'failed' | 'unknown';
  /** Steps GitHub confirmed. A retry continues after them. */
  completed: number;
  startedAt: string;
  url?: string;
  message?: string;
}

const changeKey = (turnHash: string) => `github_change_v1_${turnHash}`;

export function getGitHubChange(db: AnyDB, turnHash: string): Promise<GitHubChangeRecord | null> {
  return getGlobalSetting<GitHubChangeRecord>(db, changeKey(turnHash));
}

/** Returns the claimed record, or null when the change is running, finished or uncertain. */
export async function claimGitHubChange(
  db: AnyDB,
  turnHash: string
): Promise<GitHubChangeRecord | null> {
  const key = changeKey(turnHash);
  const fresh: GitHubChangeRecord = {
    state: 'running',
    completed: 0,
    startedAt: new Date().toISOString(),
  };
  const inserted = await db
    .insert(globalSettings)
    .values({ key, value: JSON.stringify(fresh) })
    .onConflictDoNothing({ target: globalSettings.key })
    .returning({ key: globalSettings.key });
  if (inserted.length) return fresh;
  const [row] = await db
    .select({ value: globalSettings.value })
    .from(globalSettings)
    .where(eq(globalSettings.key, key))
    .limit(1);
  const current: GitHubChangeRecord | undefined = row && JSON.parse(row.value);
  if (current?.state !== 'failed') return null;
  const next = { ...fresh, completed: current.completed };
  return (await replaceUnchanged(db, key, row.value, next)) ? next : null;
}

export async function recordGitHubChange(
  db: AnyDB,
  turnHash: string,
  record: GitHubChangeRecord
): Promise<GitHubChangeRecord> {
  await setGlobalSetting(db, changeKey(turnHash), record);
  return record;
}
