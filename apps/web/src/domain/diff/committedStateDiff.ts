import type { WorkspaceMove } from '@t3x-dev/api-client';
import { yvalueToTrees } from '@t3x-dev/core';
import { placeMoves } from '@/domain/changes/moves';
import { type StateTreeContent, semanticContentToPlain } from '@/domain/project/stateViewModel';
import type { ApiCommit } from '@/types/api';
import { buildStructuredStateDiff } from './structuredStateDiff';

type Content = ApiCommit['content'];
type Relation = Content['relations'][number];

function relationKey(edge: Relation) {
  return JSON.stringify([edge.from_project, edge.from, edge.to_project, edge.to, edge.type]);
}

// The recorded direction, both project identities and the type matter.
// Match identical occurrences once and keep the order on each side.
function unmatched(edges: Relation[], other: Relation[], kind: 'added' | 'removed') {
  const remaining = new Map<string, number>();
  for (const edge of other) {
    const key = relationKey(edge);
    remaining.set(key, (remaining.get(key) ?? 0) + 1);
  }
  return edges.flatMap((edge, index) => {
    const key = relationKey(edge);
    const count = remaining.get(key) ?? 0;
    if (!count) return [{ kind, edge, id: kind + '-' + index }];
    remaining.set(key, count - 1);
    return [];
  });
}

/** The changes that remain once every moved item is at its new place. */
function besidesMoves(baseline: Content, head: Content, recorded: readonly WorkspaceMove[]) {
  const { before, moves } = placeMoves(semanticContentToPlain(baseline), recorded);
  if (!moves.length) return undefined;
  const isTree = (value: unknown) => !!value && typeof value === 'object' && !Array.isArray(value);
  const entries = Object.entries(before);
  const placed: StateTreeContent = {
    ...baseline,
    trees: yvalueToTrees(
      Object.fromEntries(entries.filter(([, value]) => isTree(value))) as Parameters<
        typeof yvalueToTrees
      >[0]
    ),
    rootValues: Object.fromEntries(entries.filter(([, value]) => !isTree(value))),
  };
  return {
    moves,
    changes: buildStructuredStateDiff({ baseline: placed, head, literalValues: true }),
  };
}

export function committedStateDiff(
  baseline: Content,
  head: Content,
  moves: readonly WorkspaceMove[] = []
) {
  const changes = buildStructuredStateDiff({ baseline, head, literalValues: true });
  const relations =
    Array.isArray(baseline.relations) && Array.isArray(head.relations)
      ? [
          ...unmatched(baseline.relations, head.relations, 'removed'),
          ...unmatched(head.relations, baseline.relations, 'added'),
        ]
      : null;
  return {
    changes,
    relations,
    moved: moves.length ? besidesMoves(baseline, head, moves) : undefined,
  };
}

export type CommittedStateDiff = ReturnType<typeof committedStateDiff>;
