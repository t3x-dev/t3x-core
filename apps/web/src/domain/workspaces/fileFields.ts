import type { DraftYValue } from './draftStructure';

export interface FileField {
  keys: string[];
  /** One value, or a list or group that holds nothing. */
  value: DraftYValue;
}

/** Every single value in a file, in order. */
export function fileFields(value: DraftYValue, keys: string[] = []): FileField[] {
  if (value === null || typeof value !== 'object') return [{ keys, value }];
  const entries = Object.entries(value) as [string, DraftYValue][];
  if (!entries.length) return keys.length ? [{ keys, value }] : [];
  return entries.flatMap(([key, child]) => fileFields(child, [...keys, key]));
}

/** The same file with one value replaced or added. */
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
