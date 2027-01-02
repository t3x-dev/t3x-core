import { createHash } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import { materialFiles } from '../schema-trees';

export interface MaterialFile {
  bytes: Buffer;
  sha256: string;
}

export class MaterialFileConflictError extends Error {}

/** Keep the file a material was read from. A saved file never changes. */
export async function saveMaterialFile(
  tx: AnyDB,
  materialId: string,
  file: { bytes: Buffer }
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
  }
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

/** The digests of saved files by material, without reading the files. */
export async function findMaterialFileDigests(
  db: AnyDB,
  materialIds: readonly string[]
): Promise<Map<string, string>> {
  if (!materialIds.length) return new Map();
  const rows = await db
    .select({ materialId: materialFiles.materialId, sha256: materialFiles.sha256 })
    .from(materialFiles)
    .where(inArray(materialFiles.materialId, [...materialIds]));
  return new Map(rows.map(({ materialId, sha256 }) => [materialId, sha256]));
}
