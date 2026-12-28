/**
 * @t3x-dev/storage
 *
 * T3X Storage - PostgreSQL persistence layer with Drizzle ORM.
 *
 * Supports multiple backends:
 * - Embedded PostgreSQL: Local development (crash-safe, via @t3x-dev/storage/embedded)
 * - PostgreSQL: Docker/production (postgres.js driver)
 * - Supabase: Cloud deployment (via @t3x-dev/storage/supabase)
 *
 * Usage:
 *
 * ```typescript
 * // Local development (embedded PostgreSQL)
 * import { createEmbeddedStorage } from '@t3x-dev/storage/embedded';
 * const db = await createEmbeddedStorage({ dataDir: '.t3x/pg-data' });
 *
 * // Docker / production
 * import { createPostgresRuntimeStorage } from '@t3x-dev/storage';
 * const db = await createPostgresRuntimeStorage({ connectionString: process.env.DATABASE_URL });
 *
 * // Supabase
 * import { createSupabaseStorage } from '@t3x-dev/storage/supabase';
 * const db = await createSupabaseStorage({ connectionString: process.env.SUPABASE_URL });
 * ```
 */

// Database adapters
export {
  closePostgresStorage,
  createPostgresBootstrapStorage,
  createPostgresRuntimeStorage,
  createPostgresStorage,
  getPostgresClient,
  getPostgresDB,
  inspectPostgresSchema,
  migratePostgresStorage,
  POSTGRES_SCHEMA_VERSION,
  type PostgresConfig,
  type PostgresDB,
  type PostgresSchemaMetadata,
  type PostgresSchemaStatus,
  PostgresSchemaVersionError,
  type PostgresSchemaVersionErrorReason,
} from './adapters/postgres';
export {
  closeSupabaseStorage,
  createSupabaseStorage,
  getSupabaseDB,
  type SupabaseConfig,
  type SupabaseDB,
} from './adapters/supabase';

import type { PostgresDB } from './adapters/postgres';
import type { SupabaseDB } from './adapters/supabase';
export type AnyDB = PostgresDB | SupabaseDB;
// Backup / verify utilities
export { backupAllProjects, backupAsCfpack, type CfpackData } from './backup/backup';
export { type RestoreOptions, type RestoreResult, restoreFromCfpack } from './backup/restore';
export {
  type VerifyChainResult,
  type VerifyResult,
  verifyCommitHash,
  verifyHashChain,
} from './backup/verify';
// recordEvent helper + event type whitelist (realtime sync)
export {
  ALLOWED_EVENT_TYPES,
  type EventType,
  type RecordEventInput,
  recordEvent,
} from './events';
// Background jobs (events retention cleanup, etc.)
export { type CleanupOptions, cleanupOldEvents } from './jobs/cleanup-events';
// Query functions
export * from './queries';
export * from './queries/github-connections';
export * from './queries/mcp-authorization-attempts';
export {
  pendingMcpApproval,
  redeemMcpAuthorizationCode,
  storeMcpAuthorizationCode,
} from './queries/mcp-authorization-codes';
export * from './queries/mcp-preselections';
// Local provider credentials stored in global_settings
export {
  deleteProviderCredential,
  getProviderCredentialBundle,
  type LocalProviderId,
  type ProviderCredentialBundle,
  type UpdateProviderCredentialTestResultInput,
  type UpsertProviderCredentialInput,
  updateProviderCredentialTestResult,
  upsertProviderCredential,
} from './queries/provider-credentials';
export { getTimedOutRuns, markRunAsTimeout } from './queries/runs';
// Schema (table definitions and types)
// (events outbox is already re-exported via schema.ts; do not add a duplicate line here)
export * from './schema';
// Extraction Feedback Schema (Anchoring L4)
export * from './schema-extraction-feedback';
// Observable Metrics Schema (event tracking)
export * from './schema-metrics';
// Node Modifications Schema (audit trail)
export * from './schema-node-modifications';
export * from './schema-transition-commits';
// Tree State (source-of-truth for current trees)
export * from './schema-tree-state';
// Schema (leaves, pins, conversation_contexts)
// @see docs/specification/semantic-layer-architecture.md
export * from './schema-trees';
