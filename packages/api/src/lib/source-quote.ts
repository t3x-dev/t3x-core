/** Find the exact words an author quoted in the text T3X read from a file. */

const LETTER = /\p{L}/u;
const DIGIT = /\p{Nd}/u;
/** Scripts that put spaces between words, so a match must not start or end inside one. */
const SPACED_LETTER = /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]/u;

interface ComparedText {
  chars: string[];
  /** Whether white space was dropped before this character. */
  spaced: boolean[];
  /** Where this character starts in `text`. */
  at: number[];
  text: string;
}

/**
 * Text read from a PDF breaks lines and spaces words by position, so white space, a hyphen
 * between letters and the style of a quotation mark never decide a match. Every other
 * character does. A space between two digits stays, because "10 20" is not "1020".
 */
function comparable(original: string): ComparedText {
  const text = original.normalize('NFC');
  const source: { char: string; at: number }[] = [];
  let offset = 0;
  for (const point of text) {
    for (const char of sameStyle(point)) source.push({ char, at: offset });
    offset += point.length;
  }
  const compared: ComparedText = { chars: [], spaced: [], at: [], text };
  let gap = false;
  for (const [index, { char, at }] of source.entries()) {
    if (/\s/u.test(char)) {
      gap = true;
      continue;
    }
    const previous = compared.chars.at(-1) ?? '';
    if (char === '-' && LETTER.test(previous)) {
      let later = index + 1;
      while (/\s/u.test(source[later]?.char ?? '')) later++;
      if (LETTER.test(source[later]?.char ?? '')) continue;
    }
    if (gap && DIGIT.test(char) && DIGIT.test(previous)) {
      compared.chars.push(' ');
      compared.spaced.push(false);
      compared.at.push(at);
    }
    compared.chars.push(char);
    compared.spaced.push(gap);
    compared.at.push(at);
    gap = false;
  }
  return compared;
}

function sameStyle(char: string): string {
  if (char === '\u00ad') return '';
  if (/[\u2018\u2019\u201a\u2032]/.test(char)) return "'";
  if (/[\u201c\u201d\u201e\u2033]/.test(char)) return '"';
  if (/[\u2010-\u2015\u2212]/.test(char)) return '-';
  return char.normalize('NFKC');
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

/** Index of the first match that starts before `startBefore`, or -1. */
function findIn(text: ComparedText, quote: ComparedText, startBefore: number): number {
  const wanted = quote.chars;
  if (!wanted.length) return -1;
  for (let start = 0; start < startBefore; start++) {
    if (start + wanted.length > text.chars.length) return -1;
    if (
      text.chars[start] === wanted[0] &&
      wanted.every((char, offset) => text.chars[start + offset] === char) &&
      !cutsWordOrNumber(text, start, start + wanted.length)
    )
      return start;
  }
  return -1;
}

export function containsQuote(text: string, quote: string): boolean {
  const compared = comparable(text);
  return findIn(compared, comparable(quote), compared.chars.length) >= 0;
}

const CONTEXT_CHARS = 160;

/** The original text on each side of the words, cut between words, or null when they are not there. */
export function quoteContext(
  text: string,
  quote: string
): { before?: string; after?: string } | null {
  const compared = comparable(text);
  const wanted = comparable(quote);
  const start = findIn(compared, wanted, compared.chars.length);
  if (start < 0) return null;
  const end = start + wanted.chars.length;
  const last = compared.at[end - 1]!;
  const lastLength = String.fromCodePoint(compared.text.codePointAt(last)!).length;
  const tidy = (part: string) => part.replaceAll('\u0000', '').replace(/\s+/gu, ' ').trim();
  const before = tidy(compared.text.slice(0, compared.at[start]));
  const after = tidy(compared.text.slice(last + lastLength));
  const shortBefore =
    before.length > CONTEXT_CHARS
      ? `…${before.slice(-CONTEXT_CHARS).replace(/^\S{0,30}\s/u, '')}`
      : before;
  const shortAfter =
    after.length > CONTEXT_CHARS
      ? `${after.slice(0, CONTEXT_CHARS).replace(/\s\S{0,30}$/u, '')}…`
      : after;
  return {
    ...(shortBefore ? { before: shortBefore } : {}),
    ...(shortAfter ? { after: shortAfter } : {}),
  };
}

/** One-based pages on which the quote starts. It may run on to the next page. */
export function pagesWithQuote(pages: readonly string[], quote: string): number[] {
  const wanted = comparable(quote);
  return pages.flatMap((page, index) => {
    const alone = comparable(page);
    if (findIn(alone, wanted, alone.chars.length) >= 0) return [index + 1];
    const next = pages[index + 1];
    if (next === undefined) return [];
    return findIn(comparable(`${page}\n${next}`), wanted, alone.chars.length) >= 0 &&
      !containsQuote(next, quote)
      ? [index + 1]
      : [];
  });
}

/** A page with almost no text is a scan or a picture, so its words cannot be checked. */
export function hasReadableText(page: string): boolean {
  return page.replace(/\s/gu, '').length >= 50;
}
