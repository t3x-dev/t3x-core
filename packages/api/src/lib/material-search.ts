import type { Material } from '@t3x-dev/core';
import { hasParts } from './material-pages';
import { hasReadableText } from './source-quote';

const MAX_MATCHES = 8;
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

/** Text from a PDF breaks lines anywhere, so the spaces between words never decide a match. */
function phrase(query: string): RegExp {
  const chars = [...query.trim()];
  const pattern = chars.map((char, index) => {
    if (/\s/u.test(char)) return /\s/u.test(chars[index - 1] ?? '') ? '' : '\\s+';
    const literal = char.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');
    return CJK.test(char) && CJK.test(chars[index + 1] ?? '') ? `${literal}\\s*` : literal;
  });
  return new RegExp(pattern.join(''), 'iu');
}

/** Where the whole phrase starts, or the first of its words when the text holds all of them. */
export function findWords(text: string, query: string): { at: number; exact: boolean } | undefined {
  const whole = phrase(query).exec(text);
  if (whole) return { at: whole.index, exact: true };
  const words = query.trim().split(/\s+/u);
  if (words.length < 2) return;
  const found = words.map((word) => phrase(word).exec(text)?.index ?? -1);
  return found.includes(-1) ? undefined : { at: Math.min(...found), exact: false };
}

export const materialName = (material: Material) => ({
  materialId: material.id,
  name: material.filename ?? material.title ?? material.id,
  ...(hasParts(material) ? { pagesAre: 'parts of a file that has no page numbers' } : {}),
});

/** Find words on every page of these files, with the original text around each match. */
export async function searchMaterials(
  materials: Material[],
  query: string,
  pagesOf: (material: Material) => Promise<string[]>
) {
  const matches: Array<Record<string, unknown> & { exact: boolean }> = [];
  const unreadable: Array<Record<string, unknown>> = [];
  for (const material of materials) {
    const pages = await pagesOf(material);
    const texts = pages.length ? pages : [material.content_text];
    for (const [index, text] of texts.entries()) {
      const found = findWords(text, query);
      if (!found) continue;
      const start = Math.max(0, found.at - 200);
      matches.push({
        ...materialName(material),
        ...(pages.length ? { page: index + 1 } : { start }),
        exact: found.exact,
        quote: text.slice(start, found.at + 600),
      });
    }
    const scans = pages.filter((page) => !hasReadableText(page)).length;
    if (scans) unreadable.push({ ...materialName(material), pagesWithoutText: scans });
  }
  matches.sort((a, b) => Number(b.exact) - Number(a.exact));
  return {
    matches: matches.slice(0, MAX_MATCHES),
    total: matches.length,
    ...(matches.length > MAX_MATCHES
      ? { morePages: matches.slice(MAX_MATCHES, 60).flatMap(({ page }) => page ?? []) }
      : {}),
    ...(unreadable.length ? { unreadable } : {}),
  };
}
