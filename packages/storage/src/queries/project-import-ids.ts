import { and, eq, inArray } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import { projectImportIds } from '../schema-transition-commits';

const ROWS_AT_ONCE = 500;

/** Read or write long lists without one very large statement. */
export async function inParts<T, R>(
  items: readonly T[],
  read: (part: T[]) => Promise<R[]>
): Promise<R[]> {
  const found: R[] = [];
  for (let start = 0; start < items.length; start += ROWS_AT_ONCE)
    found.push(...(await read(items.slice(start, start + ROWS_AT_ONCE))));
  return found;
}

const STORED_ID = /\b(?:conv|mat|trn|proj)_[A-Za-z0-9_-]+|sha256(?::|%3A)[a-f0-9]{64}/g;

/** Replace ids inside any JSON value. Text without a known id stays as it is. */
export function localized<T>(value: T, find: (id: string) => string | undefined): T {
  if (typeof value === 'string')
    return value.replace(STORED_ID, (id) => {
      const plain = id.replace('%3A', ':');
      const local = find(plain);
      if (!local) return id;
      return plain === id ? local : encodeURIComponent(local);
    }) as T;
  if (Array.isArray(value)) return value.map((part) => localized(part, find)) as T;
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, part]) => [key, localized(part, find)])
  ) as T;
}

/**
 * Saved versions keep the ids they were written with. Before showing where a change came from,
 * exchange those for the ids that the same conversations and files have in this project.
 */
export async function withLocalIds<T>(db: AnyDB, projectId: string, value: T): Promise<T> {
  const named = [...new Set(JSON.stringify(value ?? null).match(STORED_ID) ?? [])].map((id) =>
    id.replace('%3A', ':')
  );
  if (!named.length) return value;
  const rows = await inParts(named, (part) =>
    db
      .select({ sourceId: projectImportIds.sourceId, localId: projectImportIds.localId })
      .from(projectImportIds)
      .where(
        and(eq(projectImportIds.projectId, projectId), inArray(projectImportIds.sourceId, part))
      )
  );
  if (!rows.length) return value;
  const known = new Map(rows.map(({ sourceId, localId }) => [sourceId, localId]));
  return localized(value, (id) => known.get(id));
}
