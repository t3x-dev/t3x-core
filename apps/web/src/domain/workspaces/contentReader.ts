import {
  filterCollapsedStateRows,
  filterStateStructureRows,
  type StateFieldTreeRow,
  stateScalarLabel,
  stateValueType,
} from '@/domain/project/stateFieldTable';
import { draftStructureRows, isSemanticEnvelope } from './draftStructure';

export interface ContentRow extends StateFieldTreeRow {
  raw: unknown;
  ambiguous: boolean;
}

export function contentRows(value: unknown): ContentRow[] {
  if (value === undefined) return [];
  const semantic = isSemanticEnvelope(value);
  const nodes =
    value === null
      ? [
          {
            path: '',
            key: 'Document',
            kind: 'scalar',
            value: null,
            depth: 0,
            parentPath: null,
            childKeys: [],
            expandable: false,
          },
        ]
      : draftStructureRows(value);
  const counts = new Map<string, number>();
  for (const node of nodes) counts.set(node.path, (counts.get(node.path) ?? 0) + 1);
  return nodes.map((node, index) => {
    const ambiguous = counts.get(node.path)! > 1;
    const size = node.childKeys.length;
    const group = node.kind !== 'scalar';
    const unit = node.kind === 'sequence' ? 'item' : 'field';
    return {
      id: ambiguous ? 'duplicate:' + index + ':' + node.path : node.path,
      parentPath: node.parentPath === 'content/trees' ? null : node.parentPath,
      depth: Math.max(0, node.depth - (semantic ? 1 : 0)),
      path: node.path,
      key: node.key,
      raw: node.value,
      ambiguous,
      value: !group
        ? stateScalarLabel(node.value)
        : size
          ? size + ' ' + unit + (size === 1 ? '' : 's')
          : node.kind === 'sequence'
            ? 'Empty list'
            : 'Nothing inside',
      type: stateValueType(node.value),
      expandable: node.expandable && !ambiguous,
      issueCount: 0,
      sourceOp: '',
      status: 'unchanged',
      statusLabel: '',
    };
  });
}

export function visibleContentRows(rows: ContentRow[], query: string, folded: Set<string>) {
  return query.trim()
    ? filterStateStructureRows(rows, query)
    : filterCollapsedStateRows(rows, (row) => !folded.has(row.id));
}
