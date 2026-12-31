import type {
  TransitionProtocolValue,
  WorkspaceAuthoringAction,
  WorkspaceAuthoringCard,
} from '@t3x-dev/api-client';
import type { WorkspaceYOpsDraftOperation } from '@/types/workspaces';
import {
  type ComposeObjectCard,
  composeObjectChangeCards,
} from './workspaces/composeObjectChanges';
export interface ComposeActivityMeta {
  eventId: string;
  actionId?: string;
  actor?: string;
  channel?: WorkspaceAuthoringAction['channel'];
  timestamp?: string;
  comparison: 'event' | 'draft';
  editRequest?: number;
  operationIndex?: number;
}
export interface ComposeActivitySelection {
  operation: WorkspaceYOpsDraftOperation;
  meta: ComposeActivityMeta;
}

/** One published action is one P. Ungrouped manual cards stay in the Latest tray. */
export function groupComposeActivity(actions: readonly WorkspaceAuthoringAction[]) {
  const ordered = [...new Map(actions.map((a) => [a.actionId, a])).values()].sort(
    (a, b) => a.sequence - b.sequence
  );
  return ordered
    .map((action) => ({
      id: action.actionId,
      actions: [action],
      startedAt: action.publishedAt,
      endedAt: action.publishedAt,
      idleBeforeMs: 0,
    }))
    .reverse();
}

export function expandComposeActivityCards(cards: readonly WorkspaceAuthoringCard[]) {
  return composeObjectChangeCards(cards).flatMap((card) =>
    card.objectChange || card.sourceCards ? [card] : expandComposeActivityCard(card)
  );
}

function expandComposeActivityCard(card: WorkspaceAuthoringCard): WorkspaceAuthoringCard[] {
  if (JSON.stringify(card.before) === JSON.stringify(card.after)) return [];
  if (
    (Array.isArray(card.before) || card.before === undefined) &&
    (Array.isArray(card.after) || card.after === undefined)
  ) {
    const beforeByKey = keyedValues(card.before ?? []);
    const afterByKey = keyedValues(card.after ?? []);
    if (beforeByKey && afterByKey) {
      const keys = [...new Set([...beforeByKey.keys(), ...afterByKey.keys()])];
      return keys.flatMap((key) =>
        expandComposeActivityCard({
          ...card,
          path: `${card.path}/[key=${key}]`,
          before: beforeByKey.get(key),
          after: afterByKey.get(key),
        })
      );
    }
  }
  const before = recordValue(card.before);
  const after = recordValue(card.after);
  // Bootstrap stores the whole content envelope in one operation. Present its
  // nodes individually without changing the persisted action or lineage identity.
  if (card.path === 'content' && (!before || !after)) {
    const value = before ?? after;
    if (
      value &&
      Array.isArray(value.trees) &&
      Object.keys(value).every((key) => key === 'trees' || key === 'relations') &&
      (!Array.isArray(value.relations) || value.relations.length === 0)
    ) {
      const nodes = expandComposeActivityCard({
        ...card,
        path: `${card.path}/trees`,
        before: before?.trees as TransitionProtocolValue | undefined,
        after: after?.trees as TransitionProtocolValue | undefined,
      });
      if (nodes.length) return nodes;
    }
  }
  const addedOrRemoved = !before || !after ? (before ?? after) : null;
  if (
    addedOrRemoved &&
    Array.isArray(addedOrRemoved.children) &&
    addedOrRemoved.children.length > 0 &&
    Object.keys(addedOrRemoved).every((key) => ['key', 'slots', 'children'].includes(key))
  ) {
    // A container can have its own slots as well as children. Neither may hide
    // the other when the entire subtree is introduced in a single operation.
    const slots = Object.keys(recordValue(addedOrRemoved.slots) ?? {}).map((key) => ({
      ...card,
      path: `${card.path}/slots/${key}`,
      before: recordValue(before?.slots)?.[key] as TransitionProtocolValue | undefined,
      after: recordValue(after?.slots)?.[key] as TransitionProtocolValue | undefined,
    }));
    return [
      ...slots,
      ...expandComposeActivityCard({
        ...card,
        path: `${card.path}/children`,
        before: before?.children as TransitionProtocolValue | undefined,
        after: after?.children as TransitionProtocolValue | undefined,
      }),
    ];
  }
  if (before && after && Array.isArray(before.children) && Array.isArray(after.children)) {
    const beforeRest = { ...before, children: undefined };
    const afterRest = { ...after, children: undefined };
    if (JSON.stringify(beforeRest) === JSON.stringify(afterRest)) {
      return expandComposeActivityCard({
        ...card,
        path: `${card.path}/children`,
        before: before.children,
        after: after.children,
      });
    }
  }
  return [card];
}

function recordValue(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function keyedValues(values: readonly TransitionProtocolValue[]) {
  const entries = values.flatMap((value) => {
    const item = recordValue(value);
    return item && typeof item.key === 'string' ? [[item.key, value] as const] : [];
  });
  return entries.length === values.length
    ? new Map<string, TransitionProtocolValue>(entries)
    : null;
}

export function activityOperation(
  card: WorkspaceAuthoringCard,
  reason?: string
): WorkspaceYOpsDraftOperation {
  return {
    id: card.nodeId,
    path: card.path,
    op: card.after === undefined ? 'unset' : 'set',
    beforeValue: card.before,
    afterValue: card.after,
    objectChange: (card as ComposeObjectCard).objectChange,
    sourceCards: (card as ComposeObjectCard).sourceCards,
    reason,
    summary: reason ?? `Change ${card.path}`,
  };
}
export const activityChannelLabel = (channel?: WorkspaceAuthoringAction['channel']) =>
  channel ? { manual: 'Manual', mcp: 'MCP', assistant: 'AI', import: 'Import' }[channel] : 'Draft';
