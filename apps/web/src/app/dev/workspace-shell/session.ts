import type { ContentSnapshot } from '@/domain/workspace-shell/content';
import {
  baseline,
  cleanCopy,
  comparison,
  draft,
  type LocalSnapshot,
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
export interface Step {
  kind: 'start' | 'sample' | 'edit';
  saved: SavedSnapshot;
  work: WorkingSnapshot;
  cumulative: Changes;
  pending?: Changes;
  fields: string[];
}

// Newest first. Each step keeps the exact subjects used by its links.
export type Session = [Step, ...Step[]];
export const initialSession: Session = [
  {
    kind: 'start',
    saved: savedDraft,
    work: localCopy,
    cumulative: draft,
    pending: local,
    fields: [],
  },
];
export const exampleUpdate: Session = [
  { kind: 'sample', saved: nextDraft, work: cleanCopy, cumulative: updated, fields: [] },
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

export function nextStep(
  session: Session,
  saved: SavedSnapshot,
  data: ContentSnapshot['data'],
  fields: string[]
): Step {
  const work: LocalSnapshot = {
    ...saved,
    version: { kind: 'local', id: 'L' + (session.length + 1) },
    data,
  };
  const pending = comparison(saved, work);
  const hasLocal = pending.result.changes.length > 0;
  return {
    kind: 'edit',
    saved,
    cumulative: comparison(baseline, saved),
    work: hasLocal
      ? work
      : {
          ...saved,
          version: { kind: 'working', id: work.version.id, revision: saved.version.revision },
        },
    pending: hasLocal ? pending : undefined,
    fields,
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
    nextStep(
      session,
      current.saved,
      data,
      changed.map((field) => field.key)
    ),
    ...session,
  ];
}
