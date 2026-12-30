import type { TransitionProtocolValue, WorkspaceMove } from '@t3x-dev/api-client';
import { placeMoves } from '@/domain/changes/moves';
import { composeValuesEqual } from './composeObjectChanges';
import {
  DRAFT_YOP_NAMES,
  type DraftStructureNode,
  draftPathSegment,
  isSemanticEnvelope,
  versionsByShownPath,
  walkDraftStructure,
} from './draftStructure';

export interface ReviewComparisonRow {
  node: DraftStructureNode;
  before?: DraftStructureNode;
  after?: DraftStructureNode;
  kind: 'added' | 'removed' | 'changed' | 'unchanged';
  /** The item itself was moved or renamed. Its own edits are separate rows. */
  move?: WorkspaceMove;
}

/** Align exact read-model paths, including semantic keys and recorded relations. */
export function reviewComparisonRows(before: unknown, after: unknown): ReviewComparisonRow[] {
  const walk = (value: unknown) => {
    const nodes = walkDraftStructure(value);
    if (isSemanticEnvelope(value)) {
      nodes.push(
        ...walkDraftStructure({ relations: value.content.relations }).map((node) => ({
          ...node,
          path: `content/${node.path}`,
          parentPath: node.parentPath ? `content/${node.parentPath}` : 'content',
        }))
      );
    }
    return nodes;
  };
  const previous = new Map(walk(before).map((node) => [node.path, node]));
  const next = new Map(walk(after).map((node) => [node.path, node]));
  const rows = [...new Set([...previous.keys(), ...next.keys()])].map(
    (path): ReviewComparisonRow => {
      const left = previous.get(path);
      const right = next.get(path);
      return {
        node: right ?? left!,
        before: left,
        after: right,
        kind: !left
          ? 'added'
          : !right
            ? 'removed'
            : composeValuesEqual(
                  left.value as TransitionProtocolValue,
                  right.value as TransitionProtocolValue
                )
              ? 'unchanged'
              : 'changed',
      };
    }
  );
  // Keep ancestors together when a new child was appended to an existing subtree.
  const children = new Map<string | null, ReviewComparisonRow[]>();
  const paths = new Set(rows.map((row) => row.node.path));
  for (const row of rows) {
    const parent =
      row.node.parentPath !== null && paths.has(row.node.parentPath) ? row.node.parentPath : null;
    children.set(parent, [...(children.get(parent) ?? []), row]);
  }
  const ordered: ReviewComparisonRow[] = [];
  const visit = (parent: string | null) => {
    for (const row of children.get(parent) ?? []) {
      ordered.push(row);
      visit(row.node.path);
    }
  };
  visit(null);
  return ordered;
}

/** Show the affected fields without counting a changed container again for each child.
 * Keep empty containers, type changes and reorder-only changes inspectable. */
export function reviewChangedFields(
  before: unknown,
  after: unknown,
  moves?: readonly WorkspaceMove[]
): ReviewComparisonRow[] {
  const versions = moves?.length ? versionsByShownPath(before, after) : null;
  const placed = placeMoves(versions?.before ?? before, versions ? moves : []);
  const rows = placed.moves.length
    ? reviewComparisonRows(placed.before, versions!.after)
    : reviewComparisonRows(before, after);
  const changed = rows.filter((row) => row.kind !== 'unchanged');
  const parents = new Set(changed.map((row) => row.node.parentPath));
  const moved = placed.moves.flatMap((move) => {
    const row = rows.find(({ node }) => node.path === move.to);
    return row ? [{ ...row, kind: 'changed' as const, move }] : [];
  });
  return [
    ...moved,
    ...changed.filter(
      (row) =>
        !parents.has(row.node.path) ||
        (row.before && row.after && row.before.kind !== row.after.kind)
    ),
  ];
}

/** A moved value that was also edited has two rows at one path. */
export const reviewRowId = ({ node, move }: ReviewComparisonRow) =>
  (move ? 'moved:' : '') + node.path;

/** Field evidence must address the exact read-model path in the fixed revision. */
export function operationsAtReviewPath(
  operations: readonly TransitionProtocolValue[],
  path: string
) {
  const matches = (target: TransitionProtocolValue | undefined) => {
    if (typeof target === 'string') return target === path;
    if (
      !Array.isArray(target) ||
      !target.every(
        (segment) =>
          typeof segment === 'string' ||
          (typeof segment === 'number' && Number.isSafeInteger(segment) && segment >= 0)
      )
    )
      return false;
    return (
      target
        .map((segment) =>
          typeof segment === 'number' ? `[${segment}]` : draftPathSegment(segment as string)
        )
        .join('/') === path
    );
  };
  return operations.filter((operation) => {
    if (!operation || typeof operation !== 'object' || Array.isArray(operation)) return false;
    if (typeof operation.op === 'string') return matches(operation.path);
    return Object.entries(operation).some(
      ([key, body]) =>
        DRAFT_YOP_NAMES.some((name) => name === key) &&
        body !== null &&
        typeof body === 'object' &&
        !Array.isArray(body) &&
        matches(body.path)
    );
  });
}
