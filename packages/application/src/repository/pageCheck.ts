import { type DefaultTreeAdapterMap, parse } from 'parse5';
import type { FactPlace } from './factNotes';
import { isRecord, placeholder, type Value } from './readableState';

/** A value of a version, as plain data. */
export type PageValue = Value;

/** One value on a page that does not say what the version says. */
export interface PageDifference {
  place: string[];
  /** Null when the page has no value where one should be. */
  shown: string | null;
  approved: string | null;
}

export interface PageCheck {
  total: number;
  matched: number;
  different: PageDifference[];
}

/** Whether the links in the notes lead to the value they stand behind. */
export interface LinkCheck {
  total: number;
  matched: number;
  different: { place: string[]; href: string }[];
}

type HtmlNode = DefaultTreeAdapterMap['childNode'];

const classOf = (node: HtmlNode) =>
  'attrs' in node ? node.attrs.find(({ name }) => name === 'class')?.value : undefined;

/** The words a reader sees, without the note that opens when they point at them. */
function visibleText(node: HtmlNode): string {
  if ('value' in node) return node.value;
  if (!('childNodes' in node) || classOf(node) === 't3x-note') return '';
  return node.nodeName === 'br' ? '\n' : node.childNodes.map(visibleText).join('');
}

function shownFacts(nodes: readonly HtmlNode[]): HtmlNode[] {
  return nodes.flatMap((node) => {
    if (classOf(node) === 't3x-fact') return [node];
    return 'childNodes' in node ? shownFacts(node.childNodes) : [];
  });
}

/** The addresses behind a value, as a reader's browser gets them. */
function linksIn(node: HtmlNode): string[] {
  const own =
    node.nodeName === 'a' && 'attrs' in node
      ? node.attrs.filter(({ name }) => name === 'href').map(({ value }) => value)
      : [];
  return 'childNodes' in node ? [...own, ...node.childNodes.flatMap(linksIn)] : own;
}

export function valueAt(document: Value, place: FactPlace): Value | undefined {
  let current: Value | undefined = document;
  for (const key of place) {
    if (current === null || typeof current !== 'object' || !Object.hasOwn(current, key))
      return undefined;
    current = (current as Record<string, Value>)[key];
  }
  return current;
}

const spaces = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Groups and lists read as one line, with their numbers plain or in thousands. */
function asText(value: Value, thousands: boolean): string {
  if (Array.isArray(value) && value.length)
    return value.map((item) => asText(item, thousands)).join(', ');
  if (isRecord(value) && Object.keys(value).length)
    return Object.entries(value)
      .map(([key, item]) => `${key}: ${asText(item, thousands)}`)
      .join(', ');
  if (typeof value === 'number' && thousands) {
    const [whole = '', rest] = String(value).split('.');
    return whole.replace(/\B(?=(\d{3})+$)/g, ',') + (rest ? `.${rest}` : '');
  }
  return placeholder(value) ?? String(value);
}

const saysSame = (text: string, value: Value) =>
  [false, true].some((thousands) => spaces(text) === spaces(asText(value, thousands)));

/**
 * Reads a finished page back and compares every value on it with the version. The page is parsed
 * again, so this sees what a reader's browser gets and not what the writer meant to put there.
 * `places` names the values in the order they were written.
 */
export function checkPage(html: string, document: Value, places: readonly FactPlace[]): PageCheck {
  const shown = shownFacts(parse(html).childNodes).map(visibleText);
  const different: PageDifference[] = [];
  const total = Math.max(shown.length, places.length);
  for (let index = 0; index < total; index++) {
    const place = places[index];
    const value = place && valueAt(document, place);
    const text = shown[index];
    const same = value !== undefined && text !== undefined && saysSame(text, value);
    if (!same)
      different.push({
        place: [...(place ?? [])],
        shown: text ?? null,
        approved: value === undefined ? null : asText(value, false),
      });
  }
  return { total, matched: total - different.length, different };
}

/**
 * Follows every link behind every value of a finished page. `valueBehind` says what stands at an
 * address, and that must be the value the reader pointed at.
 */
export function checkLinks(
  html: string,
  places: readonly FactPlace[],
  valueBehind: (href: string, place: FactPlace) => Value | undefined
): LinkCheck {
  const links = shownFacts(parse(html).childNodes).flatMap((fact, index) =>
    linksIn(fact).map((href) => ({ href, text: visibleText(fact), place: places[index] ?? [] }))
  );
  const different = links.flatMap(({ href, text, place }) => {
    const value = valueBehind(href, place);
    return value !== undefined && saysSame(text, value) ? [] : [{ place: [...place], href }];
  });
  return { total: links.length, matched: links.length - different.length, different };
}
