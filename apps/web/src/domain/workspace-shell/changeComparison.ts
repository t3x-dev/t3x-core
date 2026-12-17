export type ChangeVersion =
  | { kind: 'commit'; id: string }
  | { kind: 'draft'; revision: number }
  | { kind: 'local'; id: string };

export interface ComparisonTarget {
  project: string;
  branch: string;
  workspace: string;
  objectId: string;
  from: ChangeVersion;
  to: ChangeVersion;
}

// Field absence is different from a present null or an empty string.
export type FieldValue = string | number | boolean | null;

export interface FieldChange {
  key: string;
  label: string;
  unit?: string;
  before?: FieldValue;
  after?: FieldValue;
}

export interface ChangeComparison extends ComparisonTarget {
  name: string;
  path: string;
  result:
    | { status: 'loading' }
    | { status: 'unavailable'; missing: 'from' | 'to' }
    | { status: 'ready'; changes: readonly FieldChange[] };
}

function versionKey(version: ChangeVersion) {
  return [version.kind, version.kind === 'draft' ? version.revision : version.id];
}

// Endpoint order matters. Labels, field values and the entry point do not.
export function comparisonId(target: ComparisonTarget) {
  return encodeURIComponent(
    JSON.stringify([
      'changes',
      target.project,
      target.branch,
      target.workspace,
      target.objectId,
      versionKey(target.from),
      versionKey(target.to),
    ])
  );
}
