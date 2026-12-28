import type { WorkspaceCommitChanges } from '@t3x-dev/api-client';
import { composeDraftChangeCards, composeDraftValueAtPath } from './composeDraftChanges';

/** History and card search must split the same action into the same selectable cards. */
export function commitCardGroups(data: WorkspaceCommitChanges) {
  return data.source === 'authoring'
    ? data.actions.map(({ action, cards, before, after, moves }) => ({
        id: action.actionId,
        title: action.reason || 'Committed content change',
        date: action.publishedAt,
        action,
        cards: composeDraftChangeCards(cards, before, after, moves),
      }))
    : [
        {
          id: data.commitDigest,
          title: 'Committed content differences',
          date: data.committedAt,
          action: undefined,
          cards: composeDraftChangeCards(data.netDiff, data.base, data.current),
        },
      ];
}

export function commitContentInspection(
  data: WorkspaceCommitChanges,
  group: ReturnType<typeof commitCardGroups>[number],
  index: number
) {
  const card = group.cards[index];
  return {
    id: `${group.id}:${index}`,
    commitDigest: data.commitDigest,
    kind: 'content' as const,
    card,
    current: composeDraftValueAtPath(data.current, card.afterPath ?? card.path),
    reason: group.title,
    timestamp: group.date,
    action: group.action,
  };
}
