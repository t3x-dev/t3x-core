import type { SchemaPreparationPreview, TransitionProtocolValue } from '@t3x-dev/api-client';
import { isMissingIssue } from '@t3x-dev/yschema';
import { draftPathSegment, isSemanticEnvelope } from '@/domain/workspaces/draftStructure';
import { editablePreparationCommand, type PreparationChange } from './SchemaPreparationFields';
import {
  preparationDefinition,
  requiredContentChange,
  semanticNode,
} from './schemaPreparationSuggestions';

type Preview = SchemaPreparationPreview;

/** One value that does not fit the new schema, and the change that would settle it. */
export interface ValueToSettle {
  /** Where the value is, without the root of the document. */
  path: string;
  kind: 'missing' | 'wrong' | 'gone';
  /** What the new schema asks for. */
  reason: string;
  before?: unknown;
  change: PreparationChange;
  /** The only values that fit, when the schema lists them. */
  options?: string[];
  /** A link that is missing, with the entries it can connect. */
  link?: NonNullable<Preview['issues'][number]['relation']>;
}

/** One planned change for each value, found again after every check. */
export const settleId = (path: string) => `settle:${path}`;
const decisions = ['MAPPING_CONFIRMATION_REQUIRED', 'CONTENT_MAPPING_REQUIRED'];
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const scalar = (value: unknown) => ['string', 'number', 'boolean'].includes(typeof value);
const within = (path: string, parent: string) => path === parent || path.startsWith(`${parent}/`);

/** The paths that hold the others. Settling a section settles what is in it. */
const outermost = (paths: readonly string[]) =>
  paths.filter((path) => !paths.some((other) => other !== path && within(path, other)));

/** Where a value is in the stored document. Lists are left to the custom edits. */
function stored(data: Preview, path: string) {
  const parts = [data.rootKey, ...path.split('/')];
  if (isSemanticEnvelope(data.before)) {
    const slot = parts.at(-1)!;
    const parent = semanticNode(data.before.content.trees, parts.slice(0, -1));
    if (!parent || !record(parent.node.slots) || !Object.hasOwn(parent.node.slots, slot)) return;
    return {
      path: `${parent.path}/slots/${draftPathSegment(slot)}`,
      value: parent.node.slots[slot],
    };
  }
  let value: unknown = data.before;
  for (const part of parts) {
    if (!record(value) || !Object.hasOwn(value, part)) return;
    value = value[part];
  }
  return { path: parts.map(draftPathSegment).join('/'), value };
}

/** "budget must be at most 4000." reads as "Must be at most 4000." beside the name. */
function reason(message: string, path: string, example?: unknown) {
  const name = path.split('/').at(-1)!;
  const start = [path, name].find((prefix) => message.startsWith(`${prefix} `));
  const text = (start ? message.slice(start.length + 1) : message).replace(
    // Few people read a pattern.
    /^must match [\s\S]+$/,
    `must be written the way the schema asks${example === undefined ? '' : `, such as ${example}`}.`
  );
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function newValue(data: Preview, path: string, message: string): ValueToSettle | undefined {
  const found = stored(data, path);
  const definition = preparationDefinition(data.schema, path.split('/'));
  if (!found || !scalar(found.value) || !definition) return;
  const change = editablePreparationCommand({
    kind: 'set',
    path: found.path,
    value: '' as TransitionProtocolValue,
  });
  const { type } = definition;
  if (['object', 'array', 'list'].includes(String(type))) return;
  change.value.type =
    type === 'number' || type === 'integer' ? 'number' : type === 'boolean' ? 'boolean' : 'text';
  return { path, kind: 'wrong', reason: reason(message, path), before: found.value, change };
}

function options(data: Preview, path: string) {
  const values = preparationDefinition(data.schema, path.split('/'))?.enum;
  return Array.isArray(values) && values.length && values.every((item) => typeof item === 'string')
    ? values
    : undefined;
}

/**
 * The values a person has to settle, one row for each. The rest is what needs a custom edit.
 * The server can report one value several times, such as its rule and the open decision about it.
 */
export function valuesToSettle(
  data: Preview,
  /** Rows whose new value was already sent. A new problem there belongs to the same row. */
  known: Readonly<Record<string, ValueToSettle>> = {}
): { rows: ValueToSettle[]; rest: Preview['issues'] } {
  const rows = new Map<string, ValueToSettle>();
  const rest: Preview['issues'] = [];
  const add = (row: ValueToSettle | undefined) => {
    if (!row) return false;
    const choices = row.kind === 'gone' || row.link ? undefined : options(data, row.path);
    row.change.id = settleId(row.path);
    if (!rows.has(row.path)) rows.set(row.path, choices ? { ...row, options: choices } : row);
    return true;
  };
  for (const issue of data.issues) {
    if (decisions.includes(issue.code)) continue;
    const { relation } = issue;
    if (relation) {
      const change = editablePreparationCommand({
        kind: 'link',
        type: relation.type,
        from: relation.fromChoices[0] ?? '',
        to: relation.toChoices[0] ?? '',
      });
      add({
        path: `link:${relation.rule}`,
        kind: 'missing',
        reason: 'The schema asks for this link',
        change,
        link: relation,
      });
      continue;
    }
    const row = known[issue.path];
    if (row) {
      const definition = preparationDefinition(data.schema, issue.path.split('/'));
      const [example] = Array.isArray(definition?.examples) ? definition.examples : [];
      const still = isMissingIssue(issue) ? row.reason : reason(issue.message, issue.path, example);
      if (add({ ...row, reason: still })) continue;
    }
    if (issue.code === 'REQUIRED_SLOT_MISSING' || issue.code === 'REQUIRED_NODE_MISSING') {
      const change = requiredContentChange(data, issue);
      const simple =
        change &&
        (issue.code === 'REQUIRED_NODE_MISSING' ||
          !['object', 'array'].includes(change.value.type));
      if (simple && add({ path: issue.path, kind: 'missing', reason: 'Required', change }))
        continue;
    } else if (issue.code.startsWith('INVALID_') && add(newValue(data, issue.path, issue.message)))
      continue;
    rest.push(issue);
  }
  for (const issue of data.issues) {
    if (!decisions.includes(issue.code)) continue;
    const item = data.impact.items.find(
      ({ kind, path }) => kind === 'needs_mapping' && path === issue.path
    );
    const settled = outermost(item?.affectedPaths ?? []).every((path) => {
      if ([...rows.keys()].some((row) => within(path, row))) return true;
      if (item?.code !== 'REMOVAL_REQUIRES_MAPPING')
        return add(newValue(data, path, 'Enter it again in its new type.'));
      const found = stored(data, path);
      return add(
        found && {
          path,
          kind: 'gone',
          reason: 'The new schema has no place for it.',
          before: found.value,
          change: editablePreparationCommand({ kind: 'remove', path: found.path }),
        }
      );
    });
    if (!item || !settled) rest.push(issue);
  }
  return { rows: [...rows.values()], rest };
}

/** The decisions a person has made by settling every value they are about. */
export function settledDecisions(data: Preview, paths: readonly string[]) {
  return data.impact.items
    .filter(
      (item) =>
        item.kind === 'needs_mapping' &&
        outermost(item.affectedPaths).every((path) => paths.some((other) => within(path, other)))
    )
    .map(({ path }) => path);
}
