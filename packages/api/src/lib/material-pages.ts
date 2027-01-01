import type { Material } from '@t3x-dev/core';
import { type AnyDB, findMaterialFile } from '@t3x-dev/storage';
import { parseDocument } from './import';

const PART_CHARS = 6_000;

/**
 * A long file without pages, such as a Word document, is read in parts. Joined, they are exactly
 * the text again. A part number means nothing to a person, so only the assistant sees it.
 */
export function splitIntoParts(text: string): string[] {
  const parts: string[] = [];
  for (let start = 0; start < text.length; ) {
    let end = Math.min(text.length, start + PART_CHARS);
    if (end < text.length) {
      const stretch = text.slice(start, end);
      const cut = Math.max(stretch.lastIndexOf('\n\n') + 2, stretch.lastIndexOf('\n## ') + 1);
      const line = stretch.lastIndexOf('\n') + 1;
      if (cut > PART_CHARS / 2) end = start + cut;
      else if (line > PART_CHARS / 2) end = start + line;
      // Never cut a character in two.
      else if (/[\uD800-\uDBFF]$/.test(stretch)) end -= 1;
    }
    parts.push(text.slice(start, end));
    start = end;
  }
  return parts;
}

export const hasParts = (material: Pick<Material, 'metadata'>) =>
  typeof material.metadata.part_count === 'number';

/**
 * Text of every page or part, read from the original each time. T3X does not store it: a long file
 * holds far more text than the few words that lead to a change. Empty for a file with neither.
 */
export async function readMaterialPages(db: AnyDB, material: Material): Promise<string[]> {
  // Any other file is stored in full, so its original is not worth loading.
  if (typeof material.metadata.page_count !== 'number' && !hasParts(material)) return [];
  const file = await findMaterialFile(db, material.id);
  if (!file) return [];
  const { pages, raw_text } = await parseDocument(
    file.bytes,
    material.filename ?? 'file.pdf',
    material.mime_type ?? undefined
  );
  return pages ?? splitIntoParts(raw_text);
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
