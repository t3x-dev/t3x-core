/** Names and headlines for changes. The exact path stays with the data that is shown. */
export type ChangeKind = 'added' | 'edited' | 'moved' | 'renamed' | 'removed';
export const changeKinds: readonly ChangeKind[] = [
  'added',
  'edited',
  'moved',
  'renamed',
  'removed',
];

export interface NamedChange {
  kind: ChangeKind;
  /** The object that holds the field, then the field. */
  crumbs: string[];
  /** The old name of a renamed item, or what was removed. */
  before?: unknown;
  /** What was added. A whole item is named by its own title. */
  after?: unknown;
}

/** A plain key reads as words. Any other key is shown exactly as it is stored. */
export function displayName(key: string) {
  if (!key) return 'Document';
  const item = /^\[(\d+)\]$/.exec(key);
  if (item) return `Item ${Number(item[1]) + 1}`;
  if (!/^[a-z][a-z0-9_-]*$/.test(key)) return key;
  return key.charAt(0).toUpperCase() + key.slice(1).replace(/[_-]/g, ' ');
}

/** Slashes inside a quoted key or a [key=...] selector do not separate steps. */
export function pathSteps(path: string) {
  const steps: string[] = [];
  let step = '';
  let quoted = false;
  let depth = 0;
  for (let index = 0; index < path.length; index++) {
    const char = path[index]!;
    if (quoted && char === '\\') {
      step += char + (path[++index] ?? '');
      continue;
    }
    if (char === '"') quoted = !quoted;
    else if (!quoted && char === '[') depth++;
    else if (!quoted && char === ']') depth--;
    if (char === '/' && !quoted && depth <= 0) {
      if (step) steps.push(step);
      step = '';
    } else step += char;
  }
  if (step) steps.push(step);
  return steps;
}

/** The candidate envelope is structure, not something a person named. */
export function changeCrumbs(path: string, title?: string) {
  const steps = pathSteps(path);
  if (steps.length > 1 && steps[0] === 'candidate') steps.shift();
  const crumbs = steps.map(displayName);
  if (title && crumbs.length > 1) crumbs[crumbs.length - 2] = title;
  return crumbs.length ? crumbs : ['Document'];
}

/** An operation addresses stored trees. Name the objects and the field, not the storage. */
export function operationCrumbs(path: string) {
  const steps = pathSteps(path);
  if (steps[0] !== 'content' || steps[1] !== 'trees') return changeCrumbs(path);
  const slots = steps.indexOf('slots');
  const objects = steps.slice(2, slots < 0 ? undefined : slots).flatMap((step) => {
    const key = /^\[key=(?:"(.+)"|(.+))\]$/.exec(step);
    return key ? [key[1] ?? key[2]!] : [];
  });
  const names = [...objects, ...(slots < 0 ? [] : steps.slice(slots + 1))];
  if (names.length > 1 && names[0] === 'candidate') names.shift();
  return names.length ? names.map(displayName) : ['Document'];
}

/** Committed changes address a list item by its position, not by a selector. */
export function storedCrumbs({
  path,
  structurePath,
  item,
}: {
  path: string;
  structurePath?: string;
  item?: number;
}) {
  const crumbs = changeCrumbs(structurePath ?? path);
  if (item !== undefined) crumbs[crumbs.length - 1] = `Item ${item + 1}`;
  return crumbs;
}

/** The words people read. An edit keeps the field and gives it a new value, so it is an update. */
export const changeWords = {
  added: 'added',
  edited: 'updated',
  moved: 'moved',
  renamed: 'renamed',
  removed: 'removed',
} as const;
const verbs = {
  added: 'Add',
  edited: 'Update',
  moved: 'Move',
  renamed: 'Rename',
  removed: 'Remove',
} as const;

/** One headline for the same change in chat, Review and its commit. Places alone do not say what
 * was done to them, so a headline made from them gets the verb that is always true. */
export function changeHeadline(changes: readonly NamedChange[], anyKind = false) {
  const first = changes[0];
  if (!first) return 'No content changes';
  const same = !anyKind && changes.every(({ kind }) => kind === first.kind);
  const verb = same ? verbs[first.kind] : 'Change';
  const owners = [
    ...new Map(
      changes.map(({ crumbs }) => [JSON.stringify(crumbs.slice(0, -1)), crumbs.at(-2)])
    ).values(),
  ];
  const [owner] = owners;
  if (changes.length === 1) {
    const field = first.crumbs.at(-1);
    if (first.kind === 'renamed') return `Rename ${first.before} to ${field}`;
    if (first.kind === 'moved') return owner ? `Move ${field} to ${owner}` : `Move ${field}`;
    return owner ? `${verb} ${field} in ${owner}` : `${verb} ${field}`;
  }
  // A moved item can hold many fields, so it is not counted as one.
  const noun = changes.some(({ kind }) => kind === 'moved' || kind === 'renamed')
    ? 'items'
    : 'fields';
  const fields = `${verb} ${changes.length} ${noun}`;
  if (owners.length === 1) {
    if (owner) return `${fields} in ${owner}`;
    // Whole sections have their own names, so two of them need no count.
    return changes.length === 2
      ? `${verb} ${changes.map(({ crumbs }) => crumbs.at(-1)).join(' and ')}`
      : fields;
  }
  if (owners.length === 2 && owners.every(Boolean)) return `${fields} in ${owners.join(' and ')}`;
  return `${fields} in ${owners.length} places`;
}

export type ListChange =
  | { kind: 'added' | 'removed'; value: unknown }
  | { kind: 'edited'; before: string; after: string };

/** Compare list items by value. Order alone is reported rather than shown as edits. */
export function listChanges(before: readonly unknown[], after: readonly unknown[]) {
  const remaining = new Map<string, number>();
  for (const item of before) {
    const key = JSON.stringify(item);
    remaining.set(key, (remaining.get(key) ?? 0) + 1);
  }
  const kept: string[] = [];
  const added = after.filter((item) => {
    const key = JSON.stringify(item);
    const count = remaining.get(key) ?? 0;
    if (!count) return true;
    remaining.set(key, count - 1);
    kept.push(key);
    return false;
  });
  // Read from the end so the first of several equal items is the one that stays.
  const removed = [...before]
    .reverse()
    .filter((item) => {
      const key = JSON.stringify(item);
      const count = remaining.get(key) ?? 0;
      if (!count) return false;
      remaining.set(key, count - 1);
      return true;
    })
    .reverse();
  const original = [...before.map((item) => JSON.stringify(item))];
  for (const item of removed) original.splice(original.lastIndexOf(JSON.stringify(item)), 1);
  const [from] = removed;
  const [to] = added;
  const changes: ListChange[] =
    removed.length === 1 &&
    added.length === 1 &&
    typeof from === 'string' &&
    typeof to === 'string' &&
    before.indexOf(from) === after.indexOf(to)
      ? [{ kind: 'edited', before: from, after: to }]
      : [
          ...removed.map((value) => ({ kind: 'removed' as const, value })),
          ...added.map((value) => ({ kind: 'added' as const, value })),
        ];
  return {
    changes,
    unchanged: kept.length,
    reordered: kept.some((key, index) => key !== original[index]),
  };
}
