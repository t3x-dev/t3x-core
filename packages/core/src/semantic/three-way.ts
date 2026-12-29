/** Any JSON value of a document. */
export type MergeValue =
  | null
  | string
  | number
  | boolean
  | MergeValue[]
  | { [key: string]: MergeValue };
type Maybe = MergeValue | undefined;

export function hasOwn(value: object, key: string): boolean {
  // biome-ignore lint/suspicious/noPrototypeBuiltins: core targets ES2021 without Object.hasOwn.
  return Object.prototype.hasOwnProperty.call(value, key);
}
export const isMapping = (value: Maybe): value is Record<string, MergeValue> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export function equalValues(left: Maybe, right: Maybe): boolean {
  if (Object.is(left, right) || left === right) return true;
  if (Array.isArray(left) && Array.isArray(right))
    return (
      left.length === right.length && left.every((item, index) => equalValues(item, right[index]))
    );
  if (!isMapping(left) || !isMapping(right)) return false;
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => hasOwn(right, key) && equalValues(left[key], right[key]))
  );
}

const keyOf = (item: Maybe) => (isMapping(item) && hasOwn(item, 'key') ? item.key : undefined);

// A position in a list names one item only when all three versions hold the same keys in the same
// order. With a missing, repeated or moved key, a person decides about the whole list.
function alignedKeys(base: MergeValue[], ours: MergeValue[], theirs: MergeValue[]) {
  if (base.length !== ours.length || base.length !== theirs.length) return false;
  const seen = new Set<string>();
  return base.every((item, index) => {
    const key = keyOf(item);
    if (
      typeof key !== 'string' ||
      !key.trim() ||
      seen.has(key) ||
      keyOf(ours[index]) !== key ||
      keyOf(theirs[index]) !== key
    )
      return false;
    seen.add(key);
    return true;
  });
}

/**
 * The one rule for merging two edits of the same value. A change that only one side made wins, equal
 * changes agree, and mappings and keyed lists are merged entry by entry. Everything else is a
 * conflict, listed as a JSON pointer, where `value` holds our side until someone decides.
 */
export function mergeValues(
  base: Maybe,
  ours: Maybe,
  theirs: Maybe
): { value: Maybe; conflicts: string[] } {
  const conflicts: string[] = [];
  function merge(before: Maybe, own: Maybe, other: Maybe, path: string): Maybe {
    if (equalValues(own, before)) return other;
    if (equalValues(other, before) || equalValues(own, other)) return own;
    if (
      Array.isArray(before) &&
      Array.isArray(own) &&
      Array.isArray(other) &&
      alignedKeys(before, own, other)
    )
      return before.map(
        (item, index) => merge(item, own[index], other[index], `${path}/${index}`)!
      );
    if (isMapping(before) && isMapping(own) && isMapping(other)) {
      const entries: Array<[string, MergeValue]> = [];
      const read = (value: Record<string, MergeValue>, key: string) =>
        hasOwn(value, key) ? value[key] : undefined;
      for (const key of [
        ...new Set([...Object.keys(before), ...Object.keys(own), ...Object.keys(other)]),
      ].sort()) {
        const next = merge(
          read(before, key),
          read(own, key),
          read(other, key),
          `${path}/${key.replaceAll('~', '~0').replaceAll('/', '~1')}`
        );
        if (next !== undefined) entries.push([key, next]);
      }
      return Object.fromEntries(entries);
    }
    conflicts.push(path || '/');
    return own;
  }
  return { value: merge(base, ours, theirs, ''), conflicts };
}
