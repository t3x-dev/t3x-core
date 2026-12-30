import * as yaml from 'js-yaml';
import {
  type StateTreeContent,
  type StateTreeNode,
  semanticContentToPlain,
} from '@/domain/project/stateViewModel';
import type {
  SourceBundleItem,
  WorkspaceCandidate,
  WorkspaceYOpsDraftOperation,
} from '@/types/workspaces';

export type StructuredDiffKind = 'added' | 'modified' | 'removed';

export interface StructuredDiffChange {
  /** The position in a list, when the change is one added or removed item. */
  item?: number;
  children?: StructuredDiffChange[];
  structurePath?: string;
  afterValue: string;
  beforeValue: string;
  /** The stored values. Undefined means that side is absent. */
  values?: { before?: unknown; after?: unknown };
  evidence?: string;
  evidenceSource?: string;
  id: string;
  kind: StructuredDiffKind;
  op: string;
  path: string;
  reason: string;
  summary: string;
}

interface BuildStructuredStateDiffInput {
  baseline: StateTreeContent;
  head: StateTreeContent;
  includeEmptyArrayParent?: boolean;
  literalValues?: boolean;
  workspace?: WorkspaceCandidate | null;
}

interface RawChange {
  item?: number;
  structurePath?: string;
  afterValue: unknown;
  beforeValue: unknown;
  id: string;
  kind: StructuredDiffKind;
  path: string;
}

export function buildStructuredStateDiff(
  input: BuildStructuredStateDiffInput
): StructuredDiffChange[] {
  return rawChangesFor(input).map((change) =>
    enrichChange(change, input.workspace, input.literalValues ?? false)
  );
}

/** The timeline can search paths and describe changes without serializing every value. */
export function structuredChangeIndex(baseline: StateTreeContent, head: StateTreeContent) {
  return rawChangesFor({ baseline, head, literalValues: true }).map(
    ({ kind, path, structurePath, item, beforeValue, afterValue }) => ({
      kind,
      path: structurePath ?? path,
      before: beforeValue,
      after: afterValue,
      ...(item === undefined ? {} : { item }),
    })
  );
}

function rawChangesFor({
  baseline,
  head,
  includeEmptyArrayParent = false,
  literalValues = false,
}: BuildStructuredStateDiffInput): RawChange[] {
  const rawChanges: RawChange[] = [];
  // A root can switch between a mapping and a scalar. Compare the whole value
  // once in that case, including false, null and empty lists.
  const roots = new Set([
    ...Object.keys(baseline.rootValues ?? {}),
    ...Object.keys(head.rootValues ?? {}),
  ]);
  if (roots.size) {
    const before = semanticContentToPlain(baseline);
    const after = semanticContentToPlain(head);
    for (const path of [...roots].sort()) {
      const beforeValue = Object.hasOwn(before, path) ? before[path] : undefined;
      const afterValue = Object.hasOwn(after, path) ? after[path] : undefined;
      if (stableValue(beforeValue) === stableValue(afterValue)) continue;
      const kind =
        beforeValue === undefined ? 'added' : afterValue === undefined ? 'removed' : 'modified';
      rawChanges.push({ beforeValue, afterValue, path, kind, id: `${kind}:${path}` });
    }
  }
  const baselineNodes = flattenNodes((baseline.trees ?? []).filter((tree) => !roots.has(tree.key)));
  const headNodes = flattenNodes((head.trees ?? []).filter((tree) => !roots.has(tree.key)));
  const nodePaths = Array.from(new Set([...baselineNodes.keys(), ...headNodes.keys()])).sort();

  for (const nodePath of nodePaths) {
    const baselineNode = baselineNodes.get(nodePath);
    const headNode = headNodes.get(nodePath);

    if (!baselineNode || !headNode) {
      const node = headNode ?? baselineNode;
      const slotEntries = Object.entries(node?.slots ?? {});
      const kind: StructuredDiffKind = headNode ? 'added' : 'removed';
      if (slotEntries.length === 0 && !hasDescendant(nodePaths, nodePath)) {
        const nodeValue = literalValues ? {} : headNode ? 'Node created' : 'Node existed';
        rawChanges.push({
          afterValue: headNode ? nodeValue : undefined,
          beforeValue: baselineNode ? nodeValue : undefined,
          id: `${kind}:${nodePath}`,
          kind,
          path: nodePath,
        });
      }
      for (const [slotKey, value] of slotEntries) {
        rawChanges.push({
          afterValue: headNode ? value : undefined,
          beforeValue: baselineNode ? value : undefined,
          id: `${kind}:${nodePath}/${slotKey}`,
          kind,
          path: `${nodePath}/${slotKey}`,
        });
      }
      continue;
    }

    const baselineSlots = baselineNode.slots ?? {};
    const headSlots = headNode.slots ?? {};
    const slotKeys = Array.from(
      new Set([...Object.keys(baselineSlots), ...Object.keys(headSlots)])
    ).sort();

    for (const slotKey of slotKeys) {
      const beforeValue = baselineSlots[slotKey];
      const afterValue = headSlots[slotKey];
      const slotPath = `${nodePath}/${slotKey}`;
      if (stableValue(beforeValue) === stableValue(afterValue)) continue;

      const arrayChanges =
        includeEmptyArrayParent && Array.isArray(beforeValue) && beforeValue.length === 0
          ? null
          : buildArrayTailChanges(slotPath, beforeValue, afterValue);
      if (arrayChanges) {
        rawChanges.push(...arrayChanges);
        continue;
      }

      const kind: StructuredDiffKind =
        beforeValue === undefined ? 'added' : afterValue === undefined ? 'removed' : 'modified';
      rawChanges.push({
        afterValue,
        beforeValue,
        id: `${kind}:${slotPath}`,
        kind,
        path: slotPath,
      });
    }
  }

  return rawChanges;
}

function flattenNodes(trees: StateTreeNode[], prefix = ''): Map<string, StateTreeNode> {
  const nodes = new Map<string, StateTreeNode>();
  for (const node of trees) {
    const path = prefix ? `${prefix}/${node.key}` : node.key;
    nodes.set(path, node);
    for (const [childPath, child] of flattenNodes(node.children ?? [], path)) {
      nodes.set(childPath, child);
    }
  }
  return nodes;
}

function hasDescendant(paths: string[], path: string): boolean {
  return paths.some((candidate) => candidate.startsWith(`${path}/`));
}

function buildArrayTailChanges(
  path: string,
  beforeValue: unknown,
  afterValue: unknown
): RawChange[] | null {
  if (!Array.isArray(beforeValue) || !Array.isArray(afterValue)) return null;

  const sharedLength = Math.min(beforeValue.length, afterValue.length);
  const sharedPrefix = Array.from({ length: sharedLength }, (_, index) => index).every(
    (index) => stableValue(beforeValue[index]) === stableValue(afterValue[index])
  );
  if (!sharedPrefix || beforeValue.length === afterValue.length) return null;

  if (afterValue.length > beforeValue.length) {
    return afterValue.slice(beforeValue.length).map((value, index) => ({
      afterValue: value,
      beforeValue: undefined,
      id: `added:${path}/-:${String(index)}`,
      kind: 'added',
      path: `${path}/-`,
      structurePath: `${path}/${String(beforeValue.length + index)}`,
      item: beforeValue.length + index,
    }));
  }

  return beforeValue.slice(afterValue.length).map((value, index) => ({
    afterValue: undefined,
    beforeValue: value,
    id: `removed:${path}/${String(afterValue.length + index)}`,
    kind: 'removed',
    path: `${path}/${String(afterValue.length + index)}`,
    item: afterValue.length + index,
  }));
}

function enrichChange(
  change: RawChange,
  workspace: WorkspaceCandidate | null | undefined,
  literalValues: boolean
): StructuredDiffChange {
  const operation = findOperation(workspace?.yopsDraft.operations ?? [], change.path);
  const source = findSource(workspace?.sourceBundle ?? [], operation);
  const fieldLabel = humanizeField(change.path);
  return {
    ...(change.structurePath ? { structurePath: change.structurePath } : {}),
    ...(change.kind === 'modified'
      ? {
          children: buildChildChanges(change).map((child) =>
            enrichChange(child, workspace, literalValues)
          ),
        }
      : {}),
    afterValue: formatChangeValue(change.afterValue, literalValues),
    beforeValue: formatChangeValue(change.beforeValue, literalValues),
    ...(literalValues && change.item !== undefined ? { item: change.item } : {}),
    ...(literalValues ? { values: { before: change.beforeValue, after: change.afterValue } } : {}),
    evidence: source ? sourceExcerpt(source) : undefined,
    evidenceSource: source?.title,
    id: change.id,
    kind: change.kind,
    op: operation?.op.toUpperCase() ?? defaultOp(change.kind),
    path: change.path,
    reason: operation?.reason?.trim() || fallbackReason(change.kind, fieldLabel),
    summary: summaryFor(change.kind, fieldLabel),
  };
}

function buildChildChanges(change: RawChange): RawChange[] {
  const before = change.beforeValue;
  const after = change.afterValue;
  const beforeEntries = new Map(before && typeof before === 'object' ? Object.entries(before) : []);
  const afterEntries = new Map(after && typeof after === 'object' ? Object.entries(after) : []);
  return Array.from(new Set([...beforeEntries.keys(), ...afterEntries.keys()])).flatMap((key) => {
    const beforeValue = beforeEntries.get(key);
    const afterValue = afterEntries.get(key);
    if (stableValue(beforeValue) === stableValue(afterValue)) return [];
    const kind = !beforeEntries.has(key)
      ? 'added'
      : !afterEntries.has(key)
        ? 'removed'
        : 'modified';
    const path = `${change.structurePath ?? change.path}/${key}`;
    return [{ beforeValue, afterValue, kind, path, id: `${kind}:${path}` }];
  });
}

function findOperation(
  operations: WorkspaceYOpsDraftOperation[],
  changePath: string
): WorkspaceYOpsDraftOperation | undefined {
  const normalizedChange = normalizePath(changePath);
  return operations.find((operation) => {
    const normalizedOperation = normalizePath(operation.path).replace(/\/-$/, '');
    return (
      normalizedChange === normalizedOperation ||
      normalizedChange.replace(/\/-$/, '') === normalizedOperation ||
      normalizedChange.startsWith(`${normalizedOperation}/`)
    );
  });
}

function findSource(
  sources: SourceBundleItem[],
  operation: WorkspaceYOpsDraftOperation | undefined
): SourceBundleItem | undefined {
  const sourceRefs = operation?.sourceRefs ?? [];
  return sources.find((source) => sourceRefs.includes(source.id));
}

function sourceExcerpt(source: SourceBundleItem): string | undefined {
  const userTurn = source.previewTurns?.find((turn) => turn.role === 'user');
  const previewTurn = userTurn ?? source.previewTurns?.at(-1);
  return previewTurn?.content ?? source.previewText ?? source.description;
}

function normalizePath(path: string): string {
  return path
    .trim()
    .replace(/^\/+/, '')
    .replace(/\.+/g, '/')
    .replace(/\/{2,}/g, '/')
    .replace(/\/$/, '');
}

function humanizeField(path: string): string {
  const key = path.split('/').filter(Boolean).at(-1) ?? 'field';
  const parent = path.split('/').filter(Boolean).at(-2);
  if (key === '-') return parent === 'acceptance' ? 'acceptance criterion' : 'list item';
  if (key === 'problem') return 'problem statement';
  if (key === 'audience') return 'target audience';
  if (key === 'outcome') return 'desired outcome';
  if (key === 'title' && path.includes('/requirements/')) return 'requirement title';
  return key.replace(/[_-]+/g, ' ');
}

function summaryFor(kind: StructuredDiffKind, fieldLabel: string): string {
  if (kind === 'added') return `Added ${fieldLabel}`;
  if (kind === 'removed') return `Removed ${fieldLabel}`;
  return `Updated ${fieldLabel}`;
}

function fallbackReason(kind: StructuredDiffKind, fieldLabel: string): string {
  if (kind === 'added') return `This commit introduces the ${fieldLabel}.`;
  if (kind === 'removed') return `This commit removes the ${fieldLabel}.`;
  return `This commit updates the ${fieldLabel} from its parent value.`;
}

function defaultOp(kind: StructuredDiffKind): string {
  if (kind === 'added') return 'ADD';
  if (kind === 'removed') return 'REMOVE';
  return 'SET';
}

export function formatChangeValue(value: unknown, literalValues = true): string {
  if (value === undefined) return 'No value recorded';
  if (typeof value === 'string') return literalValues ? JSON.stringify(value) : value || 'Empty';
  return yaml.dump(value, { lineWidth: -1, noRefs: true, sortKeys: true }).trimEnd();
}

function stableValue(value: unknown): string {
  if (value === undefined) return 'undefined:';
  return `${typeof value}:${yaml.dump(value, { lineWidth: -1, noRefs: true, sortKeys: true })}`;
}
