import type { TransitionProtocolValue, WorkspaceAuthoringCard } from '@t3x-dev/api-client';
import { applySteps, pathOfPlace, pathsOfStep, relocationOfStep, type YValue } from '@t3x-dev/yops';
import { resolvePath } from '@t3x-dev/yops/paths';
import { composeValuesEqual } from './composeObjectChanges';
import type { DraftYOp } from './draftStructure';

export interface StagedManualCard {
  id: string;
  operation: DraftYOp;
  card: WorkspaceAuthoringCard;
  reason: string;
  createdAt: string;
  beforeDocument?: unknown;
}

export function applyDraftOpsToCurrent(current: unknown, operations: readonly DraftYOp[]): unknown {
  const result = applySteps(current ?? {}, operations);
  if (!result.ok) throw new Error(result.error.message);
  return result.document;
}

export function draftValueAt(current: unknown, path: string): unknown {
  return current === undefined ? undefined : resolvePath(current as YValue, path);
}

export function draftOpFocus(operation: DraftYOp): { path: string; afterPath?: string } {
  const relocated = relocationOfStep(operation);
  return relocated
    ? { path: pathOfPlace(relocated.from), afterPath: pathOfPlace(relocated.to) }
    : { path: pathsOfStep(operation)[0]! };
}

export function cardFromDraftOp(
  before: unknown,
  after: unknown,
  operation: DraftYOp
): WorkspaceAuthoringCard {
  const focus = draftOpFocus(operation);
  const beforeValue = draftValueAt(before, focus.path);
  const afterValue = draftValueAt(after, focus.afterPath ?? focus.path);
  return {
    nodeId: focus.afterPath ?? focus.path,
    path: focus.afterPath ?? focus.path,
    ...(focus.afterPath && focus.afterPath !== focus.path ? { beforePath: focus.path } : {}),
    ...(beforeValue !== undefined
      ? { before: beforeValue as WorkspaceAuthoringCard['before'] }
      : {}),
    ...(afterValue !== undefined ? { after: afterValue as WorkspaceAuthoringCard['after'] } : {}),
  };
}

function draftOpReason(op: DraftYOp) {
  return `${Object.keys(op)[0]} ${pathsOfStep(op)[0]}`.trim();
}

export function stageDraftOp(
  current: unknown,
  operation: DraftYOp,
  reason = draftOpReason(operation)
): { current: unknown; item: StagedManualCard } {
  const next = applyDraftOpsToCurrent(current, [operation]);
  return {
    current: next,
    item: {
      id: `staged-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      operation,
      beforeDocument: current,
      card: cardFromDraftOp(current, next, operation),
      reason,
      createdAt: new Date().toISOString(),
    },
  };
}

/** Keep browser-only edits, but never apply stale values over a changed branch silently. */
export function assertStagedEditsCurrent<T>(published: T, items: readonly StagedManualCard[]): T {
  let current: unknown = published;
  const equal = (left: unknown, right: unknown) =>
    composeValuesEqual(
      left as TransitionProtocolValue | undefined,
      right as TransitionProtocolValue | undefined
    );
  for (const item of items) {
    const path = item.card.beforePath ?? item.card.path;
    const canCompareField =
      ('set' in item.operation || 'remove' in item.operation) && !/\[\d+\]/.test(path);
    const unchanged = canCompareField
      ? equal(draftValueAt(current, path), item.card.before)
      : equal(current, item.beforeDocument);
    if (!unchanged)
      throw new Error(
        `The branch changed at ${path}. Your ungrouped edits are preserved; review them against the latest value before saving.`
      );
    current = applyDraftOpsToCurrent(current, [item.operation]);
  }
  return current as T;
}

export function stagedManualReason(items: readonly StagedManualCard[]) {
  if (items.length === 1) return items[0]!.reason;
  // Saving several edits together keeps every comment that was written.
  const comments = new Set(
    items.flatMap(({ reason }) => writtenReason({ channel: 'manual', reason }) ?? [])
  );
  return [...comments].join('\n').slice(0, 2000) || `Manual edits (${items.length})`;
}

/** The reason a person or model gave. Manual saves without one record an operation label. */
export function writtenReason(action: { channel: string; reason?: string }) {
  const generated =
    action.channel === 'manual' && /^(Manual edits \(\d+\)|[a-z_]+ \S+)$/.test(action.reason ?? '');
  return generated ? undefined : action.reason;
}
