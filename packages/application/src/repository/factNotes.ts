import { escapeHtml } from './readableState';

/** What a reader may know about one value on a page: where it sits and who let it in. */
export interface FactNote {
  /** Shown one under the other. The first one names the field. */
  lines: string[];
  /** The exact words the value came from. */
  quote?: string;
  /** Addresses inside this T3X site. */
  links?: { href: string; text: string }[];
}

/** One value on the page, as the names and list numbers that lead to it. */
export type FactPlace = readonly string[];

export const factKey = (place: FactPlace) => JSON.stringify(place);

/** The three ids outrank any rule of the design, so it cannot hide, move or restyle a note. */
const STRONG = ':not(#t3x#t3x#t3x)';
const rules = (selector: string, css: string) =>
  `${selector}{${css
    .split(';')
    .map((rule) => `${rule.trim()}!important`)
    .join(';')}}`;

/** Hover, focus and tap work without a script, so the page can stay fully closed. */
export const FACT_STYLES = [
  rules(`.t3x-fact${STRONG}`, 'cursor:help'),
  rules(
    `.t3x-fact${STRONG}:is(:hover,:focus)`,
    'text-decoration:underline dotted 2px;text-underline-offset:.2em;outline:none'
  ),
  rules(`.t3x-note${STRONG}`, 'all:initial;display:none'),
  rules(
    `.t3x-fact:is(:hover,:focus-within)>.t3x-note${STRONG}`,
    `display:block;position:fixed;z-index:2147483647;box-sizing:border-box;width:max-content;max-width:min(320px,calc(100vw - 16px));padding:12px 14px;border:8px solid transparent;border-radius:18px;background:#18191c padding-box;color:#fff;font:14px/20px system-ui,sans-serif;text-align:left;overflow-wrap:anywhere;position-area:top;position-try-fallbacks:flip-block,top span-right,top span-left,bottom span-right,bottom span-left`
  ),
  rules(`.t3x-note${STRONG} *`, 'all:unset'),
  rules(`.t3x-note${STRONG}>span`, 'display:block;color:#c9cad0'),
  rules(`.t3x-note${STRONG}>span:first-child`, 'color:#fff;font-weight:600'),
  rules(`.t3x-note${STRONG}>.t3x-quote`, 'color:#fff;margin:8px 0 0'),
  rules(
    `.t3x-note${STRONG}>a`,
    'display:inline-block;margin:8px 16px 0 0;color:#fff;cursor:pointer;text-decoration:underline'
  ),
  rules(`.t3x-note${STRONG}>a:focus-visible`, 'outline:2px solid #fff;outline-offset:2px'),
  `@supports not (anchor-name:--t3x){${rules(
    `.t3x-fact:is(:hover,:focus-within)>.t3x-note${STRONG}`,
    'left:0;right:0;bottom:0;margin:0 auto'
  )}}`,
].join('\n');

export function writeFact(value: string, note: FactNote, number: number): string {
  const name = `--t3x-${number}`;
  const [field = '', ...lines] = note.lines;
  return `<span class="t3x-fact" tabindex="0" style="anchor-name:${name}!important">${value}<span class="t3x-note" role="note" style="position-anchor:${name}!important"><span>${escapeHtml(field)}</span>${lines
    .map((line) => `<span>${escapeHtml(line)}</span>`)
    .join('')}${note.quote ? `<span class="t3x-quote">“${escapeHtml(note.quote)}”</span>` : ''}${(
    note.links ?? []
  )
    .map(
      ({ href, text }) =>
        `<a href="${escapeHtml(href)}" target="_blank" rel="noopener">${escapeHtml(text)}</a>`
    )
    .join('')}</span></span>`;
}
