import { type RefObject, useEffect, useRef } from 'react';
import type { PullRequestChange } from '@/domain/project/pullRequestChanges';
import type { MergeChoice } from '@/domain/project/pullRequestMergeReview';
import { isPlainKey } from '@/utils/plainKey';

const unanswered = ({ decision }: PullRequestChange) =>
  decision === 'open' || decision === 'included';

const rowsIn = (list: HTMLElement) => [...list.querySelectorAll<HTMLElement>('[data-change-id]')];

/**
 * A approves the change that has the focus, K keeps the target branch, and the arrows move.
 * With no change in focus, A and K only go to the first one that waits, so nobody decides
 * a change that is not marked on the screen.
 */
export function useDecisionKeys(
  list: RefObject<HTMLElement | null>,
  changes: readonly PullRequestChange[],
  decide?: (id: string, choice: MergeChoice) => void
) {
  const latest = useRef({ changes, decide });
  latest.current = { changes, decide };
  const enabled = !!decide;
  useEffect(() => {
    if (!enabled) return;
    function onKey(event: KeyboardEvent) {
      if (!list.current || !isPlainKey(event)) return;
      const key = event.key.toLowerCase();
      const step = key === 'arrowdown' ? 1 : key === 'arrowup' ? -1 : 0;
      const choice = key === 'a' ? 'source' : key === 'k' ? 'target' : undefined;
      if (!step && !choice) return;
      const { changes: all, decide: answer } = latest.current;
      const rows = rowsIn(list.current);
      const at = rows.findIndex((row) => row.contains(document.activeElement));
      const go = (index: number) => {
        const button = rows[index]?.querySelector<HTMLElement>('button[aria-expanded]');
        button?.focus({ preventScroll: true });
        rows[index]?.scrollIntoView?.({ block: 'nearest' });
      };
      if (at < 0) {
        // The arrows scroll the page until a change has the focus.
        if (step || (document.activeElement && document.activeElement !== document.body)) return;
        event.preventDefault();
        go(Math.max(0, all.findIndex(unanswered)));
        return;
      }
      event.preventDefault();
      if (step) {
        go(Math.min(rows.length - 1, Math.max(0, at + step)));
        return;
      }
      // Holding the key must not answer the changes that follow.
      if (event.repeat || !choice) return;
      const change = all[at];
      if (!change || !answer) return;
      const active = choice === 'source' ? 'approved' : 'kept';
      if (change.decision !== active) answer(change.id, choice);
      const after = all.findIndex((other, index) => index > at && unanswered(other));
      const next = after < 0 ? all.findIndex((other, i) => i !== at && unanswered(other)) : after;
      if (next >= 0) go(next);
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [enabled, list]);
}
