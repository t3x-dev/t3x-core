import { type DefaultTreeAdapterMap, parse } from 'parse5';
import type { FactPlace } from './factNotes';
import { isRecord, placeholder, type Value } from './readableState';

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

type HtmlNode = DefaultTreeAdapterMap['childNode'];

const classOf = (node: HtmlNode) =>
  'attrs' in node ? node.attrs.find(({ name }) => name === 'class')?.value : undefined;

/** The words a reader sees, without the note that opens when they point at them. */
function visibleText(node: HtmlNode): string {
  if ('value' in node) return node.value;
  if (!('childNodes' in node) || classOf(node) === 't3x-note') return '';
  return node.nodeName === 'br' ? '\n' : node.childNodes.map(visibleText).join('');
}

function shownValues(nodes: readonly HtmlNode[]): string[] {
  return nodes.flatMap((node) => {
    if (classOf(node) === 't3x-fact') return [visibleText(node)];
    return 'childNodes' in node ? shownValues(node.childNodes) : [];
  });
}

function valueAt(document: Value, place: FactPlace): Value | undefined {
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

/**
 * Reads a finished page back and compares every value on it with the version. The page is parsed
 * again, so this sees what a reader's browser gets and not what the writer meant to put there.
 * `places` names the values in the order they were written.
 */
export function checkPage(html: string, document: Value, places: readonly FactPlace[]): PageCheck {
  const shown = shownValues(parse(html).childNodes);
  const different: PageDifference[] = [];
  const total = Math.max(shown.length, places.length);
  for (let index = 0; index < total; index++) {
    const place = places[index];
    const value = place && valueAt(document, place);
    const text = shown[index];
    const same =
      value !== undefined &&
      text !== undefined &&
      [false, true].some((thousands) => spaces(text) === spaces(asText(value, thousands)));
    if (!same)
      different.push({
        place: [...(place ?? [])],
        shown: text ?? null,
        approved: value === undefined ? null : asText(value, false),
      });
  }
  return { total, matched: total - different.length, different };
}
