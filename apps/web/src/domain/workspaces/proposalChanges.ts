import type { TransitionProtocolValue, WorkspaceAuthoringCard } from '@t3x-dev/api-client';
import {
  type ChangeKind,
  changeCrumbs,
  changeHeadline,
  displayName,
  pathSteps,
} from '@/domain/changes/changePresentation';
import { isMoved, moveChange } from '@/domain/changes/moves';
import { authoringSemanticPath } from './authoringReview';
import { replyFields } from './chatReferences';
import { composePathSegment, composeValuesEqual } from './composeObjectChanges';

type Field = ReturnType<typeof replyFields>[number];
export type { ChangeKind };
export type ProposalChange = Field & {
  name: string;
  crumbs: string[];
  kind: ChangeKind;
  key: string;
};
export interface ChangeGroup {
  key: string;
  path: string;
  title?: string;
  counts: Record<ChangeKind, number>;
  rows: ProposalChange[];
}

/** One staged edit as one row, because it is selected and saved as one. */
export function cardChange(card: WorkspaceAuthoringCard): ProposalChange {
  const fields = replyFields([card]);
  const only = fields.length === 1 ? fields[0]! : undefined;
  const label = only?.label ?? authoringSemanticPath(card.path) ?? card.path;
  const before = only ? only.before : card.before;
  const after = only ? only.after : card.after;
  const crumbs = changeCrumbs(label, only?.title);
  return {
    path: only?.path ?? card.path,
    beforePath: only?.beforePath,
    label,
    title: only?.title,
    before,
    after,
    crumbs,
    name: crumbs.at(-1)!,
    kind: before === undefined ? 'added' : after === undefined ? 'removed' : 'edited',
    key: card.nodeId + card.path,
  };
}

function record(value: unknown): value is Record<string, TransitionProtocolValue> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Pair list entries by position only when that describes the edit. Otherwise keep the list whole. */
function sameEntries(before: TransitionProtocolValue[], after: TransitionProtocolValue[]) {
  return after.slice(0, before.length).every((next, index) => {
    const previous = before[index];
    if (record(previous) && record(next) && (previous.name ?? next.name) !== undefined)
      return previous.name === next.name;
    return before.length === after.length || composeValuesEqual(previous, next);
  });
}

/** Show the values that changed inside a list or mapping, not two copies of the whole field. */
function changedParts(field: Field): Field[] {
  const { before, after } = field;
  const part = (key: string, previous: Field['before'], next: Field['after']) =>
    composeValuesEqual(previous, next)
      ? []
      : changedParts({
          ...field,
          path: `${field.path}/${key}`,
          beforePath: field.beforePath === undefined ? undefined : `${field.beforePath}/${key}`,
          label: field.label ? `${field.label}/${key}` : key,
          before: previous,
          after: next,
        });
  if (Array.isArray(before) && Array.isArray(after)) {
    // Added and removed entries already read well as a list. Open it only for an edited entry.
    const edited = before.some((item, index) => {
      const next = after[index];
      return record(item) && record(next) && !composeValuesEqual(item, next);
    });
    if (!edited || !sameEntries(before, after)) return [field];
    const longer = before.length > after.length ? before : after;
    return longer.flatMap((_, index) => part(`[${index}]`, before[index], after[index]));
  }
  if (record(before) && record(after) && Object.keys(before).length && Object.keys(after).length)
    return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap((key) =>
      part(composePathSegment(key), before[key], after[key])
    );
  return [field];
}

const noChanges = (): Record<ChangeKind, number> => ({
  added: 0,
  edited: 0,
  moved: 0,
  renamed: 0,
  removed: 0,
});

/** The new place of an item is its own row. What changed inside it follows as usual. */
function movedField(card: WorkspaceAuthoringCard) {
  if (!isMoved(card)) return [];
  const semantic = (path: string) => authoringSemanticPath(path) ?? path;
  const [field] = replyFields([{ ...card, before: undefined }]);
  const label = semantic(card.afterPath);
  const { kind, before, after } = moveChange({ from: semantic(card.beforePath), to: label });
  return [
    {
      path: card.afterPath,
      beforePath: card.beforePath,
      label,
      title: field?.path === card.path ? field.title : undefined,
      before,
      after,
      moved: kind,
    },
  ];
}

export function proposalChanges(cards: WorkspaceAuthoringCard[]) {
  const counts = noChanges();
  const groups = new Map<string, ChangeGroup>();
  const fields: (Field & { moved?: 'moved' | 'renamed' })[] = [
    ...cards.flatMap(movedField),
    ...replyFields(
      cards.filter((card) => !isMoved(card) || !composeValuesEqual(card.before, card.after))
    ).flatMap(changedParts),
  ];
  const categories = new Map<string, { name: string; fields: number; cases: Set<string> }>();
  const rows: ProposalChange[] = [];
  fields.forEach(({ moved, ...field }, index) => {
    const { label, path, title, before, after } = field;
    const kind =
      moved ?? (before === undefined ? 'added' : after === undefined ? 'removed' : 'edited');
    counts[kind]++;
    const parts = pathSteps(label);
    const parent = parts.slice(0, -1).join('/');
    // Distinct storage paths can have identical display labels.
    const key = JSON.stringify([path.slice(0, path.lastIndexOf('/') + 1), parent, title]);
    const group: ChangeGroup = groups.get(key) ?? {
      key,
      path: parent,
      title,
      counts: noChanges(),
      rows: [],
    };
    group.counts[kind]++;
    const row = {
      ...field,
      key: index + '-' + path,
      kind,
      name: displayName(parts.at(-1) ?? ''),
      crumbs: changeCrumbs(label, title),
    } satisfies ProposalChange;
    group.rows.push(row);
    rows.push(row);
    // Only the candidate envelope is structural. Preserve unknown categories
    // and count a case once even when it has multiple changed fields.
    if (parts.length > 1 && parts[0] === 'candidate') parts.shift();
    const category = parts[0] || 'Document';
    const current = categories.get(category) ?? {
      name: displayName(category),
      fields: 0,
      cases: new Set<string>(),
    };
    current.fields++;
    if ((category === 'evals' || category === 'evaluations') && parts.length >= 3 && parts[1])
      current.cases.add(parts[1]);
    categories.set(category, current);
    groups.set(key, group);
  });
  return {
    counts,
    total: fields.length,
    groups: [...groups.values()],
    rows,
    headline: changeHeadline(rows),
    categories: [...categories].map(([key, { name, fields, cases }]) => ({
      key,
      name,
      fields,
      cases: cases.size,
    })),
  };
}
export type ProposalChanges = ReturnType<typeof proposalChanges>;
