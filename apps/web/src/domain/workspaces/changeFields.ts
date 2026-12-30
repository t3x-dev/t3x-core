export type FieldChangeKind = 'added' | 'changed' | 'removed';

export interface FieldChange {
  name: string;
  before: unknown;
  after: unknown;
  kind: FieldChangeKind;
}

export interface FieldChangeGroup {
  id: string;
  label: string;
  breadcrumb: string | null;
  kind: FieldChangeKind;
  fields: FieldChange[];
}

export function fieldChangeCount(groups: readonly FieldChangeGroup[]): number {
  return groups.reduce((total, group) => total + group.fields.length, 0);
}
