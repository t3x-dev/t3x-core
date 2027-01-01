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

export interface MaterialPage {
  materialId: string;
  /** One-based, as a person counts the pages of the file. */
  page: number;
}

/** The permanent address of one page, which a change keeps when it names that page as its source. */
export const materialPageUri = (projectId: string, { materialId, page }: MaterialPage) =>
  `t3x://projects/${encodeURIComponent(projectId)}/materials/${encodeURIComponent(materialId)}/pages/${page}`;

export function readMaterialPageUri(projectId: string, uri: string): MaterialPage | null {
  const prefix = `t3x://projects/${encodeURIComponent(projectId)}/materials/`;
  if (!uri.startsWith(prefix)) return null;
  const [, id, page] = uri.slice(prefix.length).match(/^([^/]+)\/pages\/([1-9]\d*)$/) ?? [];
  return id ? { materialId: decodeURIComponent(id), page: Number(page) } : null;
}
