import type { Material } from '@t3x-dev/core';
import { type AnyDB, findMaterialFile } from '@t3x-dev/storage';
import { parseDocument } from './import';

/**
 * Text of every page, read from the original each time. T3X does not store it: a long file
 * holds far more text than the few words that lead to a change. Empty for a file without pages.
 */
export async function readMaterialPages(db: AnyDB, material: Material): Promise<string[]> {
  // Only a PDF has pages, so any other file is not worth loading.
  if (typeof material.metadata.page_count !== 'number') return [];
  const file = await findMaterialFile(db, material.id);
  if (!file) return [];
  const { pages } = await parseDocument(
    file.bytes,
    material.filename ?? 'file.pdf',
    material.mime_type ?? undefined
  );
  return pages ?? [];
}
