import { decodeRepositorySemanticState, REPOSITORY_SEMANTIC_CONTENT_DOMAIN } from '@t3x-dev/core';
import { canonicalizeProtocolValue, type State } from '@t3x-dev/transition';

export type Value = string | number | boolean | null | Value[] | { [key: string]: Value };
interface Section {
  name: string;
  fields: [string, Exclude<Value, Record<string, Value>>][];
  sections: Section[];
}
interface Relation {
  from: string;
  type: string;
  to: string;
}
interface ReadableState {
  root: Section;
  relations: Relation[];
}

export function isRecord(value: Value): value is { [key: string]: Value } {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Values keep their nesting: a group of fields becomes a section, everything else a field. */
function section(name: string, value: { [key: string]: Value }): Section {
  const result: Section = { name, fields: [], sections: [] };
  for (const [key, item] of Object.entries(value)) {
    if (isRecord(item)) result.sections.push(section(key, item));
    else result.fields.push([key, item]);
  }
  return result;
}

function readState(state: State): ReadableState {
  // Canonical key order makes the same committed value produce the same bytes.
  const canonical = (value: unknown) =>
    JSON.parse(canonicalizeProtocolValue(value as State['value'])) as Value;
  const value = canonical(state.value);
  if (!isRecord(value)) {
    return { root: { name: '', fields: [['', value]], sections: [] }, relations: [] };
  }
  if (value.domain !== REPOSITORY_SEMANTIC_CONTENT_DOMAIN) {
    return { root: section('', value), relations: [] };
  }
  const { trees, relations } = decodeRepositorySemanticState(state);
  type Tree = (typeof trees)[number];
  const read = (tree: Tree): Section => {
    const own = section(tree.key, canonical(tree.slots) as { [key: string]: Value });
    own.sections.push(...tree.children.map(read));
    return own;
  };
  return {
    root:
      trees.length === 1
        ? { ...read(trees[0]!), name: '' }
        : { name: '', fields: [], sections: trees.map(read) },
    relations: relations.map(({ from, type, to }) => ({ from, type, to })),
  };
}

/** Marks a value that has no text of its own, so it cannot be read as the text itself. */
export function placeholder(value: Value): string | null {
  if (value === null) return 'not set';
  if (value === '') return 'empty';
  if (Array.isArray(value) && value.length === 0) return 'empty list';
  if (isRecord(value) && Object.keys(value).length === 0) return 'empty';
  return null;
}

/** A list item made only of short values reads as one line. */
function isFlat(value: { [key: string]: Value }) {
  return Object.values(value).every(
    (item) =>
      item === null ||
      (typeof item !== 'object' && !(typeof item === 'string' && item.includes('\n')))
  );
}

export function versionLine(digest: string) {
  return `Approved version ${digest.slice(7, 14)}`;
}

// ---- Markdown ----

function escapeMarkdown(text: string) {
  return text
    .replace(/[\\`*[\]<]/g, '\\$&')
    .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '\\_')
    .replace(/~~/g, '\\~\\~')
    .replace(/&(?=#?\w+;)/g, '\\&')
    .replace(/^(\s*)([-+=>#|~])/gm, '$1\\$2')
    .replace(/^(\s*\d+)([.)])(?=\s|$)/gm, '$1\\$2');
}

function markdownText(value: Exclude<Value, object>, indent: string) {
  const empty = placeholder(value);
  if (empty) return `_${empty}_`;
  return String(value)
    .replace(/\r\n?/g, '\n')
    .replace(/^\n+|\s+$/g, '')
    .split(/\n\s*\n/)
    .map((paragraph) =>
      paragraph
        .split('\n')
        .map((line) => escapeMarkdown(line.trim()))
        .join(`\\\n${indent}`)
    )
    .join(`\n\n${indent}`);
}

function markdownName(name: string) {
  return escapeMarkdown(name.replace(/\s+/g, ' ').trim()) || '_no name_';
}

function markdownField(name: string, value: Value, indent: string): string {
  const label = `${indent}- **${markdownName(name)}:**`;
  if (value === null || typeof value !== 'object') {
    return `${label} ${markdownText(value, `${indent}  `)}`;
  }
  const empty = placeholder(value);
  if (empty) return `${label} _${empty}_`;
  return `${label}\n${markdownItems(value, `${indent}  `)}`;
}

function markdownItems(value: Value[] | { [key: string]: Value }, indent: string): string {
  if (!Array.isArray(value)) {
    return Object.entries(value)
      .map(([key, item]) => markdownField(key, item, indent))
      .join('\n');
  }
  return value
    .map((item, index) => {
      if (item === null || typeof item !== 'object') {
        return `${indent}- ${markdownText(item, `${indent}  `)}`;
      }
      const empty = placeholder(item);
      if (empty) return `${indent}- _${empty}_`;
      if (isRecord(item) && isFlat(item)) {
        const line = Object.entries(item).map(
          ([key, field]) => `**${markdownName(key)}:** ${markdownText(field as string, indent)}`
        );
        return `${indent}- ${line.join(', ')}`;
      }
      return `${indent}- Item ${index + 1}\n${markdownItems(item, `${indent}  `)}`;
    })
    .join('\n');
}

export function renderStateMarkdown(state: State, title: string, commitDigest: string) {
  const { root, relations } = readState(state);
  const blocks = [`# ${markdownName(title)}`];
  const write = (current: Section, depth: number) => {
    if (current.name)
      blocks.push(`${'#'.repeat(Math.min(depth, 6))} ${markdownName(current.name)}`);
    const fields = current.fields.map(([name, value]) =>
      name === '' && current === root
        ? Array.isArray(value) && value.length
          ? markdownItems(value, '')
          : `- ${placeholder(value) ? `_${placeholder(value)}_` : markdownText(value as string, '  ')}`
        : markdownField(name, value, '')
    );
    if (fields.length) blocks.push(fields.join('\n'));
    else if (current.name && !current.sections.length) blocks.push('_empty_');
    for (const child of current.sections) write(child, depth + 1);
  };
  write(root, 1);
  if (relations.length) {
    blocks.push(
      '## Relations',
      relations
        .map(({ from, type, to }) => `- ${[from, type, to].map(markdownName).join(' → ')}`)
        .join('\n')
    );
  }
  if (blocks.length === 1) blocks.push('_No fields in this version._');
  blocks.push('---', versionLine(commitDigest));
  return `${blocks.join('\n\n')}\n`;
}

// ---- Page ----

const PAGE_STYLES = `
:root{color-scheme:light dark;--text:#18181b;--quiet:#5b5b64;--line:#e4e4e7;--page:#fff}
@media(prefers-color-scheme:dark){:root{--text:#f4f4f5;--quiet:#a8a8b3;--line:#33333a;--page:#141416}}
*{box-sizing:border-box}
body{margin:0;background:var(--page);color:var(--text);font:16px/1.6 system-ui,sans-serif;overflow-wrap:anywhere}
main{max-width:44rem;margin:0 auto;padding:clamp(1.5rem,6vw,4rem) 1.25rem}
h1{margin:0 0 1.5rem;font-size:clamp(1.75rem,6vw,2.5rem);line-height:1.15;letter-spacing:-.02em}
h2,h3{margin:2.25rem 0 .5rem;line-height:1.3}
h2{font-size:1.25rem}
h3{font-size:1rem}
dl{margin:0}
dl>div{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,2.2fr);gap:.25rem 1.25rem;padding:.6rem 0;border-top:1px solid var(--line)}
dt{color:var(--quiet)}
dd{margin:0}
.v{white-space:pre-wrap}
ul{margin:0;padding-left:1.2rem}
.none,footer{color:var(--quiet)}
footer{margin-top:3rem;font-size:.875rem}
@media(max-width:30rem){dl>div{grid-template-columns:minmax(0,1fr)}}
`.trim();

export function escapeHtml(text: string) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function htmlValue(value: Value): string {
  const empty = placeholder(value);
  if (empty) return `<span class="none">${empty}</span>`;
  if (Array.isArray(value)) {
    return `<ul>${value.map((item) => `<li>${htmlValue(item)}</li>`).join('')}</ul>`;
  }
  if (isRecord(value)) return htmlFields(Object.entries(value));
  return `<span class="v">${escapeHtml(String(value))}</span>`;
}

function htmlFields(fields: [string, Value][]) {
  return `<dl>${fields
    .map(([name, value]) => `<div><dt>${escapeHtml(name)}</dt><dd>${htmlValue(value)}</dd></div>`)
    .join('')}</dl>`;
}

/** One file with no script, no outside request and every value escaped. */
export function renderStatePage(state: State, title: string, commitDigest: string) {
  const { root, relations } = readState(state);
  const parts = [`<h1>${escapeHtml(title)}</h1>`];
  const write = (current: Section, depth: number) => {
    if (current.name) {
      const level = Math.min(depth, 3);
      parts.push(`<h${level}>${escapeHtml(current.name)}</h${level}>`);
    }
    const bare = current === root && current.fields.length === 1 && current.fields[0]![0] === '';
    if (bare) parts.push(`<div>${htmlValue(current.fields[0]![1])}</div>`);
    else if (current.fields.length) parts.push(htmlFields(current.fields));
    else if (current.name && !current.sections.length) parts.push('<p class="none">empty</p>');
    for (const child of current.sections) write(child, depth + 1);
  };
  write(root, 1);
  if (relations.length) {
    parts.push(
      '<h2>Relations</h2>',
      `<ul>${relations
        .map(({ from, type, to }) => `<li>${[from, type, to].map(escapeHtml).join(' → ')}</li>`)
        .join('')}</ul>`
    );
  }
  if (parts.length === 1) parts.push('<p class="none">No fields in this version.</p>');
  parts.push(`<footer>${versionLine(commitDigest)}</footer>`);
  return `<!doctype html>
<html lang="und">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${PAGE_STYLES}</style>
</head>
<body>
<main>
${parts.join('\n')}
</main>
</body>
</html>
`;
}
