import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import { changeSources } from '../schema';
import { materials } from '../schema-trees';

/** What an author sends with an edit. T3X has already checked `file` when it is present. */
export interface ReportedSourceInput {
  quote: string;
  url?: string;
  file?: { materialId: string; page?: number; check: QuoteCheck } & QuoteContext;
}

/** The original text just before and after the words. Only present when T3X found them. */
export interface QuoteContext {
  before?: string;
  after?: string;
}

/** 'found': the words are in the file. 'unreadable': that page has no text to compare. */
export type QuoteCheck = 'found' | 'unreadable';

export interface ChangeSource {
  quote: string;
  url?: string;
  file?: {
    materialId: string;
    name: string;
    page?: number;
    check: QuoteCheck;
    /** The file itself came from an AI tool, not from a person. */
    addedByAgent: boolean;
  } & QuoteContext;
  createdAt: string;
  confirmation?: { actorId: string; confirmedAt: string };
}

interface WorkspaceKey {
  projectId: string;
  workspaceId: string;
}

export class ChangeSourceConflictError extends Error {}

function toChangeSource(
  row: typeof changeSources.$inferSelect,
  material: { title: string | null; filename: string | null; createdBy: string | null } | null
): ChangeSource {
  return {
    quote: row.quote,
    ...(row.url ? { url: row.url } : {}),
    ...(row.materialId && row.quoteCheck
      ? {
          file: {
            materialId: row.materialId,
            name: material?.filename ?? material?.title ?? row.materialId,
            ...(row.page ? { page: row.page } : {}),
            check: row.quoteCheck as QuoteCheck,
            ...(row.textBefore ? { before: row.textBefore } : {}),
            ...(row.textAfter ? { after: row.textAfter } : {}),
            addedByAgent: material?.createdBy?.startsWith('agent:') ?? false,
          },
        }
      : {}),
    createdAt: row.createdAt.toISOString(),
    ...(row.confirmedBy && row.confirmedAt
      ? { confirmation: { actorId: row.confirmedBy, confirmedAt: row.confirmedAt.toISOString() } }
      : {}),
  };
}

export async function listChangeSources(
  db: AnyDB,
  key: WorkspaceKey,
  actionIds: string[]
): Promise<Map<string, ChangeSource>> {
  if (!actionIds.length) return new Map();
  const rows = await db
    .select({
      row: changeSources,
      material: {
        title: materials.title,
        filename: materials.filename,
        createdBy: materials.createdBy,
      },
    })
    .from(changeSources)
    .leftJoin(materials, eq(materials.id, changeSources.materialId))
    .where(
      and(
        eq(changeSources.projectId, key.projectId),
        eq(changeSources.workspaceId, key.workspaceId),
        inArray(changeSources.actionId, actionIds)
      )
    );
  return new Map(rows.map(({ row, material }) => [row.actionId, toChangeSource(row, material)]));
}

/** Save the source with its edit, in the same transaction. A saved source never changes. */
export async function insertChangeSource(
  tx: AnyDB,
  key: WorkspaceKey & { actionId: string },
  source: ReportedSourceInput
): Promise<void> {
  await tx.insert(changeSources).values({
    ...key,
    quote: source.quote,
    url: source.url ?? null,
    materialId: source.file?.materialId ?? null,
    page: source.file?.page ?? null,
    quoteCheck: source.file?.check ?? null,
    textBefore: source.file?.before || null,
    textAfter: source.file?.after || null,
  });
}

/** A retry must repeat the source it was first sent with. */
export async function assertSameChangeSource(
  tx: AnyDB,
  key: WorkspaceKey & { actionId: string },
  source: ReportedSourceInput | undefined
): Promise<void> {
  const saved = (await listChangeSources(tx, key, [key.actionId])).get(key.actionId);
  if (
    saved?.quote !== source?.quote ||
    saved?.url !== source?.url ||
    saved?.file?.materialId !== source?.file?.materialId ||
    saved?.file?.page !== source?.file?.page
  )
    throw new ChangeSourceConflictError(`Edit ${key.actionId} was saved with a different source`);
}

/** The first confirmation stays: confirming again returns it unchanged. */
export async function confirmChangeSource(
  db: AnyDB,
  key: WorkspaceKey & { actionId: string },
  actorId: string
): Promise<ChangeSource | null> {
  await db
    .update(changeSources)
    .set({ confirmedBy: actorId, confirmedAt: new Date() })
    .where(
      and(
        eq(changeSources.projectId, key.projectId),
        eq(changeSources.workspaceId, key.workspaceId),
        eq(changeSources.actionId, key.actionId),
        isNull(changeSources.confirmedAt)
      )
    );
  return (await listChangeSources(db, key, [key.actionId])).get(key.actionId) ?? null;
}
