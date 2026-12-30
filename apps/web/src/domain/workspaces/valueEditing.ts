import { dump } from 'js-yaml';
import { readConfigFile } from './draftFiles';
import type { DraftYValue } from './draftStructure';

/** The same content with one value replaced or added. */
export function withField(
  value: DraftYValue,
  keys: readonly string[],
  next: DraftYValue
): DraftYValue {
  const [key, ...rest] = keys;
  if (key === undefined) return next;
  if (Array.isArray(value))
    return value.map((item, index) =>
      String(index) === key ? withField(item as DraftYValue, rest, next) : item
    ) as DraftYValue;
  const group =
    value !== null && typeof value === 'object' ? (value as Record<string, DraftYValue>) : {};
  const child = Object.hasOwn(group, key) ? group[key]! : null;
  return Object.fromEntries([
    ...Object.entries(group).map(([name, item]) => [
      name,
      name === key ? withField(child, rest, next) : item,
    ]),
    ...(Object.hasOwn(group, key) ? [] : [[key, withField(null, rest, next)]]),
  ]) as DraftYValue;
}

/** What a person typed, kept as the kind of value that was there. */
export function typedValue(before: DraftYValue, text: string): DraftYValue {
  const trimmed = text.trim();
  if (typeof before === 'number' && trimmed) {
    const number = Number(trimmed);
    if (Number.isFinite(number) && (!Number.isInteger(number) || Number.isSafeInteger(number)))
      return number;
  }
  if (typeof before === 'boolean' && (trimmed === 'true' || trimmed === 'false'))
    return trimmed === 'true';
  return before === null && !trimmed ? null : text;
}

/** A list, a group or a file is edited as text. A single value is edited as it is. */
export const editsAsText = (value: unknown) => value !== null && typeof value === 'object';

export const valueAsText = (name: string, value: DraftYValue) =>
  !editsAsText(value)
    ? value === null
      ? ''
      : String(value)
    : /\.json$/i.test(name)
      ? `${JSON.stringify(value, null, 2)}\n`
      : dump(value, { lineWidth: -1, noRefs: true });

/** What the text in the box stands for. `first` is the value that was there. */
export function readValue(
  name: string,
  first: DraftYValue,
  text: string
): { value: DraftYValue } | { reason: string } {
  if (!editsAsText(first)) return { value: typedValue(first, text) };
  return readConfigFile({ path: /\.json$/i.test(name) ? name : `${name}.yaml`, text });
}
