import type { State } from '@t3x-dev/transition';
import {
  type Arrange,
  escapeHtml,
  isRecord,
  placeholder,
  readState,
  type Section,
  type Value,
  versionLine,
} from './readableState';

/**
 * The page every project has before anyone designs one. A project can hold a novel, meeting notes or
 * a settings file, so the page never guesses a topic. It has one look: a title, headings, and names
 * with their values. Values are written exactly as they are.
 */
const TITLE = /^(title|name)$/i;

/** "open_questions" reads as "Open questions". Names that look like code stay as they are. */
function label(name: string) {
  if (!/^[\p{L}\p{N}_ ]+$/u.test(name) || /\p{Ll}\p{Lu}/u.test(name)) return name;
  const words = name.replace(/_+/g, ' ').trim() || name;
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Text that needs the whole width stands under its name instead of beside it. */
const isLong = (value: Value): boolean =>
  typeof value === 'string'
    ? value.length > 160 || value.includes('\n')
    : value !== null &&
      typeof value === 'object' &&
      Object.values(value).some(
        (item) => (item !== null && typeof item === 'object') || isLong(item)
      );

function write(value: Value): string {
  const empty = placeholder(value);
  if (empty) return `<span class="none">${empty}</span>`;
  if (Array.isArray(value)) {
    const plain = value.every((item) => item === null || typeof item !== 'object');
    return `<ul${plain ? '' : ' class="items"'}>${value.map((item) => `<li>${write(item)}</li>`).join('')}</ul>`;
  }
  if (isRecord(value)) return rows(Object.entries(value));
  return `<span class="v" dir="auto">${escapeHtml(String(value))}</span>`;
}

function rows(fields: [string, Value][]) {
  // What an entry is called reads better before the rest of it.
  const named = fields.filter(([name]) => TITLE.test(name));
  return `<dl>${[...named, ...fields.filter((field) => !named.includes(field))]
    .map(
      ([name, value]) =>
        `<div${isLong(value) ? ' class="long"' : ''}><dt dir="auto">${escapeHtml(label(name))}</dt><dd>${write(value)}</dd></div>`
    )
    .join('')}</dl>`;
}

/** The T3X logo, drawn in the file itself so that the page asks nothing of the network. */
const MARK =
  '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M0 3h6v5h5v6H0z"/><path class="block" d="M9 0h5v5H9z"/></svg>';

const STYLES = `
:root{color-scheme:light dark;--text:#1b1c1f;--quiet:#666a73;--line:#e8e9ec;--page:#fff}
@media(prefers-color-scheme:dark){:root{--text:#ededf0;--quiet:#a0a4ad;--line:#2c2f35;--page:#141517}}
*{box-sizing:border-box}
body{margin:0;background:var(--page);color:var(--text);font:17px/1.65 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;overflow-wrap:anywhere;-webkit-font-smoothing:antialiased}
main{max-width:46rem;margin:0 auto;padding:clamp(2.5rem,9vw,6rem) clamp(1.25rem,5vw,2rem)}
h1,h2,h3,h4,p,dl,dd,ul{margin:0;padding:0}
h1{font-size:clamp(2rem,6vw,2.75rem);font-weight:650;line-height:1.12;letter-spacing:-.028em;text-wrap:balance}
.stamp{display:flex;align-items:center;gap:.5rem;margin:1rem 0 clamp(2rem,6vw,3.25rem);color:var(--quiet);font-size:.875rem}
.stamp svg{width:1.0625rem;height:1.0625rem;fill:var(--text)}
.stamp .block{fill:#f59a0b}
h2,h3,h4{line-height:1.3;letter-spacing:-.012em}
h2{margin:3rem 0 .75rem;font-size:1.375rem;font-weight:640}
h3{margin:2rem 0 .5rem;font-size:1.0625rem;font-weight:620}
h4{margin:1.5rem 0 .375rem;font-size:1rem;font-weight:600;color:var(--quiet)}
h2+h3,h3+h4{margin-top:1rem}
dl>div{display:grid;grid-template-columns:minmax(0,11rem) minmax(0,1fr);gap:.125rem 1.5rem;padding:.625rem 0;border-top:1px solid var(--line)}
dl>.long{grid-template-columns:minmax(0,1fr)}
dt{color:var(--quiet)}
.v{white-space:pre-wrap}
ul{padding-left:1.125rem;list-style:disc}
li+li{margin-top:.25rem}
li::marker{color:var(--quiet)}
.items{padding:0;list-style:none}
.items>li+li{margin-top:1.25rem}
dd dl>div:first-child{border-top:0}
dd dl>div{padding:.25rem 0;border-top:0}
.items>li{padding-left:1rem;border-left:2px solid var(--line)}
.none{color:var(--quiet)}
@media(max-width:34rem){dl>div{grid-template-columns:minmax(0,1fr)}}
@media print{body{font-size:11pt}main{max-width:none;padding:0}dl>div{break-inside:avoid}}
`.trim();

/** One file with no script, no outside request and every value escaped. */
export function renderStatePage(
  state: State,
  title: string,
  commitDigest: string,
  arrange?: Arrange
) {
  const { root, relations } = readState(state, arrange);
  let main = root;
  // A level that holds only one group says nothing by itself, so the page starts inside it.
  while (!main.fields.length && main.sections.length === 1) main = main.sections[0]!;
  const own = main.fields.find(
    ([key, value]) => TITLE.test(key) && typeof value === 'string' && value && value.length <= 120
  );
  const parts: string[] = [];
  const section = (current: Section, depth: number) => {
    if (depth) {
      const level = Math.min(depth + 1, 4);
      parts.push(`<h${level} dir="auto">${escapeHtml(label(current.name))}</h${level}>`);
    }
    const fields = current.fields.filter((field) => field !== own);
    if (fields.length === 1 && fields[0]![0] === '') parts.push(write(fields[0]![1]));
    else if (fields.length) parts.push(rows(fields));
    else if (depth && !current.sections.length) parts.push('<p class="none">empty</p>');
    for (const child of current.sections) section(child, depth + 1);
  };
  section(main, 0);
  if (relations.length) {
    parts.push(
      '<h2>Relations</h2>',
      `<ul>${relations
        .map(({ from, type, to }) => `<li>${[from, type, to].map(escapeHtml).join(' → ')}</li>`)
        .join('')}</ul>`
    );
  }
  if (!parts.length && !own) parts.push('<p class="none">No fields in this version.</p>');
  return `<!doctype html>
<html lang="und">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${STYLES}</style>
</head>
<body>
<main>
<h1 dir="auto">${escapeHtml(own ? String(own[1]) : title)}</h1>
<p class="stamp">${MARK}${versionLine(commitDigest)}</p>
${parts.join('\n')}
</main>
</body>
</html>
`;
}
