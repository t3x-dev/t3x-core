import { decodeRepositorySemanticState, REPOSITORY_SEMANTIC_CONTENT_DOMAIN } from '@t3x-dev/core';
import { canonicalizeProtocolValue, type State } from '@t3x-dev/transition';

export type Value = string | number | boolean | null | Value[] | { [key: string]: Value };
export interface Section {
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

/** "open_questions" reads as "Open questions". Names that look like code stay as they are. */
export function label(name: string) {
  if (!/^[\p{L}\p{N}_ ]+$/u.test(name) || /\p{Ll}\p{Lu}/u.test(name)) return name;
  const words = name.replace(/_+/g, ' ').trim() || name;
  return words.charAt(0).toUpperCase() + words.slice(1);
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

/** Receives a whole stored document and returns it with its names in another order. */
export type Arrange = (document: unknown) => unknown;

export function readState(state: State, arrange: Arrange = (document) => document): ReadableState {
  // Canonical key order makes the same committed value produce the same bytes.
  const canonical = (value: unknown) =>
    JSON.parse(canonicalizeProtocolValue(value as State['value'])) as Value;
  const value = canonical(state.value);
  if (!isRecord(value)) {
    return { root: { name: '', fields: [['', value]], sections: [] }, relations: [] };
  }
  if (value.domain !== REPOSITORY_SEMANTIC_CONTENT_DOMAIN) {
    return { root: section('', arrange(value) as typeof value), relations: [] };
  }
  // Decoding sorts the names again, so the order comes after it.
  const { content } = arrange({
    domain: value.domain,
    content: decodeRepositorySemanticState(state),
  }) as { content: ReturnType<typeof decodeRepositorySemanticState> };
  const { trees, relations } = content;
  type Tree = (typeof trees)[number];
  const read = (tree: Tree): Section => {
    const own = section(tree.key, tree.slots as { [key: string]: Value });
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

export function renderStateMarkdown(
  state: State,
  title: string,
  commitDigest: string,
  arrange?: Arrange
) {
  const { root, relations } = readState(state, arrange);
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

export function escapeHtml(text: string) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
