import { createHash } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import { materialFiles, materialPages } from '../schema-trees';

export interface MaterialFile {
  bytes: Buffer;
  sha256: string;
}

export class MaterialFileConflictError extends Error {}

const PAGES_PER_INSERT = 200;

/** Keep the file a material was read from, and the text of each page. A saved file never changes. */
export async function saveMaterialFile(
  tx: AnyDB,
  materialId: string,
  file: { bytes: Buffer; pages?: string[] }
): Promise<void> {
  const sha256 = createHash('sha256').update(file.bytes).digest('hex');
  const [saved] = await tx
    .insert(materialFiles)
    .values({ materialId, sha256, byteLength: file.bytes.length, bytes: file.bytes })
    .onConflictDoNothing()
    .returning({ materialId: materialFiles.materialId });
  if (!saved) {
    const [existing] = await tx
      .select({ sha256: materialFiles.sha256 })
      .from(materialFiles)
      .where(eq(materialFiles.materialId, materialId));
    if (existing?.sha256 !== sha256)
      throw new MaterialFileConflictError('This material was saved from a different file.');
    return;
  }
  const rows = (file.pages ?? []).map((content, index) => ({
    materialId,
    page: index + 1,
    // Postgres text cannot hold a null character.
    content: content.replaceAll('\u0000', ''),
  }));
  for (let start = 0; start < rows.length; start += PAGES_PER_INSERT)
    await tx.insert(materialPages).values(rows.slice(start, start + PAGES_PER_INSERT));
}

export async function findMaterialFile(
  db: AnyDB,
  materialId: string
): Promise<MaterialFile | null> {
  const [file] = await db
    .select({ bytes: materialFiles.bytes, sha256: materialFiles.sha256 })
    .from(materialFiles)
    .where(eq(materialFiles.materialId, materialId));
  return file ? { ...file, bytes: Buffer.from(file.bytes) } : null;
}

export async function hasMaterialFile(db: AnyDB, materialId: string): Promise<boolean> {
  const [file] = await db
    .select({ materialId: materialFiles.materialId })
    .from(materialFiles)
    .where(eq(materialFiles.materialId, materialId));
  return !!file;
}

/** Text of every page in order. Empty for a file without pages. */
export async function listMaterialPages(db: AnyDB, materialId: string): Promise<string[]> {
  const rows = await db
    .select({ content: materialPages.content })
    .from(materialPages)
    .where(eq(materialPages.materialId, materialId))
    .orderBy(asc(materialPages.page));
  return rows.map((row) => row.content);
}

export async function findMaterialPage(
  db: AnyDB,
  materialId: string,
  page: number
): Promise<string | null> {
  const [row] = await db
    .select({ content: materialPages.content })
    .from(materialPages)
    .where(and(eq(materialPages.materialId, materialId), eq(materialPages.page, page)));
  return row?.content ?? null;
}
