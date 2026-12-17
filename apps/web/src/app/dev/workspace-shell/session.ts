import { comparisonId } from '@/domain/workspace-shell/changeComparison';
import type { ContentSnapshot } from '@/domain/workspace-shell/content';
import {
  baseline,
  cleanCopy,
  comparison,
  draft,
  type LocalSnapshot,
  lastSave,
  local,
  localCopy,
  nextDraft,
  type SavedSnapshot,
  savedDraft,
  updated,
} from './network';

export type WorkingSnapshot =
  | LocalSnapshot
  | (ContentSnapshot & { version: { kind: 'working'; id: string; revision: number } });
type Changes = ReturnType<typeof comparison>;
interface Copies {
  saved: SavedSnapshot;
  work: WorkingSnapshot;
  cumulative: Changes;
  pending?: Changes;
}
export type SaveStep = Copies & { kind: 'save' | 'sample'; delta: Changes };
export type ReviewCopy = ContentSnapshot & {
  version: { kind: 'review'; id: string; revision: number };
};
export type ReviewStep = Copies & { kind: 'prepared' | 'confirmed'; snapshot: ReviewCopy };

export function changedValues({ result }: Changes) {
  return result.changes.map(({ label, after, unit }) =>
    [label, after, unit].filter((value) => value !== undefined).join(' ')
  );
}

export type Step =
  | SaveStep
  | ReviewStep
  | (Copies & { kind: 'discard'; discarded: Changes })
  | (Copies & { kind: 'edit'; fields: string[] })
  | (Copies & { kind: 'start' });

// Newest first. Each step keeps the exact subjects used by its links.
export type Session = [Step, ...Step[]];
export const initialSession: Session = [
  {
    kind: 'start',
    saved: savedDraft,
    work: localCopy,
    cumulative: draft,
    pending: local,
  },
];
export const exampleUpdate: Session = [
  { kind: 'sample', saved: nextDraft, work: cleanCopy, cumulative: updated, delta: lastSave },
  ...initialSession,
];

export const editableKeys = ['timeoutSeconds', 'maxRetries', 'retryDelayMs'] as const;
export type EditableKey = (typeof editableKeys)[number];
export type Edits = Partial<Record<EditableKey, string>>;

export function inspectEdits({ work }: Step, edits: Edits) {
  const fields = editableKeys.map((key) => {
    const input = edits[key] ?? String(work.data[key]);
    const value = Number(input);
    const error = !/^\d+$/.test(input.trim())
      ? '请输入非负整数。'
      : Number.isSafeInteger(value)
        ? undefined
        : '数值过大，请缩小后再试。';
    return { key, input, value, error, changed: !!error || value !== work.data[key] };
  });
  return {
    fields,
    dirty: fields.some((field) => field.changed),
    invalid: fields.some((field) => !!field.error),
  };
}

function nextCopies(session: Session, saved: SavedSnapshot, data: ContentSnapshot['data']): Copies {
  const work: LocalSnapshot = {
    ...saved,
    version: {
      kind: 'local',
      id: 'L' + (session.filter((step) => !('snapshot' in step)).length + 1),
    },
    data,
  };
  const pending = comparison(saved, work);
  const hasLocal = pending.result.changes.length > 0;
  return {
    saved,
    cumulative: comparison(baseline, saved),
    work: hasLocal
      ? work
      : {
          ...saved,
          version: { kind: 'working', id: work.version.id, revision: saved.version.revision },
        },
    pending: hasLocal ? pending : undefined,
  };
}

export function applyInput(session: Session, edits: Edits): Session {
  const current = session[0];
  const { fields, dirty, invalid } = inspectEdits(current, edits);
  if (!dirty || invalid) return session;
  const data = { ...current.work.data };
  const changed = fields.filter((field) => field.changed);
  for (const field of changed) data[field.key] = field.value;
  return [
    {
      ...nextCopies(session, current.saved, data),
      kind: 'edit',
      fields: changed.map((field) => field.key),
    },
    ...session,
  ];
}

// This fixture has a synchronous, in-memory result. Real revisions can only come
// from the server. A selection is valid for one exact draft-to-copy range.
export function saveSelected(session: Session, basis: string, keys: readonly string[]): Session {
  const { pending, saved, work } = session[0];
  if (!pending || comparisonId(pending) !== basis || !keys.length) return session;
  const selected = pending.result.changes.filter((field) => keys.includes(field.key));
  if (selected.length !== keys.length) return session;
  const data = { ...saved.data };
  for (const field of selected) data[field.key] = work.data[field.key];
  const next: SavedSnapshot = {
    ...saved,
    version: { kind: 'draft', revision: saved.version.revision + 1 },
    data,
  };
  return [
    { ...nextCopies(session, next, work.data), kind: 'save', delta: comparison(saved, next) },
    ...session,
  ];
}

export function discardLocal(session: Session, basis: string): Session {
  const { pending, saved } = session[0];
  if (!pending || comparisonId(pending) !== basis) return session;
  return [
    { ...nextCopies(session, saved, saved.data), kind: 'discard', discarded: pending },
    ...session,
  ];
}
