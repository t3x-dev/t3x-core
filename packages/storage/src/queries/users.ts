/**
 * Users & Accounts Queries
 *
 * CRUD operations for users + accounts tables using Drizzle ORM.
 *
 * Multi-provider auth with email-based auto-linking:
 * 1. Look up account by (provider, provider_account_id)
 * 2. If email is provided and verified, look up user by email (auto-link)
 * 3. Otherwise, create new user + account
 */

import { randomUUID } from 'node:crypto';
import type { Account, User } from '@t3x-dev/core';
import { and, asc, eq, ilike, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import { namespaces } from '../schema';
import { type AccountRecord, accounts, type UserRecord, users } from '../schema-trees';

// ============================================================
// Constants
// ============================================================

const USER_ID_PREFIX = 'user_';
const ACCT_ID_PREFIX = 'acct_';
const ID_RANDOM_LENGTH = 12;
const IDENTITY_LOCK_NAMESPACE = 0x4944;

// ============================================================
// Types
// ============================================================

export interface CreateUserInput {
  /** OAuth provider name (e.g., 'github', 'google') */
  provider: string;
  /** User ID from the OAuth provider */
  provider_id: string;
  /** Email address (may be null) */
  email?: string | null;
  /** Whether the provider has verified the email */
  email_verified?: boolean;
  /** Display name */
  name?: string | null;
  /** Avatar URL */
  avatar_url?: string | null;
}

export interface CreateLocalUserInput {
  /** Username for local auth */
  username: string;
  /** Bcrypt hash of the password */
  passwordHash: string;
  /** Display name (optional, defaults to username) */
  name?: string;
}

export interface UserSearchProfile {
  id: string;
  username: string | null;
  name: string | null;
  avatarUrl: string | null;
}

// ============================================================
// Internal Helpers
// ============================================================

/** Generate a user_ prefixed ID */
function generateUserId(): string {
  return `${USER_ID_PREFIX}${randomUUID().replace(/-/g, '').slice(0, ID_RANDOM_LENGTH)}`;
}

/** Generate an acct_ prefixed ID */
function generateAccountId(): string {
  return `${ACCT_ID_PREFIX}${randomUUID().replace(/-/g, '').slice(0, ID_RANDOM_LENGTH)}`;
}

export function normalizeUsername(username: string): string {
  return username.trim().normalize('NFKC').toLocaleLowerCase('en-US');
}

export function normalizeEmail(email: string): string {
  return email.trim().normalize('NFKC').toLocaleLowerCase('en-US');
}

async function acquireIdentityLocks(db: AnyDB, keys: string[]): Promise<void> {
  for (const key of [...new Set(keys)].sort()) {
    await db.execute(
      sql`SELECT pg_advisory_xact_lock(${IDENTITY_LOCK_NAMESPACE}::int, hashtext(${key})::int)`
    );
  }
}

// ============================================================
// Query Functions
// ============================================================

/**
 * Create a new user record (no account).
 */
export async function createUser(
  db: AnyDB,
  input: {
    email?: string | null;
    email_verified?: boolean;
    name?: string | null;
    avatar_url?: string | null;
  }
): Promise<User> {
  const id = generateUserId();

  const [row] = await db
    .insert(users)
    .values({
      id,
      email: input.email ? normalizeEmail(input.email) : null,
      emailVerified: input.email_verified ?? false,
      name: input.name ?? null,
      avatarUrl: input.avatar_url ?? null,
    })
    .returning();

  return rowToUser(row);
}

/**
 * Create a new account record linking a provider to a user.
 */
export async function createAccount(
  db: AnyDB,
  input: { user_id: string; provider: string; provider_account_id: string }
): Promise<Account> {
  const id = generateAccountId();

  const [row] = await db
    .insert(accounts)
    .values({
      id,
      userId: input.user_id,
      provider: input.provider,
      providerAccountId: input.provider_account_id,
    })
    .returning();

  return rowToAccount(row);
}

/**
 * Find an account by provider + provider account ID.
 */
export async function findAccountByProvider(
  db: AnyDB,
  provider: string,
  providerAccountId: string
): Promise<Account | null> {
  const [row] = await db
    .select()
    .from(accounts)
    .where(and(eq(accounts.provider, provider), eq(accounts.providerAccountId, providerAccountId)))
    .limit(1);

  return row ? rowToAccount(row) : null;
}

/**
 * Find a user by email.
 */
export async function findUserByEmail(db: AnyDB, email: string): Promise<User | null> {
  const [row] = await db
    .select()
    .from(users)
    .where(eq(users.email, normalizeEmail(email)))
    .limit(1);

  return row ? rowToUser(row) : null;
}

/**
 * Find a user by ID.
 */
export async function findUserById(db: AnyDB, id: string): Promise<User | null> {
  const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);

  return row ? rowToUser(row) : null;
}

/** Shown instead of a person who deleted their account. Hosted T3X keeps this username reserved. */
export const DELETED_USER = { username: 'deleted-user', name: 'Deleted user', avatarUrl: null };

/** Resolve public identity fields for known user IDs without exposing private account data. */
export async function findUserProfilesByIds(
  db: AnyDB,
  ids: string[]
): Promise<(UserSearchProfile & { username: string; namespace: string | null })[]> {
  if (!ids.length) return [];
  const rows = await db
    .select({
      id: users.id,
      username: users.username,
      name: users.name,
      avatarUrl: users.avatarUrl,
      closedAt: users.closedAt,
      // A person can choose another address for their page than their username.
      namespace: namespaces.slug,
    })
    .from(users)
    .leftJoin(
      namespaces,
      and(eq(namespaces.ownerUserId, users.id), eq(namespaces.kind, 'personal'))
    )
    .where(inArray(users.id, ids));
  return rows.flatMap(({ closedAt, ...row }) =>
    closedAt
      ? [{ id: row.id, ...DELETED_USER, namespace: null }]
      : row.username
        ? [{ ...row, username: row.username }]
        : []
  );
}

/** Search safe public identity fields for the collaborator picker. */
export async function searchUserProfiles(
  db: AnyDB,
  query: string,
  options: { excludeUserId?: string; limit?: number } = {}
): Promise<UserSearchProfile[]> {
  const normalized = normalizeUsername(query);
  if (normalized.length < 2) return [];
  const escaped = normalized.replace(/[%_\\]/g, '\\$&');
  const match = or(ilike(users.username, `%${escaped}%`), ilike(users.name, `%${escaped}%`));
  const where = and(
    match,
    isNull(users.closedAt),
    options.excludeUserId ? ne(users.id, options.excludeUserId) : undefined
  );
  const relevance = sql`CASE
    WHEN ${ilike(users.username, escaped)} THEN 0
    WHEN ${ilike(users.name, escaped)} THEN 1
    ELSE 2
  END`;

  return db
    .select({
      id: users.id,
      username: users.username,
      name: users.name,
      avatarUrl: users.avatarUrl,
    })
    .from(users)
    .where(where)
    .orderBy(relevance, asc(users.username), asc(users.id))
    .limit(Math.min(Math.max(options.limit ?? 8, 1), 20));
}

/**
 * List all accounts linked to a user.
 */
export async function findAccountsByUser(db: AnyDB, userId: string): Promise<Account[]> {
  const rows = await db.select().from(accounts).where(eq(accounts.userId, userId));

  return rows.map(rowToAccount);
}

/**
 * Find or create a user by OAuth provider (3-step algorithm).
 *
 * Step 1: Look up account by (provider, provider_account_id)
 *   → Found: return existing user (update profile if changed)
 *
 * Step 2: If email is provided and email_verified:
 *   Look up user by email (email-based auto-linking)
 *   → Found: create new account linked to existing user, return user
 *
 * Step 3: No match: create new user + create account record
 */
export async function findOrCreateUser(db: AnyDB, input: CreateUserInput): Promise<User> {
  const providerKey = `provider:${input.provider}:${input.provider_id}`;
  const normalizedEmail = input.email ? normalizeEmail(input.email) : null;

  return db.transaction(async (tx) => {
    await acquireIdentityLocks(tx, [
      providerKey,
      ...(normalizedEmail && input.email_verified ? [`email:${normalizedEmail}`] : []),
    ]);
    return findOrCreateUserLocked(tx, {
      ...input,
      email: normalizedEmail,
    });
  });
}

/**
 * A sign-in service refreshes only its own photo, which is a web address. A picture that the person
 * chose, or '' for initials, stays.
 */
const keepChosenPicture = (photo: string) =>
  sql<string>`CASE WHEN ${users.avatarUrl} IS NULL OR ${users.avatarUrl} LIKE 'http%'
    THEN ${photo} ELSE ${users.avatarUrl} END`;

async function findOrCreateUserLocked(db: AnyDB, input: CreateUserInput): Promise<User> {
  // Step 1: Look up by provider account
  const existingAccount = await findAccountByProvider(db, input.provider, input.provider_id);

  if (existingAccount) {
    // Account exists — find and optionally update user profile
    const user = await findUserById(db, existingAccount.user_id);
    if (!user) {
      // Orphan account — shouldn't happen, but handle gracefully
      throw new Error(
        `Account ${existingAccount.id} references missing user ${existingAccount.user_id}`
      );
    }

    // Update profile fields if they changed
    const updates: Partial<{
      name: string | null;
      email: string | null;
      avatarUrl: string | null | ReturnType<typeof keepChosenPicture>;
      emailVerified: boolean;
    }> = {};
    if (input.name && !user.name) updates.name = input.name;
    if (
      input.email_verified &&
      input.email !== undefined &&
      input.email !== user.email &&
      !user.email_verified
    ) {
      updates.email = input.email;
    }
    if (input.avatar_url && input.avatar_url !== user.avatar_url)
      updates.avatarUrl = keepChosenPicture(input.avatar_url);
    // Upgrade email_verified to true if provider confirms (never downgrade)
    if (input.email_verified && !user.email_verified) updates.emailVerified = true;

    if (Object.keys(updates).length > 0) {
      const [updated] = await db
        .update(users)
        .set(updates)
        .where(eq(users.id, user.id))
        .returning();
      return rowToUser(updated);
    }

    return user;
  }

  // Step 2: Email-based auto-linking
  if (input.email && input.email_verified) {
    const existingUser = await findUserByEmail(db, input.email);

    if (existingUser) {
      // Link new provider account to existing user
      await createAccount(db, {
        user_id: existingUser.id,
        provider: input.provider,
        provider_account_id: input.provider_id,
      });

      // Update profile if needed (avatar, name)
      const updates: Partial<{
        name: string | null;
        avatarUrl: string | null | ReturnType<typeof keepChosenPicture>;
        emailVerified: boolean;
      }> = {};
      if (input.name && !existingUser.name) updates.name = input.name;
      if (input.avatar_url && !existingUser.avatar_url)
        updates.avatarUrl = keepChosenPicture(input.avatar_url);
      if (!existingUser.email_verified) updates.emailVerified = true;

      if (Object.keys(updates).length > 0) {
        const [updated] = await db
          .update(users)
          .set(updates)
          .where(eq(users.id, existingUser.id))
          .returning();
        return rowToUser(updated);
      }

      return existingUser;
    }
  }

  // Step 3: Create new user + account
  const newUser = await createUser(db, {
    email: input.email_verified ? input.email : null,
    email_verified: input.email_verified,
    name: input.name,
    avatar_url: input.avatar_url,
  });

  await createAccount(db, {
    user_id: newUser.id,
    provider: input.provider,
    provider_account_id: input.provider_id,
  });

  return newUser;
}

/**
 * Update a user's profile fields (name, avatar_url).
 *
 * Only mutable fields are accepted. Email is bound to
 * OAuth provider and cannot be changed here.
 * Returns null if user not found.
 */
export async function updateUser(
  db: AnyDB,
  userId: string,
  data: {
    name?: string;
    avatar_url?: string;
    default_provider?: string | null;
    default_model?: string | null;
    default_extraction_style?: {
      granularity: 'concise' | 'balanced' | 'detailed';
      quote_length: 'minimal' | 'contextual';
      update_stance: 'conservative' | 'balanced' | 'aggressive';
      tier3: 'skip' | 'extract';
    } | null;
  }
): Promise<User | null> {
  const updates: Partial<{
    name: string;
    avatarUrl: string;
    defaultProvider: string | null;
    defaultModel: string | null;
    defaultExtractionStyle: {
      granularity: 'concise' | 'balanced' | 'detailed';
      quote_length: 'minimal' | 'contextual';
      update_stance: 'conservative' | 'balanced' | 'aggressive';
      tier3: 'skip' | 'extract';
    } | null;
  }> = {};
  if (data.name !== undefined) updates.name = data.name;
  if (data.avatar_url !== undefined) updates.avatarUrl = data.avatar_url;
  if (data.default_provider !== undefined) updates.defaultProvider = data.default_provider;
  if (data.default_model !== undefined) updates.defaultModel = data.default_model;
  if (data.default_extraction_style !== undefined)
    updates.defaultExtractionStyle = data.default_extraction_style;

  if (Object.keys(updates).length === 0) return findUserById(db, userId);

  const result = await db.update(users).set(updates).where(eq(users.id, userId)).returning();

  return result[0] ? rowToUser(result[0]) : null;
}

// ============================================================
// Local Auth Query Functions
// ============================================================

/**
 * Find a user by username (for local auth login).
 *
 * Returns the raw UserRecord (includes passwordHash) so the API layer
 * can verify the password. Returns null if no user with that username.
 */
export async function findUserByUsername(db: AnyDB, username: string): Promise<UserRecord | null> {
  const [row] = await db
    .select()
    .from(users)
    .where(eq(users.username, normalizeUsername(username)))
    .limit(1);

  return row ?? null;
}

/**
 * Create a new local user (username + password, no OAuth).
 *
 * Used by the open-source register endpoint.
 * Returns the User type (no passwordHash exposed).
 */
export async function createLocalUser(db: AnyDB, input: CreateLocalUserInput): Promise<User> {
  const id = generateUserId();

  const [row] = await db
    .insert(users)
    .values({
      id,
      username: normalizeUsername(input.username),
      passwordHash: input.passwordHash,
      name: input.name ?? normalizeUsername(input.username),
    })
    .returning();

  return rowToUser(row);
}

export type UnlinkAccountResult = 'unlinked' | 'not_found' | 'last_sign_in_method';

export async function unlinkAccount(
  db: AnyDB,
  userId: string,
  accountId: string
): Promise<UnlinkAccountResult> {
  return db.transaction(async (tx) => {
    await acquireIdentityLocks(tx, [`user:${userId}`]);
    const [user] = await tx
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    const linked = await tx
      .select({ id: accounts.id })
      .from(accounts)
      .where(eq(accounts.userId, userId));
    if (!linked.some((account) => account.id === accountId)) return 'not_found';
    if (!user?.passwordHash && linked.length === 1) return 'last_sign_in_method';
    await tx.delete(accounts).where(and(eq(accounts.id, accountId), eq(accounts.userId, userId)));
    return 'unlinked';
  });
}

// ============================================================
// Helpers
// ============================================================

/**
 * Convert database row to User type (snake_case API format).
 */
function rowToUser(row: UserRecord): User {
  return {
    id: row.id,
    email: row.email ?? null,
    email_verified: row.emailVerified,
    name: row.name ?? null,
    avatar_url: row.avatarUrl || null,
    username: row.username ?? null,
    created_at: row.createdAt.toISOString(),
    default_provider: row.defaultProvider ?? null,
    default_model: row.defaultModel ?? null,
    default_extraction_style: row.defaultExtractionStyle ?? null,
  };
}

/**
 * Convert database row to Account type (snake_case API format).
 */
function rowToAccount(row: AccountRecord): Account {
  return {
    id: row.id,
    user_id: row.userId,
    provider: row.provider,
    provider_account_id: row.providerAccountId,
    created_at: row.createdAt.toISOString(),
  };
}
