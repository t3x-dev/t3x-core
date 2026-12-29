import { decodeRepositorySemanticState, REPOSITORY_SEMANTIC_CONTENT_DOMAIN } from '@t3x-dev/core';
import { canonicalizeProtocolValue, type State } from '@t3x-dev/transition';
import { type DefaultTreeAdapterMap, parse } from 'parse5';
import { documentFields, verifyCommittedStateIdentity } from './exportState';
import { escapeHtml, isRecord, placeholder, type Value, versionLine } from './readableState';

/**
 * A page drawn by someone else, often an AI, with empty places that T3X fills from a committed
 * version. The source is read into a tree and written out again from a list of allowed parts, so
 * nothing reaches the reader as the author typed it.
 *
 * - `{{trip/people}}` is one value. `~1` stands for `/` and `~0` for `~` inside a name.
 * - `data-each="trip/stays"` repeats its element for each item. Inside, `{{.}}` is the item,
 *   `{{./name}}` one of its fields and `{{#}}` its number.
 * - `data-if="trip/notes"` keeps its element only while that field has a value.
 * - `{{@project}}` is the name of the project.
 */

const MAX_SOURCE_BYTES = 200_000;
const MAX_NODES = 5_000;
const MAX_DEPTH = 60;
const MAX_WRITTEN = 2_000_000;
const MAX_PROBLEMS = 20;
/** Shorter values also turn up as ordinary words in a heading. */
const COPIED_VALUE_LENGTH = 12;

const HTML_TAGS = new Set(
  `a abbr address article aside b blockquote br caption cite code col colgroup dd del details div dl dt
  em figcaption figure footer h1 h2 h3 h4 h5 h6 header hr i ins li main mark nav ol p pre q s section
  small span strong sub summary sup table tbody td tfoot th thead time tr u ul wbr`.split(/\s+/)
);
const SVG_TAGS = new Set(
  'svg g path circle ellipse rect line polyline polygon defs linearGradient radialGradient stop clipPath'.split(
    ' '
  )
);
const VOID_TAGS = new Set(['br', 'col', 'hr', 'wbr']);
const HTML_ATTRIBUTES = new Set([
  'class',
  'id',
  'style',
  'role',
  'lang',
  'dir',
  'colspan',
  'rowspan',
  'scope',
  'open',
  'span',
]);
const SVG_ATTRIBUTES = new Set(
  `class id style role viewBox width height d x y x1 y1 x2 y2 cx cy r rx ry fx fy points fill
  fill-rule fill-opacity stroke stroke-width stroke-linecap stroke-linejoin stroke-dasharray
  stroke-dashoffset stroke-opacity opacity transform offset stop-color stop-opacity gradientUnits
  gradientTransform spreadMethod preserveAspectRatio clip-path clip-rule vector-effect`.split(/\s+/)
);
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const PLACE = /\{\{([^{}]*)\}\}/g;

type Path = { from: 'document' | 'item'; keys: string[] };
type Place = Path | { from: 'number' } | { from: 'project' };
type DesignNode =
  | { text: (string | Place)[] }
  | {
      tag: string;
      attributes: [string, string][];
      each?: Path;
      when?: Path;
      children: DesignNode[];
    };

export interface PageDesign {
  styles: string;
  body: DesignNode[];
}

export class PageDesignError extends Error {
  constructor(readonly problems: string[]) {
    super(problems.join('\n'));
  }
}

function readPath(source: string): Path | null {
  const item = source === '.' || source.startsWith('./');
  const rest = item ? source.slice(2) : source;
  if (!rest) return item ? { from: 'item', keys: [] } : null;
  const keys = rest.split('/');
  if (keys.some((key) => !key || /~(?![01])/.test(key))) return null;
  return {
    from: item ? 'item' : 'document',
    keys: keys.map((key) => key.replace(/~1/g, '/').replace(/~0/g, '~')),
  };
}

function writePath(keys: readonly string[]) {
  return keys.map((key) => key.replace(/~/g, '~0').replace(/\//g, '~1')).join('/');
}

/** The page cannot load anything, but a design that tries to is refused instead of half drawn. */
function cssProblem(source: string): string | null {
  const css = source.replace(/\/\*[\s\S]*?\*\//g, ' ');
  if (/[\\<]/.test(css) || css.includes('/*'))
    return 'Styles cannot hold "\\", "<" or an open comment.';
  if (/@(import|font-face|namespace|charset|counter-style)/i.test(css))
    return 'Styles cannot load other files or fonts.';
  if (
    /(url|src|image|image-set|cross-fade|element)\s*\(/i.test(
      css.replace(/url\(\s*#[\w-]+\s*\)/gi, '')
    )
  )
    return 'Styles cannot use url() or images. Draw with CSS or inline SVG.';
  if (/\b(counter|counters|attr|expression)\s*\(|behavior\s*:|-moz-binding/i.test(css))
    return 'Styles cannot use counter(), attr() or script.';
  // Font names, grid areas and selectors need words. Anything else in quotes could be printed.
  const quoted = css
    .replace(/\[[^\]{}]*\]/g, ' ')
    .replace(
      /(^|[;{\s])(font|font-family|grid|grid-template|grid-template-areas)\s*:[^;}]*/gi,
      ' '
    );
  if (/"[^"]*[\p{L}\p{N}][^"]*"|'[^']*[\p{L}\p{N}][^']*'/u.test(quoted))
    return 'Styles cannot write words or numbers. Put words in the page and values in fields.';
  return null;
}

type HtmlNode = DefaultTreeAdapterMap['childNode'];
type HtmlElement = DefaultTreeAdapterMap['element'];
const isElement = (node: HtmlNode): node is HtmlElement => 'tagName' in node;

/** Reads a design, or throws every problem found so that its author can mend them in one go. */
export function readPageDesign(source: string): PageDesign {
  if (Buffer.byteLength(source, 'utf8') > MAX_SOURCE_BYTES)
    throw new PageDesignError([`The design is larger than ${MAX_SOURCE_BYTES / 1000} KB.`]);
  const problems = new Set<string>();
  const styles: string[] = [];
  let nodes = 0;
  let places = 0;

  const checkWords = (words: string) => {
    const number = /\S*\p{N}\S*/u.exec(words)?.[0];
    if (number)
      problems.add(
        `"${number.slice(0, 40)}" is typed into the design. Every number comes from a field, such as {{trip/people}}, or {{#}} for the number of a list item.`
      );
  };
  const readText = (value: string, inList: boolean): DesignNode => {
    const text: (string | Place)[] = [];
    let end = 0;
    const words = (part: string) => {
      if (!part) return;
      if (/\{\{|\}\}/.test(part)) problems.add('A place is not closed. Write {{field}}.');
      checkWords(part);
      text.push(part);
    };
    for (const match of value.matchAll(PLACE)) {
      words(value.slice(end, match.index));
      end = match.index + match[0].length;
      const name = match[1]!.trim();
      const place: Place | null =
        name === '#'
          ? { from: 'number' }
          : name === '@project'
            ? { from: 'project' }
            : readPath(name);
      if (!place) problems.add(`"${match[0].slice(0, 60)}" does not name a field.`);
      else if (!inList && (place.from === 'item' || place.from === 'number'))
        problems.add(`"${match[0]}" only works inside an element with data-each.`);
      else {
        text.push(place);
        if (place.from !== 'number' && place.from !== 'project') places += 1;
      }
    }
    words(value.slice(end));
    return { text };
  };

  const read = (list: HtmlNode[], inList: boolean, depth: number): DesignNode[] => {
    const result: DesignNode[] = [];
    if (depth > MAX_DEPTH) {
      problems.add(`Elements are nested more than ${MAX_DEPTH} deep.`);
      return result;
    }
    for (const node of list) {
      nodes += 1;
      if (nodes > MAX_NODES) {
        problems.add(`The design has more than ${MAX_NODES} parts.`);
        return result;
      }
      if (node.nodeName === '#text') {
        const { value } = node as DefaultTreeAdapterMap['textNode'];
        result.push(readText(value, inList));
        continue;
      }
      if (!isElement(node)) continue;
      const svg = node.namespaceURI === SVG_NAMESPACE;
      if (node.tagName === 'style' && !svg) {
        const css = node.childNodes.map((child) => ('value' in child ? child.value : '')).join('');
        const problem = cssProblem(css);
        if (problem) problems.add(problem);
        styles.push(css);
        continue;
      }
      if (!(svg ? SVG_TAGS : HTML_TAGS).has(node.tagName)) {
        problems.add(`<${node.tagName}> is not allowed in a page.`);
        continue;
      }
      const attributes: [string, string][] = [];
      const loop: { each?: Path; when?: Path } = {};
      for (const { name, value } of node.attrs) {
        if (name === 'data-each' || name === 'data-if') {
          const path = readPath(value.trim());
          if (!path || (path.from === 'item' && !inList && name === 'data-each'))
            problems.add(`${name}="${value.slice(0, 60)}" does not name a field.`);
          else loop[name === 'data-each' ? 'each' : 'when'] = path;
        } else if (name === 'xmlns' || name.startsWith('xmlns:')) {
        } else if (value.includes('{{')) {
          problems.add(`A field cannot fill the "${name}" attribute, only text.`);
        } else if (/^aria-[a-z]+$/.test(name)) {
          checkWords(value);
          attributes.push([name, value]);
        } else if (!(svg ? SVG_ATTRIBUTES : HTML_ATTRIBUTES).has(name)) {
          problems.add(`The "${name}" attribute is not allowed on <${node.tagName}>.`);
        } else {
          const problem = name === 'style' || svg ? cssProblem(value) : null;
          if (problem) problems.add(problem);
          attributes.push([name, value]);
        }
      }
      if (loop.when?.from === 'item' && !inList && !loop.each)
        problems.add('data-if can only look at an item inside data-each.');
      result.push({
        tag: node.tagName,
        attributes,
        ...loop,
        children: read(node.childNodes, inList || !!loop.each, depth + 1),
      });
    }
    return result;
  };

  const page = parse(source).childNodes.find(
    (node): node is HtmlElement => isElement(node) && node.tagName === 'html'
  );
  const part = (name: string) =>
    page?.childNodes.find((node): node is HtmlElement => isElement(node) && node.tagName === name);
  // T3X writes its own title and page settings, so those of the author are left out.
  const head = (part('head')?.childNodes ?? []).filter(
    (node) => isElement(node) && !['title', 'meta'].includes(node.tagName)
  );
  const outside = part('frameset');
  if (outside) problems.add('<frameset> is not allowed in a page.');
  read(head, false, 0);
  const body = read(part('body')?.childNodes ?? [], false, 0);
  if (!places && !problems.size)
    problems.add('The design has no places for values, such as {{trip/people}}.');
  if (problems.size) throw new PageDesignError([...problems].slice(0, MAX_PROBLEMS));
  return { styles: styles.join('\n'), body };
}

/** Fields under their full path, as a change names them, so a new group never moves the others. */
function documentValue(state: State): Value {
  const canonical = (value: unknown) =>
    JSON.parse(canonicalizeProtocolValue(value as State['value'])) as Value;
  const value = canonical(state.value);
  if (!isRecord(value) || value.domain !== REPOSITORY_SEMANTIC_CONTENT_DOMAIN) return value;
  const { trees } = decodeRepositorySemanticState(state);
  return canonical(documentFields({ key: '', slots: {}, children: trees }));
}

/** Every value in the document with its place. The items of one list share theirs. */
function valuePlaces(value: Value, keys: string[] = []): { keys: string[]; value: Value }[] {
  if (Array.isArray(value) && value.length)
    return value.flatMap((item) => valuePlaces(item, [...keys, '*']));
  if (isRecord(value) && Object.keys(value).length)
    return Object.entries(value).flatMap(([key, item]) => valuePlaces(item, [...keys, key]));
  return [{ keys, value }];
}

function designWords(nodes: DesignNode[]): string[] {
  return nodes.flatMap((node) =>
    'text' in node
      ? node.text.filter((part): part is string => typeof part === 'string')
      : designWords(node.children)
  );
}

export interface FilledPage {
  html: string;
  /** Places in the design that this version has no value for. They read "not set". */
  missing: string[];
  /** Fields of this version that the design does not show. */
  notShown: string[];
  /** Values the author typed as words. They would stay behind when the field changes. */
  copied: string[];
}

/** Fills a design from one committed version. The same design and version give the same bytes. */
export function fillPageDesign(
  input: Parameters<typeof verifyCommittedStateIdentity>[0] & { design: PageDesign; title: string }
): FilledPage {
  verifyCommittedStateIdentity(input);
  const document = documentValue(input.state);
  const title = input.title.trim() || 'Document';
  const missing = new Set<string>();
  const shown = new Set<string>();
  let written = 0;

  type Scope = { value: Value; keys: string[]; number: number } | null;
  const find = (path: Path, scope: Scope) => {
    let value: Value | undefined = path.from === 'item' ? scope!.value : document;
    for (const key of path.keys)
      value =
        value !== undefined && isRecord(value) && Object.hasOwn(value, key)
          ? value[key]
          : undefined;
    return { value, keys: path.from === 'item' ? [...scope!.keys, ...path.keys] : path.keys };
  };
  const emit = (text: string) => {
    written += text.length;
    if (written > MAX_WRITTEN)
      throw new PageDesignError(['The filled page is too large. Repeat fewer parts.']);
    return text;
  };
  const none = (words: string) => `<span>${words}</span>`;
  const writeValue = (path: Path, scope: Scope): string => {
    const { value, keys } = find(path, scope);
    if (value === undefined) {
      missing.add(writePath(keys));
      return none('not set');
    }
    shown.add(writePath(keys));
    const empty = placeholder(value);
    if (empty) return none(empty);
    const line = (item: Value): string =>
      Array.isArray(item)
        ? item.map(line).join(', ')
        : isRecord(item)
          ? Object.entries(item)
              .map(([key, field]) => `${key}: ${line(field)}`)
              .join(', ')
          : (placeholder(item) ?? String(item));
    return escapeHtml(line(value)).replace(/\r\n?|\n/g, '<br>');
  };
  const write = (node: DesignNode, scope: Scope): string => {
    if ('text' in node)
      return emit(
        node.text
          .map((part) =>
            typeof part === 'string'
              ? escapeHtml(part)
              : part.from === 'number'
                ? String(scope!.number)
                : part.from === 'project'
                  ? escapeHtml(title)
                  : writeValue(part, scope)
          )
          .join('')
      );
    const element = (inner: Scope) => {
      if (node.when) {
        const { value } = find(node.when, inner);
        if (value === undefined || value === false || placeholder(value)) return '';
      }
      const open = `<${node.tag}${node.attributes
        .map(([name, value]) => ` ${name}="${escapeHtml(value)}"`)
        .join('')}>`;
      if (VOID_TAGS.has(node.tag)) return emit(open);
      return `${emit(open)}${node.children.map((child) => write(child, inner)).join('')}${emit(`</${node.tag}>`)}`;
    };
    if (!node.each) return element(scope);
    const { value, keys } = find(node.each, scope);
    if (value === undefined || value === null) {
      missing.add(writePath(keys));
      return '';
    }
    if (!Array.isArray(value)) return element({ value, keys, number: 1 });
    if (!value.length) shown.add(writePath(keys));
    return value
      .map((item, index) => element({ value: item, keys: [...keys, '*'], number: index + 1 }))
      .join('');
  };

  const body = input.design.body.map((node) => write(node, null)).join('');
  const places = valuePlaces(document);
  const covered = (keys: string[]) =>
    keys.some((_, index) => shown.has(writePath(keys.slice(0, index + 1))));
  const words = designWords(input.design.body).map((text) => text.replace(/\s+/g, ' '));
  const copied = places.flatMap(({ value }) =>
    typeof value === 'string' &&
    value.trim().length >= COPIED_VALUE_LENGTH &&
    words.some((text) => text.includes(value.trim().replace(/\s+/g, ' ')))
      ? [value]
      : []
  );

  const mark = [
    'all:initial',
    'display:block',
    'padding:16px',
    'text-align:center',
    'font:13px/20px system-ui,sans-serif',
    'color:#5b5b64',
    'background:#fff',
  ]
    .map((rule) => `${rule}!important`)
    .join(';');
  return {
    html: `<!doctype html>
<html lang="und">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${input.design.styles}</style>
</head>
<body>
${body}
<footer style="${mark}">${versionLine(input.commitDigest)}</footer>
</body>
</html>
`,
    missing: [...missing],
    notShown: [
      ...new Set(places.filter(({ keys }) => !covered(keys)).map(({ keys }) => writePath(keys))),
    ],
    copied: [...new Set(copied)],
  };
}
