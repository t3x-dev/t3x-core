import { randomUUID } from 'node:crypto';
import { type confirmContentPublication, normalizeCatalogTags } from '@t3x-dev/application';
import { and, desc, eq, ilike, isNull, lt, or, sql } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import { namespaces, projects, contentSnapshots as snapshots } from '../schema';
import { decodeCursor, toCursorPage } from './pagination';

const receiptColumns = { snapshotId: snapshots.snapshotId, withdrawnAt: snapshots.withdrawnAt };

function receipt(row: { snapshotId: string; withdrawnAt: Date | null }) {
  return {
    snapshotId: row.snapshotId,
    status: row.withdrawnAt ? ('withdrawn' as const) : ('published' as const),
  };
}

export async function saveContentSnapshot(
  db: AnyDB,
  record: ReturnType<typeof confirmContentPublication>
) {
  const [inserted] = await db
    .insert(snapshots)
    .values({
      ...record,
      tags: normalizeCatalogTags(record.tags),
      snapshotId: `cs_${randomUUID()}`,
    })
    .onConflictDoNothing({
      target: [snapshots.namespaceId, snapshots.sourceProjectId, snapshots.previewDigest],
    })
    .returning(receiptColumns);
  if (inserted) return receipt(inserted);
  const [prior] = await db
    .select(receiptColumns)
    .from(snapshots)
    .where(
      and(
        eq(snapshots.namespaceId, record.namespaceId),
        eq(snapshots.sourceProjectId, record.sourceProjectId),
        eq(snapshots.previewDigest, record.previewDigest)
      )
    );
  if (!prior) throw new Error('Confirmed Content snapshot could not be read');
  return receipt(prior);
}

export async function withdrawContentSnapshot(
  db: AnyDB,
  namespaceId: string,
  snapshotId: string,
  actor: string
) {
  const identity = and(
    eq(snapshots.namespaceId, namespaceId),
    eq(snapshots.snapshotId, snapshotId)
  );
  const [updated] = await db
    .update(snapshots)
    .set({ withdrawnAt: new Date(), withdrawnBy: actor })
    .where(and(identity, isNull(snapshots.withdrawnAt)))
    .returning(receiptColumns);
  if (updated) return receipt(updated);
  const [existing] = await db.select(receiptColumns).from(snapshots).where(identity);
  return existing ? receipt(existing) : null;
}

/** Edit presentation metadata only; the fixed body and publication identity are untouched. */
export async function updateContentSnapshotMetadata(
  db: AnyDB,
  namespaceId: string,
  snapshotId: string,
  input: { title: string; summary: string; tags: string[] }
) {
  const identity = and(
    eq(snapshots.namespaceId, namespaceId),
    eq(snapshots.snapshotId, snapshotId),
    isNull(snapshots.withdrawnAt)
  );
  const [current] = await db
    .select({ tags: snapshots.tags })
    .from(snapshots)
    .where(identity)
    .for('update');
  if (!current) return null;
  const [updated] = await db
    .update(snapshots)
    .set({
      title: input.title,
      summary: input.summary,
      tags: normalizeCatalogTags(input.tags, current.tags),
    })
    .where(identity)
    .returning(receiptColumns);
  return updated ? receipt(updated) : null;
}

const summary = {
  snapshotId: snapshots.snapshotId,
  title: snapshots.title,
  summary: snapshots.summary,
  tags: snapshots.tags,
  publisher: { namespaceId: namespaces.namespaceId, slug: namespaces.slug },
  publishedAt: snapshots.publishedAt,
};
const published = isNull(snapshots.withdrawnAt);
const visibleSource = and(
  eq(snapshots.showSource, true),
  eq(projects.projectId, snapshots.sourceProjectId),
  eq(projects.visibility, 'public'),
  isNull(projects.deletedAt)
);
type PageOptions = { cursor?: string; limit: number };

function afterCursor(cursor?: string) {
  if (!cursor) return;
  const { t, k } = decodeCursor(cursor);
  const date = new Date(t);
  return or(
    lt(snapshots.publishedAt, date),
    and(eq(snapshots.publishedAt, date), lt(snapshots.snapshotId, k))
  );
}

function page<T extends { snapshotId: string; publishedAt: Date; tags: string[] }>(
  rows: T[],
  limit: number
) {
  return toCursorPage(
    rows.map((row) => ({
      ...row,
      tags: normalizeCatalogTags(row.tags),
      publishedAt: row.publishedAt.toISOString(),
    })),
    limit,
    (row) => ({ t: row.publishedAt, k: row.snapshotId })
  );
}

export async function listPublicContentSnapshots(
  db: AnyDB,
  options: PageOptions & { q?: string; projectId?: string; tag?: string; snapshotId?: string }
) {
  const pattern = options.q && `%${options.q.replace(/[%_\\]/g, '\\$&')}%`;
  const rows = await db
    .select(summary)
    .from(snapshots)
    .innerJoin(namespaces, eq(namespaces.namespaceId, snapshots.namespaceId))
    .leftJoin(projects, visibleSource)
    .where(
      and(
        published,
        options.snapshotId !== undefined ? eq(snapshots.snapshotId, options.snapshotId) : undefined,
        afterCursor(options.cursor),
        options.projectId ? eq(projects.projectId, options.projectId) : undefined,
        pattern
          ? or(
              ilike(snapshots.title, pattern),
              ilike(snapshots.summary, pattern),
              ilike(namespaces.slug, pattern),
              sql<boolean>`exists (
                select 1 from jsonb_array_elements_text(${snapshots.tags}) as content_tag(name)
                where content_tag.name ilike ${pattern}
              )`
            )
          : undefined,
        options.tag
          ? sql<boolean>`exists (
              select 1 from jsonb_array_elements_text(${snapshots.tags}) as content_tag(name)
              where lower(btrim(content_tag.name)) = lower(btrim(${options.tag}))
            )`
          : undefined
      )
    )
    .orderBy(desc(snapshots.publishedAt), desc(snapshots.snapshotId))
    .limit(options.limit + 1);
  return page(rows, options.limit);
}

export async function listManagedContentSnapshots(
  db: AnyDB,
  namespaceId: string,
  options: PageOptions
) {
  const rows = await db
    .select({ ...summary, withdrawnAt: snapshots.withdrawnAt })
    .from(snapshots)
    .innerJoin(namespaces, eq(namespaces.namespaceId, snapshots.namespaceId))
    .where(and(eq(snapshots.namespaceId, namespaceId), afterCursor(options.cursor)))
    .orderBy(desc(snapshots.publishedAt), desc(snapshots.snapshotId))
    .limit(options.limit + 1);
  return page(
    rows.map((row) => ({
      ...row,
      status: receipt(row).status,
      withdrawnAt: row.withdrawnAt?.toISOString() ?? null,
    })),
    options.limit
  );
}

export async function readPublicContentSnapshot(db: AnyDB, snapshotId: string) {
  const [row] = await db
    .select({
      ...summary,
      bodyFormat: snapshots.bodyFormat,
      bodyHash: snapshots.bodyHash,
      body: snapshots.body,
      schemaStatus: snapshots.schemaStatus,
      schemaRelease: snapshots.schemaRelease,
      sourceProject: { projectId: projects.projectId, name: projects.name },
    })
    .from(snapshots)
    .innerJoin(namespaces, eq(namespaces.namespaceId, snapshots.namespaceId))
    .leftJoin(projects, visibleSource)
    .where(and(eq(snapshots.snapshotId, snapshotId), published));
  return row
    ? { ...row, tags: normalizeCatalogTags(row.tags), publishedAt: row.publishedAt.toISOString() }
    : null;
}

/** Fixed, still-public examples of one exact published Schema release. */
export async function listPublicSchemaContentCases(
  db: AnyDB,
  release: { canonicalName: string; version: string; artifactHash: string }
) {
  const rows = await db
    .select({
      ...summary,
      sourceProject: { projectId: projects.projectId, name: projects.name },
    })
    .from(snapshots)
    .innerJoin(namespaces, eq(namespaces.namespaceId, snapshots.namespaceId))
    .leftJoin(projects, visibleSource)
    .where(
      and(
        published,
        eq(snapshots.schemaStatus, 'bound'),
        sql`${snapshots.schemaRelease}->>'canonicalName' = ${release.canonicalName}`,
        sql`${snapshots.schemaRelease}->>'version' = ${release.version}`,
        sql`${snapshots.schemaRelease}->>'artifactHash' = ${release.artifactHash}`
      )
    )
    .orderBy(desc(snapshots.publishedAt), desc(snapshots.snapshotId))
    .limit(6);
  return rows.map((row) => ({
    ...row,
    tags: normalizeCatalogTags(row.tags),
    publishedAt: row.publishedAt.toISOString(),
  }));
}
