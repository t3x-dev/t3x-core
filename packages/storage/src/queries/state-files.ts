import { createHash } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import { stateFiles } from '../schema-trees';

export type StateFile = Pick<typeof stateFiles.$inferSelect, 'mediaType' | 'bytes'>;

/**
 * Keep a file that the project's content can name by its SHA-256. The same file is stored once.
 * It is never removed on its own, because an earlier version may still name it.
 */
export async function saveStateFile(
  db: AnyDB,
  projectId: string,
  { mediaType, bytes }: StateFile
): Promise<string> {
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  await db
    .insert(stateFiles)
    .values({ projectId, sha256, mediaType, byteLength: bytes.length, bytes })
    .onConflictDoNothing();
  return sha256;
}

export async function findStateFile(
  db: AnyDB,
  projectId: string,
  sha256: string
): Promise<StateFile | null> {
  const [file] = await db
    .select({ mediaType: stateFiles.mediaType, bytes: stateFiles.bytes })
    .from(stateFiles)
    .where(and(eq(stateFiles.projectId, projectId), eq(stateFiles.sha256, sha256)));
  return file ? { ...file, bytes: Buffer.from(file.bytes) } : null;
}

/** The files of this list that the project does not have. */
export async function missingStateFiles(
  db: AnyDB,
  projectId: string,
  sha256s: readonly string[]
): Promise<string[]> {
  if (!sha256s.length) return [];
  const rows = await db
    .select({ sha256: stateFiles.sha256 })
    .from(stateFiles)
    .where(and(eq(stateFiles.projectId, projectId), inArray(stateFiles.sha256, [...sha256s])));
  const kept = new Set(rows.map((row) => row.sha256));
  return sha256s.filter((sha256) => !kept.has(sha256));
}
