/** Find the exact words an author quoted in the text T3X read from a file. */

const LETTER = /\p{L}/u;
const DIGIT = /\p{Nd}/u;
/** Scripts that put spaces between words, so a match must not start or end inside one. */
const SPACED_LETTER = /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]/u;

interface ComparedText {
  chars: string[];
  /** Whether white space was dropped before this character. */
  spaced: boolean[];
}

/**
 * Text read from a PDF breaks lines and spaces words by position, so white space, a hyphen
 * between letters and the style of a quotation mark never decide a match. Every other
 * character does. A space between two digits stays, because "10 20" is not "1020".
 */
function comparable(text: string): ComparedText {
  const source = [
    ...text
      .normalize('NFKC')
      .replace(/\u00ad/g, '')
      .replace(/[\u2018\u2019\u201a\u2032]/g, "'")
      .replace(/[\u201c\u201d\u201e\u2033]/g, '"')
      .replace(/[\u2010-\u2015\u2212]/g, '-'),
  ];
  const compared: ComparedText = { chars: [], spaced: [] };
  let gap = false;
  for (const [index, char] of source.entries()) {
    if (/\s/u.test(char)) {
      gap = true;
      continue;
    }
    const previous = compared.chars.at(-1) ?? '';
    if (char === '-' && LETTER.test(previous)) {
      const next = source.slice(index + 1).find((later) => !/\s/u.test(later)) ?? '';
      if (LETTER.test(next)) continue;
    }
    if (gap && DIGIT.test(char) && DIGIT.test(previous)) {
      compared.chars.push(' ');
      compared.spaced.push(false);
    }
    compared.chars.push(char);
    compared.spaced.push(gap);
    gap = false;
  }
  return compared;
}

/** "5 days" is not in "15 days", "1.5 days" or "3-5 days", and "art" is not in "part". */
function cutsWordOrNumber(text: ComparedText, start: number, end: number): boolean {
  const { chars, spaced } = text;
  const first = chars[start] ?? '';
  const last = chars[end - 1] ?? '';
  const before = chars[start - 1] ?? '';
  const after = chars[end] ?? '';
  if (start > 0 && !spaced[start]) {
    if (SPACED_LETTER.test(first) && SPACED_LETTER.test(before)) return true;
    if (DIGIT.test(first)) {
      if (DIGIT.test(before)) return true;
      if (/[.,-]/.test(before) && DIGIT.test(chars[start - 2] ?? '')) return true;
      if (before === '-') return true;
    }
  }
  if (end < chars.length && !spaced[end]) {
    if (SPACED_LETTER.test(last) && SPACED_LETTER.test(after)) return true;
    if (DIGIT.test(last)) {
      if (DIGIT.test(after)) return true;
      if (/[.,]/.test(after) && DIGIT.test(chars[end + 1] ?? '') && !spaced[end + 1]) return true;
    }
  }
  return false;
}

function findIn(text: ComparedText, quote: ComparedText, startBefore: number): boolean {
  const wanted = quote.chars;
  if (!wanted.length) return false;
  for (let start = 0; start < startBefore; start++) {
    if (start + wanted.length > text.chars.length) return false;
    if (
      text.chars[start] === wanted[0] &&
      wanted.every((char, offset) => text.chars[start + offset] === char) &&
      !cutsWordOrNumber(text, start, start + wanted.length)
    )
      return true;
  }
  return false;
}

export function containsQuote(text: string, quote: string): boolean {
  const compared = comparable(text);
  return findIn(compared, comparable(quote), compared.chars.length);
}

/** One-based pages on which the quote starts. It may run on to the next page. */
export function pagesWithQuote(pages: readonly string[], quote: string): number[] {
  const wanted = comparable(quote);
  return pages.flatMap((page, index) => {
    const alone = comparable(page);
    if (findIn(alone, wanted, alone.chars.length)) return [index + 1];
    const next = pages[index + 1];
    if (next === undefined) return [];
    return findIn(comparable(`${page}\n${next}`), wanted, alone.chars.length) &&
      !containsQuote(next, quote)
      ? [index + 1]
      : [];
  });
}

/** A page with almost no text is a scan or a picture, so its words cannot be checked. */
export function hasReadableText(page: string): boolean {
  return page.replace(/\s/gu, '').length >= 50;
}
