import type { WorkspaceAuthoringCard } from '@t3x-dev/api-client';
import { replyFields } from './chatReferences';

type Field = ReturnType<typeof replyFields>[number];
export type ChangeKind = 'added' | 'edited' | 'removed';
export type ProposalChange = Field & { name: string; kind: ChangeKind; key: string };
export interface ChangeGroup {
  key: string;
  path: string;
  title?: string;
  counts: Record<ChangeKind, number>;
  rows: ProposalChange[];
}

// Presentation names are not addresses. The original path stays with every row.
function fieldName(label: string) {
  if (!label) return 'Document';
  if (!/^[a-z][a-z0-9_-]*$/.test(label)) return label;
  return label.charAt(0).toUpperCase() + label.slice(1).replace(/[_-]/g, ' ');
}

export function proposalChanges(cards: WorkspaceAuthoringCard[]) {
  const counts = { added: 0, edited: 0, removed: 0 };
  const groups = new Map<string, ChangeGroup>();
  const fields = replyFields(cards);
  const categories = new Map<string, { name: string; fields: number; cases: Set<string> }>();
  const summary: ProposalChange[] = [];
  fields.forEach((field, index) => {
    const { label, path, title, before, after } = field;
    const kind = before === undefined ? 'added' : after === undefined ? 'removed' : 'edited';
    counts[kind]++;
    const split = label.lastIndexOf('/');
    const parent = split < 0 ? '' : label.slice(0, split);
    // Distinct storage paths can have identical display labels.
    const key = JSON.stringify([path.slice(0, path.lastIndexOf('/') + 1), parent, title]);
    const group: ChangeGroup = groups.get(key) ?? {
      key,
      path: parent,
      title,
      counts: { added: 0, edited: 0, removed: 0 },
      rows: [],
    };
    group.counts[kind]++;
    const row = {
      ...field,
      key: index + '-' + path,
      kind,
      name: fieldName(label.slice(split + 1)),
    } satisfies ProposalChange;
    group.rows.push(row);
    if (fields.length <= 3) summary.push(row);
    // Only the candidate envelope is structural. Preserve unknown categories
    // and count a case once even when it has multiple changed fields.
    const parts = label.split('/');
    if (parts.length > 1 && parts[0] === 'candidate') parts.shift();
    const category = parts[0] || 'Document';
    const current = categories.get(category) ?? {
      name: fieldName(category),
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
    summary,
    categories: [...categories].map(([key, { name, fields, cases }]) => ({
      key,
      name,
      fields,
      cases: cases.size,
    })),
  };
}
export type ProposalChanges = ReturnType<typeof proposalChanges>;
