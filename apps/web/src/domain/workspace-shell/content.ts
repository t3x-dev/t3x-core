import type { ChangeVersion, ComparisonTarget, FieldValue } from './changeComparison';

export type ContentVersion =
  | ChangeVersion
  | { kind: 'review'; id: string; revision: number }
  | { kind: 'working'; id: string; revision: number };

export type ContentValue =
  | FieldValue
  | readonly ContentValue[]
  | { readonly [key: string]: ContentValue };

export interface ContentTarget extends Omit<ComparisonTarget, 'from' | 'to'> {
  version: ContentVersion;
}

// A review and its source draft may have identical content, but different identities.
export function contentId({ project, branch, workspace, objectId, version }: ContentTarget) {
  return encodeURIComponent(
    JSON.stringify([
      'content',
      project,
      branch,
      workspace,
      objectId,
      version.kind,
      'id' in version ? version.id : null,
      'revision' in version ? version.revision : null,
    ])
  );
}

export interface ContentSnapshot extends ContentTarget {
  name: string;
  path: string;
  data: Readonly<Record<string, ContentValue>>;
  fields: Readonly<Record<string, { label: string; unit?: string }>>;
}
