import type { Material } from '@t3x-dev/core';
import { type AnyDB, findMaterialsByIds } from '@t3x-dev/storage';
import { z } from 'zod';
import { readMaterialPages } from '../material-pages';
import { materialName, searchMaterials } from '../material-search';
import { hasReadableText } from '../source-quote';
import type { AssistantCapabilities } from './contracts';
import { RESULT_CHARS, readPart } from './document-parts';
import { bounded } from './read-tools';
import type { ToolContext } from './tool-context';

export function createSourceTools(
  db: AnyDB,
  { capability, prepared, version }: ToolContext
): AssistantCapabilities {
  // One reply often searches a file and then opens a page of it. Parse the original only once.
  const opened = new Map<string, Promise<string[]>>();
  const pagesOf = (material: Material) => {
    const pages = opened.get(material.id) ?? readMaterialPages(db, material);
    opened.set(material.id, pages);
    return pages;
  };
  /** The guard has already checked that these files are still available to this person. */
  const selected = async (materialId?: string) => {
    const ids = prepared.sources.flatMap((source) => source.materialId ?? []);
    const wanted = materialId ? ids.filter((id) => id === materialId) : ids;
    return wanted.length ? findMaterialsByIds(db, [...new Set(wanted)]) : [];
  };
  return {
    searchSources: capability(
      'searchSources',
      'Find words in the files attached to this chat, on every page of a long file, not only the part shown in sources. Use a few words as the file would write them, in its language. Returns the original text around each match with its page. A long file without pages is numbered in parts instead: use that number as the page in tools, but never mention it to the user. Matches with exact false hold all the words, but not as one phrase.',
      z
        .object({
          query: z.string().trim().min(1).max(200),
          materialId: z.string().max(200).optional().describe('Search only this file.'),
        })
        .strict(),
      async ({ query, materialId }) => {
        const found = await searchMaterials(await selected(materialId), query, pagesOf);
        return bounded({ ...version, scope: 'attached_files', ...found });
      }
    ),
    readSource: capability(
      'readSource',
      'Read one page of an attached file, or a stretch of a file without pages. Without a page, a file with pages returns a list of its pages with their first words. Copy words from the result exactly when you quote them.',
      z
        .object({
          materialId: z.string().min(1).max(200),
          page: z.number().int().positive().optional(),
          from: z
            .number()
            .int()
            .min(0)
            .default(0)
            .describe('Leave at 0. Only send the nextFrom of an earlier result to read on.'),
        })
        .strict(),
      async ({ materialId, page, from }) => {
        const [material] = await selected(materialId);
        if (!material)
          return { ...version, error: 'This file is not attached to the chat. Use a listed one.' };
        const about = { ...version, ...materialName(material) };
        const pages = await pagesOf(material);
        const room = RESULT_CHARS - 2_000;
        if (!pages.length) return { ...about, ...readPart(material.content_text, '', from, room) };
        if (!page) {
          const list = pages.map((text, index) => ({
            page: index + 1,
            characters: text.length,
            begins: text.trim().replace(/\s+/gu, ' ').slice(0, 80),
          }));
          const part = list.slice(from, from + 80);
          return {
            ...about,
            pageCount: pages.length,
            pages: part,
            ...(from + part.length < pages.length ? { nextFrom: from + part.length } : {}),
          };
        }
        const text = pages[page - 1];
        if (text === undefined)
          return {
            ...about,
            error: `This file has ${pages.length} pages. Page ${page} is not one.`,
          };
        return {
          ...about,
          page,
          pageCount: pages.length,
          ...(hasReadableText(text)
            ? {}
            : { note: 'Almost no text. This page is probably a scan or a picture.' }),
          ...readPart(text, '', from, room),
        };
      }
    ),
  };
}
