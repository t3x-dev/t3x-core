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
    const compared = table(value.map((item) => (isRecord(item) ? Object.entries(item) : [])));
    if (compared) return compared;
    const plain = value.every((item) => item === null || typeof item !== 'object');
    return `<ul${plain ? '' : ' class="items"'}>${value.map((item) => `<li>${write(item)}</li>`).join('')}</ul>`;
  }
  if (isRecord(value)) return rows(Object.entries(value));
  return `<span class="v" dir="auto">${text(String(value))}</span>`;
}

/** Text as it is, where a web address can be opened. */
function text(value: string) {
  return value
    .split(/(https?:\/\/[^\s<>"'`]*[^\s<>"'`.,;:!?)\]}])/)
    .map((part, index) =>
      index % 2
        ? `<a href="${escapeHtml(part)}" target="_blank" rel="noopener noreferrer">${escapeHtml(part)}</a>`
        : escapeHtml(part)
    )
    .join('');
}

type Fields = [string, Value][];
const COLUMNS = 5;
const isShort = (value: Value) =>
  value === null || typeof value !== 'object' ? String(value).length <= 60 : false;
const inCell = (value: Value) =>
  isShort(value) || (Array.isArray(value) && value.length <= 4 && value.every(isShort));

/** A word stays whole in a narrow column, unless it is too long for one. */
const LONG_WORD = /\S{15}/;
const cell = (value: Value) =>
  LONG_WORD.test([value].flat().join(' ')) ? '<td class="long-word">' : '<td>';

/** Entries with the same few short fields are easier to compare in a table. Null when they differ. */
function table(entries: Fields[], names?: string[]): string | null {
  const columns = entries[0]?.map(([name]) => name) ?? [];
  const width = columns.length + (names ? 1 : 0);
  if (entries.length < 2 || columns.length < 2 || width > COLUMNS) return null;
  const same = entries.every(
    (fields) =>
      fields.length === columns.length &&
      fields.every(([name, value]) => columns.includes(name) && inCell(value))
  );
  if (!same) return null;
  const ordered = [
    ...columns.filter((name) => TITLE.test(name)),
    ...columns.filter((name) => !TITLE.test(name)),
  ];
  const head = ordered.map((name) => `<th scope="col" dir="auto">${escapeHtml(label(name))}</th>`);
  if (names) head.unshift('<td></td>');
  const body = entries.map((fields, index) => {
    const values = new Map(fields);
    const cells = ordered.map(
      (name) =>
        `${cell(values.get(name)!)}<span class="name" dir="auto">${escapeHtml(label(name))}</span>${write(values.get(name)!)}</td>`
    );
    if (names) cells.unshift(`<th scope="row" dir="auto">${escapeHtml(label(names[index]!))}</th>`);
    return `<tr>${cells.join('')}</tr>`;
  });
  return `<table><thead><tr>${head.join('')}</tr></thead><tbody>${body.join('')}</tbody></table>`;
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
.v{text-wrap:pretty}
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
a{color:inherit;text-decoration:underline;text-decoration-color:var(--quiet);text-decoration-thickness:1px;text-underline-offset:.2em}
a:hover{text-decoration-color:currentColor}
nav{display:flex;flex-wrap:wrap;gap:.375rem 1.25rem;margin:-1rem 0 2.25rem;color:var(--quiet);font-size:.9375rem}
nav a{text-decoration:none}
nav a:hover{color:var(--text);text-decoration:underline}
h2{scroll-margin-top:1.5rem}
table{width:100%;border-collapse:collapse;text-align:start;font-variant-numeric:tabular-nums}
td,th{padding:.625rem 1.25rem .625rem 0;border-top:1px solid var(--line);text-align:start;vertical-align:top;font-weight:400}
td:last-child,th:last-child{padding-inline-end:0}
thead th{color:var(--quiet);font-size:.9375rem}
td,th{overflow-wrap:break-word}
.long-word{overflow-wrap:anywhere}
tbody th{font-weight:500}
.long table{margin-top:.25rem}
.items>li>dl>div{grid-template-columns:minmax(0,calc(10rem - 2px)) minmax(0,1fr)}
.items>li>dl>.long{grid-template-columns:minmax(0,1fr)}
.name{display:none}
@media(max-width:34rem){
dl>div,.items>li>dl>div{grid-template-columns:minmax(0,1fr)}
table,tbody,tr,td,tbody th{display:block}
thead{display:none}
tr{padding:.625rem 0;border-top:1px solid var(--line)}
td,tbody th{padding:.125rem 0;border:0}
td{display:grid;grid-template-columns:minmax(0,6.5rem) minmax(0,1fr);gap:1rem}
.name{display:block;color:var(--quiet)}
}
@media print{thead{display:table-header-group}tr{break-inside:avoid}h2,h3,h4{break-after:avoid}nav{display:none}body{font-size:11pt}main{max-width:none;padding:0}dl>div{break-inside:avoid}}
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
  const contents: string[] = [];
  const section = (current: Section, depth: number) => {
    if (depth) {
      const level = Math.min(depth + 1, 4);
      const id = depth === 1 ? ` id="s${contents.length + 1}"` : '';
      if (id) contents.push(current.name);
      parts.push(`<h${level}${id} dir="auto">${escapeHtml(label(current.name))}</h${level}>`);
    }
    const fields = current.fields.filter((field) => field !== own);
    if (fields.length === 1 && fields[0]![0] === '') parts.push(write(fields[0]![1]));
    else if (fields.length) parts.push(rows(fields));
    else if (depth && !current.sections.length) parts.push('<p class="none">empty</p>');
    const { sections } = current;
    const compared = sections.every((child) => !child.sections.length)
      ? table(
          sections.map((child) => child.fields),
          sections.map((child) => child.name)
        )
      : null;
    if (compared) parts.push(compared);
    else for (const child of sections) section(child, depth + 1);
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
  // A short page is seen at once. A longer one says first what is in it.
  const nav =
    contents.length < 4
      ? ''
      : `<nav>${contents.map((name, index) => `<a href="#s${index + 1}" dir="auto">${escapeHtml(label(name))}</a>`).join('')}</nav>\n`;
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
${nav}${parts.join('\n')}
</main>
</body>
</html>
`;
}
