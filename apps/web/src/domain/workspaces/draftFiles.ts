import type { TransitionProtocolValue } from '@t3x-dev/api-client';
import { CORE_SCHEMA, loadAll, Type } from 'js-yaml';
import { isConfigFileName } from '@/domain/project/stateDirectory';
import { composeValuesEqual } from './composeObjectChanges';
import { type DraftYOp, type DraftYValue, draftPathSegment } from './draftStructure';

export interface DroppedFile {
  /** Path inside the dropped folder, with the folder's own name first. */
  path: string;
  text: string;
}

export interface FileMoveQuestion {
  from: string;
  to: string;
}

export interface FolderPlan {
  added: string[];
  changed: { path: string; values: number; removed: number }[];
  moved: FileMoveQuestion[];
  /** Files that look moved. Nothing is recorded as a move until a person says so. */
  questions: FileMoveQuestion[];
  problems: { path: string; reason: string }[];
  unchanged: number;
  /** Project files the folder does not contain. They stay as they are. */
  untouched: number;
  operations: DraftYOp[];
  /** What each file that can be read holds. */
  values: { path: string; value: DraftYValue }[];
}

type Mapping = Record<string, DraftYValue>;
export interface ProjectFile {
  keys: string[];
  value: DraftYValue;
}

// Dates stay text, and merge keys are expanded.
const FILE_SCHEMA = CORE_SCHEMA.extend({
  implicit: [
    new Type('tag:yaml.org,2002:merge', { kind: 'scalar', resolve: (key) => key === '<<' }),
  ],
});
const OPERATION_LIMIT = 1000;
const SIMILAR = 0.8;
const SIMILAR_WITH_SAME_NAME = 0.5;
const COMPARISON_LIMIT = 100_000;

const isMapping = (value: unknown): value is Mapping =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const equal = (left: unknown, right: unknown) =>
  composeValuesEqual(left as TransitionProtocolValue, right as TransitionProtocolValue);
const written = (keys: readonly string[]) => keys.join('/');
const address = (keys: readonly string[]) => keys.map(draftPathSegment).join('/');
export const pathNames = (path: string) =>
  path
    .split('/')
    .map((name) => name.trim())
    .filter(Boolean);

function unsupportedNumber(value: unknown): boolean {
  if (typeof value === 'number')
    return !Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value));
  return (
    value !== null && typeof value === 'object' && Object.values(value).some(unsupportedNumber)
  );
}

export function readConfigFile(file: DroppedFile): { value: DraftYValue } | { reason: string } {
  try {
    const documents = /\.json$/i.test(file.path)
      ? [JSON.parse(file.text) as unknown]
      : loadAll(file.text, undefined, { schema: FILE_SCHEMA });
    if (documents.length > 1)
      return { reason: 'It holds several documents separated by ---. Save each as its own file.' };
    const value = documents[0];
    if (value === undefined || (value === null && !file.text.includes('null')))
      return { reason: 'It is empty.' };
    if (unsupportedNumber(value))
      return { reason: 'It has a number too large to keep exactly. Put quotes around it.' };
    return { value: value as DraftYValue };
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message.split('\n')[0] : '';
    return { reason: `It could not be read. ${reason}`.trim() };
  }
}

export function filesIn(document: unknown, keys: string[] = []): ProjectFile[] {
  if (!isMapping(document)) return [];
  return Object.entries(document).flatMap(([key, value]) =>
    isConfigFileName(key) ? [{ keys: [...keys, key], value }] : filesIn(value, [...keys, key])
  );
}

function valueAt(document: unknown, keys: readonly string[]): unknown {
  let current = document;
  for (const key of keys) {
    if (!isMapping(current) || !Object.hasOwn(current, key)) return undefined;
    current = current[key];
  }
  return current;
}

/** The smallest edits between two versions, so unchanged values keep their own history. */
function valueChanges(path: string, before: unknown, after: DraftYValue): DraftYOp[] {
  if (equal(before, after)) return [];
  if (isMapping(before) && isMapping(after) && Object.keys(after).length)
    return [
      ...Object.keys(before)
        .filter((key) => !Object.hasOwn(after, key))
        .map((key) => ({ unset: { path: `${path}/${draftPathSegment(key)}` } })),
      ...Object.entries(after).flatMap(([key, value]) =>
        valueChanges(
          `${path}/${draftPathSegment(key)}`,
          Object.hasOwn(before, key) ? before[key] : undefined,
          value
        )
      ),
    ];
  if (Array.isArray(before) && Array.isArray(after) && before.length === after.length)
    return after.flatMap((value, index) =>
      valueChanges(`${path}/[${index}]`, before[index], value)
    );
  return [{ set: { path, value: after } }];
}

function leaves(value: unknown, path = ''): string[] {
  if (value !== null && typeof value === 'object' && Object.keys(value).length)
    return Object.entries(value).flatMap(([key, child]) => leaves(child, `${path}/${key}`));
  return [`${path}=${JSON.stringify(value)}`];
}

function similarity(left: Set<string>, right: Set<string>) {
  let shared = 0;
  for (const leaf of left) if (right.has(leaf)) shared++;
  return shared / (left.size + right.size - shared);
}

/** Pair new files with project files the folder no longer has at their path. */
function lookMoved(added: readonly ProjectFile[], missing: readonly ProjectFile[]) {
  const all = added.length * missing.length <= COMPARISON_LIMIT;
  const read = (file: ProjectFile) => ({
    file,
    name: file.keys.at(-1),
    text: JSON.stringify(leaves(file.value).sort()),
    leaves: new Set(leaves(file.value)),
  });
  const sources = missing.map(read);
  const pairs = added.map(read).flatMap((target) =>
    sources.flatMap((source) => {
      const sameName = source.name === target.name;
      const same = source.text === target.text;
      if (!same && !sameName && !all) return [];
      const score = same ? 1 : similarity(source.leaves, target.leaves);
      return score >= (sameName ? SIMILAR_WITH_SAME_NAME : SIMILAR)
        ? [{ source: source.file, target: target.file, score: score + (sameName ? 1 : 0) }]
        : [];
    })
  );
  const used = new Set<ProjectFile>();
  return pairs
    .sort((left, right) => right.score - left.score)
    .filter(({ source, target }) => {
      if (used.has(source) || used.has(target)) return false;
      used.add(source).add(target);
      return true;
    });
}

/** The README at the top of what was dropped, not one inside a folder below it. */
export function findReadme<T extends { path: string }>(found: readonly T[]): T | undefined {
  const paths = found.map((file) => pathNames(file.path));
  const top = paths.every((names) => names.length > 1 && names[0] === paths[0]![0]) ? 1 : 0;
  return found.find((_, index) => /^readme\.md$/i.test(paths[index]!.slice(top).join('/')));
}

/** Where a dropped folder belongs: its own place when the project has one, else the top. */
export function defaultFolder(
  files: readonly DroppedFile[],
  document: unknown,
  rootKey = '',
  /** The folder on the page that the files were dropped on, empty for the project itself.
   * Left out, a folder without a place of its own always stands for the project. */
  into?: string
) {
  const root = pathNames(rootKey);
  const chosen = pathNames(into ?? '');
  // The page can already name the root of the content.
  const named = chosen.length > 0 && !isMapping(valueAt(document, [...root, ...chosen]));
  const target = named && isMapping(valueAt(document, chosen)) ? chosen : [...root, ...chosen];
  const name = onlyFolder(files);
  if (!name) return written(target);
  const inside = [...target, name];
  if (chosen.length || isMapping(valueAt(document, inside))) return written(inside);
  if (into === undefined) return written(target);
  // A folder that shares a name with the project is the project itself, brought again.
  const content = valueAt(document, target);
  const known = isMapping(content) ? Object.keys(content) : [];
  const same = files.some((file) => known.includes(pathNames(file.path)[1]!));
  return written(known.length && !same ? inside : target);
}

/** The folder that holds every file. */
function onlyFolder(files: readonly DroppedFile[]) {
  const names = new Set(files.map((file) => pathNames(file.path)[0]));
  const [name] = names;
  return names.size === 1 && name && !isConfigFileName(name) ? name : undefined;
}

/**
 * Work out what a dropped folder does to a Draft. `answers` maps a new path to whether the person
 * said the file moved there. Files that the folder does not contain are never removed.
 */
export function planFolder(input: {
  files: readonly DroppedFile[];
  document: unknown;
  folder: string;
  answers?: ReadonlyMap<string, boolean>;
}): FolderPlan {
  const { files, document, answers = new Map<string, boolean>() } = input;
  const folder = pathNames(input.folder);
  const wrapped = onlyFolder(files) !== undefined;
  const problems: FolderPlan['problems'] = [];
  const dropped: ProjectFile[] = [];
  for (const file of files) {
    const keys = [...folder, ...pathNames(file.path).slice(wrapped ? 1 : 0)];
    const result = readConfigFile(file);
    if ('reason' in result) problems.push({ path: written(keys), reason: result.reason });
    else if (keys.some((_, index) => index > 0 && blocks(document, keys.slice(0, index))))
      problems.push({ path: written(keys), reason: 'A value already uses part of this path.' });
    else dropped.push({ keys, value: result.value });
  }

  const project = filesIn(document);
  const present = new Set([
    ...dropped.map((file) => written(file.keys)),
    ...problems.map((problem) => problem.path),
  ]);
  const missing = project.filter((file) => !present.has(written(file.keys)));
  const isNew = (file: ProjectFile) => valueAt(document, file.keys) === undefined;
  const pairs = lookMoved(dropped.filter(isNew), missing);
  const questions = pairs.map(({ source, target }) => ({
    from: written(source.keys),
    to: written(target.keys),
  }));
  const confirmed = pairs.filter(({ target }) => answers.get(written(target.keys)));
  const sourceOf = new Map(confirmed.map(({ source, target }) => [target, source]));

  const moves = smallestMoves(document, confirmed);
  const operations: DraftYOp[] = moves.map(({ from, to }) => ({
    move: { from: address(from), to: address(to) },
  }));
  const gone = new Set(moves.map(({ from }) => address(from)));
  operations.push(
    ...emptiedFolders(document, confirmed)
      .map(address)
      .filter((path) => !gone.has(path))
      .map((path) => ({ unset: { path } }))
  );

  const added = dropped.filter((file) => isNew(file) && !sourceOf.has(file));
  const changed: FolderPlan['changed'] = [];
  const edits: { file: ProjectFile; operations: DraftYOp[] }[] = [];
  let unchanged = 0;
  for (const file of dropped) {
    if (added.includes(file)) continue;
    const before = sourceOf.get(file)?.value ?? valueAt(document, file.keys);
    const changes = valueChanges(address(file.keys), before, file.value);
    if (changes.length) {
      const removed = changes.filter((change) => 'unset' in change).length;
      changed.push({ path: written(file.keys), values: changes.length - removed, removed });
      edits.push({ file, operations: changes });
    } else if (!sourceOf.has(file)) unchanged++;
  }
  const additions = addedFiles(document, added, confirmed);
  const editCount = edits.reduce((count, edit) => count + edit.operations.length, 0);
  const whole = operations.length + additions.length + editCount > OPERATION_LIMIT;
  operations.push(
    ...edits.flatMap((edit) =>
      whole ? [{ set: { path: address(edit.file.keys), value: edit.file.value } }] : edit.operations
    ),
    ...additions
  );
  return {
    added: added.map((file) => written(file.keys)),
    changed,
    moved: confirmed.map(({ source, target }) => ({
      from: written(source.keys),
      to: written(target.keys),
    })),
    questions,
    problems,
    unchanged,
    untouched: missing.length - confirmed.length,
    operations,
    values: dropped.map(({ keys, value }) => ({ path: written(keys), value })),
  };
}

/** The edits that turn one version of a value into another. What stays the same is not touched. */
export function valueEdits(path: string, before: unknown, after: DraftYValue): DraftYOp[] {
  const edits = valueChanges(path, before, after);
  return edits.length > OPERATION_LIMIT ? [{ set: { path, value: after } }] : edits;
}

type Content = { document: unknown; rootKey: string };
type Placed = { operations: DraftYOp[]; next: unknown };

function without(content: unknown, keys: readonly string[]): unknown {
  const [key, ...rest] = keys;
  if (key === undefined || !isMapping(content)) return content;
  return Object.fromEntries(
    Object.entries(content).flatMap(([name, value]) =>
      name !== key ? [[name, value]] : rest.length ? [[name, without(value, rest)]] : []
    )
  );
}

function within(content: unknown, keys: readonly string[], value: unknown): unknown {
  const [key, ...rest] = keys;
  if (key === undefined) return value;
  const mapping = isMapping(content) ? content : {};
  return {
    ...mapping,
    [key]: within(Object.hasOwn(mapping, key) ? mapping[key] : undefined, rest, value),
  };
}

/** What goes when a file or folder leaves its place: the folders that held only this go too. */
function leftEmpty({ document, rootKey }: Content, from: string[], to?: string[]): string[] {
  // A file or a group stays when its last field goes.
  if (!isFileOrFolder(from, valueAt(document, from))) return from;
  let gone = from;
  // The name that holds the whole project stays, also when nothing is left in it.
  while (gone.length > (from[0] === rootKey ? 2 : 1)) {
    const parent = gone.slice(0, -1);
    const kept = to && written(to).startsWith(`${written(parent)}/`);
    if (kept || Object.keys(valueAt(document, parent) as Mapping).length > 1) break;
    gone = parent;
  }
  return gone;
}

/** Deletes one file, folder or field with everything in it. */
export function deleteFile(content: Content, from: string[]): Placed {
  const { document } = content;
  const gone = leftEmpty(content, from);
  return { operations: [{ unset: { path: address(gone) } }], next: without(document, gone) };
}

/** Adds one field. A name with a slash makes the groups on the way. */
export function addField(
  document: unknown,
  parent: readonly string[],
  name: string,
  value: DraftYValue
): Placed | { reason: string } {
  const names = pathNames(name);
  if (!names.length || names.some((key) => key === '.' || key === '..'))
    return { reason: 'Write a name.' };
  if (names.some(isConfigFileName))
    return { reason: 'The name of a field cannot end like a file.' };
  const plan = restoreFile(document, [...parent, ...names], value);
  if (!('reason' in plan)) return plan;
  const exists = valueAt(document, [...parent, ...names]) !== undefined;
  return { reason: exists ? `${names.join('/')} already exists here.` : plan.reason };
}

/** Puts a deleted file, folder or field back where it was. */
export function restoreFile(
  document: unknown,
  keys: string[],
  value: DraftYValue
): Placed | { reason: string } {
  if (valueAt(document, keys) !== undefined)
    return { reason: `${written(keys)} is already in your draft.` };
  if (keys.some((_, index) => index > 0 && blocks(document, keys.slice(0, index))))
    return { reason: 'Another value now uses part of its path.' };
  return {
    operations: addedFiles(document, [{ keys, value }], []),
    next: within(document, keys, value),
  };
}

/** A file, or a folder with files in it. Everything else is a field or a group of fields. */
export const isFileOrFolder = (keys: readonly string[], value: unknown) =>
  !insideFile(keys) && filesIn({ [keys.at(-1)!]: value }).length > 0;

/** Whether a path goes through a file, so that it names something inside it. */
export const insideFile = (keys: readonly string[]) => keys.slice(0, -1).some(isConfigFileName);

/** Moves or renames one file, folder or field. Both only change its path. */
export function moveFile(
  content: Content,
  from: string[],
  target: string
): Placed | { reason: string } {
  const { document } = content;
  const names = pathNames(target);
  const to = from[0] === content.rootKey ? [from[0], ...names] : names;
  const isFile = isConfigFileName(from.at(-1)!);
  if (!names.length || to.some((name) => name === '.' || name === '..'))
    return { reason: 'Write the whole path, such as folder/name.yaml.' };
  const field = insideFile(from);
  const noun = isFileOrFolder(from, valueAt(document, from)) ? 'folder' : 'field';
  if (field) {
    const file = to.findIndex(isConfigFileName);
    if (file < 0 || !isMapping(valueAt(document, to.slice(0, file + 1))))
      return { reason: 'Start with the name of a file that holds fields.' };
    if (to.length === file + 1 || to.slice(file + 1).some(isConfigFileName))
      return { reason: 'Write the name of the field after the file.' };
  } else {
    if (isFile && !isConfigFileName(to.at(-1)!))
      return { reason: 'Keep .yaml, .yml or .json at the end of the name.' };
    if (to.slice(0, isFile ? -1 : undefined).some(isConfigFileName))
      return { reason: `The name of a ${noun} cannot end like a file.` };
  }
  if (written(to).startsWith(`${written(from)}/`))
    return { reason: `A ${noun} cannot go into itself.` };
  if (valueAt(document, to) !== undefined) return { reason: `${written(to)} already exists.` };
  if (to.some((_, index) => index > 0 && blocks(document, to.slice(0, index))))
    return { reason: 'A value already uses part of this path.' };
  const value = valueAt(document, from) as DraftYValue;
  const gone = leftEmpty(content, from, to);
  const next = within(without(document, gone), to, value);
  return {
    operations: [
      { move: { from: address(from), to: address(to) } },
      ...(gone === from ? [] : [{ unset: { path: address(gone) } }]),
    ],
    next,
  };
}

/** The server keeps the files of a project without a chosen Schema under this name. */
export const FILES_ROOT = 'files';

/** The same changes, inside the name that holds the files. */
export function insideRoot(root: string, operations: readonly DraftYOp[]): DraftYOp[] {
  const inside = (path: string) => `${draftPathSegment(root)}/${path}`;
  return operations.map((operation) => {
    const [[name, fields]] = Object.entries(operation) as [[string, Record<string, unknown>]];
    const moved = Object.fromEntries(
      Object.entries(fields).map(([key, value]) => [
        key,
        (key === 'path' || key === 'from' || key === 'to') && typeof value === 'string'
          ? inside(value)
          : value,
      ])
    );
    return { [name]: moved } as DraftYOp;
  });
}

export const tooManyFileChanges = (plan: FolderPlan) => plan.operations.length > OPERATION_LIMIT;

function blocks(document: unknown, keys: string[]) {
  const value = valueAt(document, keys);
  return value !== undefined && !isMapping(value);
}

/** Move a whole folder at once when everything in it went to the same new place. */
function smallestMoves(
  document: unknown,
  pairs: readonly { source: ProjectFile; target: ProjectFile }[]
): { from: string[]; to: string[] }[] {
  const targetOf = new Map(
    pairs.map(({ source, target }) => [written(source.keys), written(target.keys)])
  );
  const sourceOf = new Map([...targetOf].map(([source, target]) => [target, source]));
  const checked = new Map<string, boolean>();
  const wholeFolder = (from: string[], to: string[]) => {
    const [source, target] = [`${written(from)}/`, `${written(to)}/`];
    const id = `${source}\n${target}`;
    const known = checked.get(id);
    if (known !== undefined) return known;
    const goes = (value: unknown, keys: string[]): boolean => {
      const path = written(keys);
      if (targetOf.has(path)) return targetOf.get(path) === target + path.slice(source.length);
      return (
        isMapping(value) &&
        Object.keys(value).length > 0 &&
        Object.entries(value).every(([key, child]) => goes(child, [...keys, key]))
      );
    };
    const result =
      !target.startsWith(source) &&
      valueAt(document, to) === undefined &&
      goes(valueAt(document, from), from) &&
      [...sourceOf].every(
        ([path, origin]) => !path.startsWith(target) || origin.startsWith(source)
      );
    checked.set(id, result);
    return result;
  };
  const moves = new Map<string, { from: string[]; to: string[] }>();
  for (const { source, target } of pairs) {
    let move = { from: source.keys, to: target.keys };
    for (let shared = 1; ; shared++) {
      const from = source.keys.slice(0, -shared);
      const to = target.keys.slice(0, -shared);
      if (!from.length || !to.length || source.keys.at(-shared) !== target.keys.at(-shared)) break;
      if (wholeFolder(from, to)) move = { from, to };
    }
    moves.set(written(move.from), move);
  }
  return [...moves.values()];
}

/** Folders that only held moved files. */
function emptiedFolders(
  document: unknown,
  moves: readonly { source: ProjectFile; target: ProjectFile }[]
): string[][] {
  const gone = new Set(moves.map(({ source }) => written(source.keys)));
  const kept = moves.map(({ target }) => written(target.keys));
  const empty = (value: unknown, keys: string[]): boolean =>
    gone.has(written(keys)) ||
    (isMapping(value) &&
      Object.keys(value).length > 0 &&
      Object.entries(value).every(([key, child]) => empty(child, [...keys, key])));
  const found = new Map<string, string[]>();
  for (const { source } of moves) {
    for (let length = 1; length < source.keys.length; length++) {
      const keys = source.keys.slice(0, length);
      if (kept.some((path) => path.startsWith(`${written(keys)}/`))) continue;
      if (!empty(valueAt(document, keys), keys)) continue;
      found.set(written(keys), keys);
      break;
    }
  }
  return [...found.values()];
}

/** Add files, writing each new folder once with everything in it. */
function addedFiles(
  document: unknown,
  files: readonly ProjectFile[],
  moves: readonly { target: ProjectFile }[]
): DraftYOp[] {
  const created = new Map<string, { keys: string[]; value: DraftYValue }>();
  const present = (keys: string[]) =>
    valueAt(document, keys) !== undefined ||
    moves.some(({ target }) => written(target.keys).startsWith(`${written(keys)}/`));
  for (const file of files) {
    let length = 1;
    while (length < file.keys.length && present(file.keys.slice(0, length))) length++;
    const keys = file.keys.slice(0, length);
    const rest = file.keys.slice(length);
    const id = written(keys);
    if (!rest.length) {
      created.set(id, { keys, value: file.value });
      continue;
    }
    if (!created.has(id)) created.set(id, { keys, value: {} });
    let parent = created.get(id)!.value as Mapping;
    for (const key of rest.slice(0, -1)) {
      if (!Object.hasOwn(parent, key)) parent[key] = {};
      parent = parent[key] as Mapping;
    }
    parent[rest.at(-1)!] = file.value;
  }
  return [...created.values()].map(({ keys, value }) => ({ set: { path: address(keys), value } }));
}
