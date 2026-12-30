import { displayName, type NamedChange } from '@/domain/changes/changePresentation';
import { isConfigFileName } from '@/domain/project/stateDirectory';

const LONGEST = 160;
/** Two values up to this length read well beside each other. The change card uses it too. */
export const SIDE_BY_SIDE = 40;

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const same = (left: string, right?: string) =>
  !!right && left.trim().toLowerCase() === right.trim().toLowerCase();

/** A stored section keeps its fields in `slots`. Show the fields, not the envelope. */
function fieldsOf(value: Record<string, unknown>) {
  return typeof value.key === 'string' && isObject(value.slots) && Array.isArray(value.children)
    ? value.slots
    : value;
}

function short(text: string) {
  const line = text.replace(/\s+/g, ' ').trim();
  const characters = Array.from(line);
  return characters.length > LONGEST ? `${characters.slice(0, LONGEST - 1).join('')}…` : line;
}

function read(value: unknown, name?: string): string {
  if (value === undefined) return '';
  if (typeof value === 'string') return value.trim() ? value : 'Empty text';
  if (Array.isArray(value)) {
    if (!value.length) return 'Empty list';
    return value.some((item) => item !== null && typeof item === 'object')
      ? `${value.length} item${value.length === 1 ? '' : 's'}`
      : value.map((item) => read(item)).join(', ');
  }
  if (!isObject(value)) return String(value);
  // The row already shows the name, so a title that repeats it adds nothing.
  const fields = Object.entries(fieldsOf(value)).filter(
    ([, item]) => !(typeof item === 'string' && same(item, name))
  );
  if (!fields.length) return 'Empty';
  const plain = fields.filter(([, item]) => item === null || typeof item !== 'object');
  if (plain.length === 1) return read(plain[0]![1]);
  if (plain.length)
    return plain.map(([key, item]) => `${displayName(key)}: ${read(item)}`).join(', ');
  if (fields.length === 1) return read(fields[0]![1], name);
  // Sections inside a section are named, so the row still says what is there.
  return fields.map(([key, item]) => sectionName(key, item)).join(', ');
}

/** One line that shows the value itself. The full value opens with the row. */
export function valueText(value: unknown, name?: string) {
  return short(read(value, name));
}

/** Sections often carry their own title. It names them better than their key. */
export function sectionName(key: string, value: unknown) {
  const title = isObject(value) ? fieldsOf(value).title : undefined;
  return typeof title === 'string' && title.trim() ? title.trim() : displayName(key);
}

/** How many values a person can read here. A plain list is one value. */
export function countFields(value: unknown): number {
  if (Array.isArray(value))
    return value.some((item) => item !== null && typeof item === 'object')
      ? value.reduce<number>((sum, item) => sum + countFields(item), 0)
      : 1;
  if (!isObject(value)) return 1;
  return Object.values(value).reduce<number>((sum, item) => sum + countFields(item), 0);
}

export type ValuedChange = NamedChange & { after?: unknown };

/** The first item of an empty group arrives inside that group. Name the item, not the group. */
function itemName(key: string, value: Record<string, unknown>): string {
  const inner = Object.entries(fieldsOf(value));
  const [only] = inner;
  return inner.length === 1 && only && isObject(only[1])
    ? itemName(only[0], only[1])
    : sectionName(key, value);
}

/** A position in a list is not a place that a person named. */
const namedCrumbs = (crumbs: readonly string[]) =>
  /^Item \d+$/.test(crumbs.at(-1) ?? '') ? crumbs.slice(0, -1) : crumbs;

/** The section or file that holds the change. */
export function placeOf({ kind, crumbs, before, after }: NamedChange) {
  // An item that is added or removed as a whole is itself the place.
  const item = kind === 'added' ? after : kind === 'removed' ? before : undefined;
  if (isObject(item) && crumbs.length && !/^Item \d+$/.test(crumbs.at(-1)!))
    return itemName(crumbs.at(-1)!, item);
  const named = namedCrumbs(crumbs);
  return named.at(-2) ?? named[0] ?? 'Document';
}

/** A file name only says where a value is stored. Inside a file, the field names the change. */
function nameOf(change: NamedChange) {
  const place = placeOf(change);
  return isConfigFileName(place) ? (namedCrumbs(change.crumbs).at(-1) ?? place) : place;
}

/** A change is named by the places it touches. */
export function changePlaces(changes: readonly NamedChange[]) {
  const places = [...new Set(changes.map(nameOf))];
  if (!places.length) return 'No content changes';
  if (places.length <= 2) return places.join(' and ');
  return `${places.slice(0, 2).join(', ')} and ${places.length - 2} more`;
}

/** A short update shows both values. Of a longer one, a row shows what it holds now. */
function updateText(change: ValuedChange) {
  const [before, after] = [change.before, change.after].map((value) =>
    valueText(value, nameOf(change))
  ) as [string, string];
  const both = before && before !== after;
  return both && before.length <= SIDE_BY_SIDE && after.length <= SIDE_BY_SIDE
    ? `${before} → ${after}`
    : after;
}

/** What the change did to the values. */
export function changeValues(changes: readonly ValuedChange[]) {
  const values = changes.flatMap((change) =>
    change.kind === 'removed'
      ? []
      : change.kind === 'moved' || change.kind === 'renamed'
        ? [`${change.kind === 'moved' ? 'Moved' : 'Renamed'} to ${change.after}`]
        : [updateText(change)]
  );
  // A new title is often already the name of the row.
  const place = changePlaces(changes);
  const others = values.filter((value) => !same(value, place));
  const shown = others.length ? others : values;
  return shown.length
    ? short(
        shown
          .map((value, i) => (i < shown.length - 1 ? value.replace(/\.$/, '') : value))
          .join(', ')
      )
    : changes.length
      ? 'Removed'
      : '';
}

/** One change under the heading of its place. In a file, the value needs the name of its field. */
export function changeInPlace(change: ValuedChange) {
  const [name, value] = [nameOf(change), changeValues([change])];
  return name === placeOf(change) ? value : `${name}: ${value}`;
}
