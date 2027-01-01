import { type CreateMaterialInput, estimateTokens, sha256 } from '@t3x-dev/core';
import { type AnyDB, createMaterial, restoreArchivedMaterial } from '@t3x-dev/storage';
import { z } from 'zod';
import { parseUrl } from '../import';
import { findWords } from '../material-search';
import type { AssistantCapabilities, AssistantTurn } from './contracts';
import { AssistantInputError } from './mistakes';
import type { ToolContext } from './tool-context';

const STRETCH = 12_000;
const MAX_HEADINGS = 60;

const withoutScheme = (url: string) => url.replace(/^https?:\/\//i, '').replace(/\/$/, '');

/**
 * Only a link that the person wrote may be opened. A page or a file could otherwise make the
 * assistant send what it has read to an address of its own choice.
 */
export function isLinkOfUser(turns: readonly AssistantTurn[], url: string): boolean {
  const spellings = [withoutScheme(url)];
  try {
    spellings.push(decodeURI(spellings[0]!));
  } catch {
    // Not every address is valid percent encoding.
  }
  return spellings.some((spelling) => {
    if (!spelling) return false;
    const whole = new RegExp(
      `(?<![\\w.-])${spelling.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&')}(?!\\.?[\\w-])`,
      'i'
    );
    return turns.some(({ role, content }) => role === 'user' && whole.test(content));
  });
}

/** One stretch of a web page, exactly as the model read it. */
export interface LinkReading {
  url: string;
  start: number;
  title: string;
  text: string;
}

export const readingKey = (url: string, start: number) => JSON.stringify([url, start]);

/** The headings with their place, so that a long page can be opened where it matters. */
function headings(text: string) {
  return [...text.matchAll(/^#{1,4} +(.+)$/gmu)]
    .slice(0, MAX_HEADINGS)
    .map((match) => ({ heading: match[1]!.slice(0, 120), from: match.index }));
}

export function createLinkTools({
  capability,
  prepared,
  readings,
  version,
}: ToolContext): AssistantCapabilities {
  if (!prepared.input.richMessages) return {};
  return {
    readLink: capability(
      'readLink',
      'Open a web page that the user linked in this chat. Returns its text in stretches. For one fact in a long page, send a few words of it as query to open the page there. Copy words exactly when you quote them, and link the page. To base an edit on it, name the url and start of the stretch in sourceLinks.',
      z
        .object({
          url: z.string().trim().min(1).max(2_000).describe('Exactly as the user wrote it.'),
          query: z.string().trim().min(1).max(200).optional(),
          from: z.number().int().min(0).default(0).describe('The nextFrom or from of a result.'),
        })
        .strict(),
      async ({ url: written, query, from }) => {
        const url = /^https?:\/\//i.test(written) ? written : `https://${written}`;
        if (!URL.canParse(url)) throw new AssistantInputError('This is not a web address.');
        if (!isLinkOfUser(prepared.turns, url))
          return {
            ...version,
            url,
            error:
              'You can only open links that the user wrote in this chat. Ask the user for the link.',
          };
        let page: Awaited<ReturnType<typeof parseUrl>>;
        try {
          page = await parseUrl(url);
        } catch (error) {
          return {
            ...version,
            url,
            error: error instanceof Error ? error.message : 'The page could not be opened.',
            guidance: 'Say that you could not open it. Never guess what it says.',
          };
        }
        const text = page.raw_text;
        const title = page.metadata.title?.trim() || new URL(url).host;
        const about = { ...version, url, title, characters: text.length };
        if (!text.trim())
          return { ...about, error: 'No readable text. The page may need a sign-in or a browser.' };
        const found = query ? findWords(text, query) : undefined;
        if (query && !found)
          return {
            ...about,
            found: false,
            headings: headings(text),
            guidance: 'These words are not on the page. Try other words, or read on by heading.',
          };
        const start = found ? Math.max(0, found.at - 1_000) : from;
        const stretch = text.slice(start, start + STRETCH);
        if (!stretch.trim()) throw new AssistantInputError('The page ends before this place.');
        const end = start + stretch.length;
        readings.set(readingKey(url, start), { url, start, title, text: stretch });
        return {
          ...about,
          ...(found ? { found: true, exact: found.exact } : {}),
          start,
          text: stretch,
          ...(end < text.length ? { nextFrom: end } : {}),
          ...(text.length > STRETCH ? { headings: headings(text) } : {}),
          ...(page.metadata.content_truncated ? { note: 'The end of this page was cut off.' } : {}),
        };
      }
    ),
  };
}

/**
 * A page can change or disappear, so T3X keeps the stretch that an edit is based on. It never keeps
 * the rest of the page, or a page that was only read.
 */
export async function keepReading(
  db: AnyDB,
  projectId: string,
  { url, start, title, text }: LinkReading,
  createdBy?: string
): Promise<string> {
  const input: CreateMaterialInput = {
    project_id: projectId,
    source_type: 'url',
    title,
    mime_type: 'text/markdown',
    content_text: text,
    // The same words on two pages are two sources.
    content_hash: sha256(JSON.stringify([url, text])),
    metadata: { source_url: url, start, imported_at: new Date().toISOString() },
    token_estimate: estimateTokens(text),
    created_by: createdBy,
  };
  const material = await createMaterial(db, input, true);
  if (material.archived_at) await restoreArchivedMaterial(db, material.id);
  return material.id;
}
