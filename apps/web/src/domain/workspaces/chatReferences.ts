import type {
  WorkspaceAuthoringAction,
  WorkspaceAuthoringCard,
  WorkspaceGenerationPreview,
} from '@t3x-dev/api-client';
import { activityValue, expandComposeActivityCards } from '@/domain/composeActivity';
import { authoringSemanticPath } from './authoringSemanticPath';
import { composeObjectFieldChanges, isComposeObject } from './composeObjectChanges';

export type ReplyTarget =
  | { kind: 'turn'; operationId?: string; transitionId?: string; actionId?: string }
  | { kind: 'candidate'; transitionId: string; preview: WorkspaceGenerationPreview }
  | { kind: 'snapshot'; snapshotId: string }
  | { kind: 'unavailable'; message: string };

export type ChatTarget =
  | ReplyTarget
  | { kind: 'field'; path: string }
  | { kind: 'changes' }
  | { kind: 'review'; snapshotId?: string };

export type OpenChatTarget = (target: ChatTarget, source: HTMLElement) => void;

export function turnTarget(action: WorkspaceAuthoringAction, operationId?: string): ReplyTarget {
  return {
    kind: 'turn',
    actionId: action.actionId,
    transitionId: action.generation?.transitionId,
    operationId,
  };
}

/** Local fragments are read-only. An arbitrary link can never supply an action or apply a proposal. */
export function chatReference(href: string, turn?: ReplyTarget): ChatTarget | undefined {
  if (!href.startsWith('#workspace-')) return;
  if (href === '#workspace-changes') return { kind: 'changes' };
  if (href === '#workspace-review') return { kind: 'review' };
  if (href === '#workspace-reply' && turn) return turn;
  try {
    const match = /^#workspace-(field|review)=(.+)$/.exec(href);
    if (match) {
      const id = decodeURIComponent(match[2]!);
      if (id.length <= 1000)
        return match[1] === 'field'
          ? { kind: 'field', path: id }
          : { kind: 'review', snapshotId: id };
    }
  } catch {
    // A malformed fragment is not a destination.
  }
  return { kind: 'unavailable', message: 'This message has no matching Workspace reference.' };
}

// Preserve value types for structured change lists. Text-only readers format them below.
export function replyFields(cards: WorkspaceAuthoringCard[]) {
  return expandComposeActivityCards(cards).flatMap((card) => {
    const value = card.after ?? card.before;
    const title =
      isComposeObject(value) && typeof value.slots.title === 'string'
        ? value.slots.title
        : undefined;
    const fields = composeObjectFieldChanges(card.before, card.after);
    const changes = fields.length
      ? fields
      : [{ key: '', before: card.before, after: card.after, scope: 'structure' }];
    return changes.map((change) => {
      const fieldPath = (root: string) =>
        change.key
          ? [root, change.scope === 'slot' ? 'slots' : '', change.key].filter(Boolean).join('/')
          : root;
      const path = fieldPath(card.path);
      return {
        path,
        beforePath:
          card.beforePath !== undefined && card.beforePath !== card.path
            ? fieldPath(card.beforePath)
            : undefined,
        label: authoringSemanticPath(path) ?? path,
        title,
        before: change.before,
        after: change.after,
      };
    });
  });
}

export function replyRows(cards: WorkspaceAuthoringCard[]) {
  return replyFields(cards).map(({ path, label, title, before, after }) => ({
    path,
    label,
    title,
    before: before === undefined ? undefined : activityValue(before),
    after: after === undefined ? undefined : activityValue(after),
  }));
}
