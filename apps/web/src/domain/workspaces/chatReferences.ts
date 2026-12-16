import type {
  WorkspaceAuthoringAction,
  WorkspaceAuthoringCard,
  WorkspaceGenerationPreview,
} from '@t3x-dev/api-client';
import { activityValue, expandComposeActivityCards } from '@/domain/composeActivity';
import { authoringSemanticPath } from './authoringReview';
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

export function replyRows(cards: WorkspaceAuthoringCard[]) {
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
      const path = change.key
        ? [card.path, change.scope === 'slot' ? 'slots' : '', change.key].filter(Boolean).join('/')
        : card.path;
      return {
        path,
        label: authoringSemanticPath(path) ?? path,
        title,
        before: change.before === undefined ? undefined : activityValue(change.before),
        after: change.after === undefined ? undefined : activityValue(change.after),
      };
    });
  });
}
