import { useCallback, useMemo } from 'react';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import type { WorkspaceChatRevisionReceipt } from '@/infrastructure/workspaceChatMessages';

/** Advance the chat composer over its own membership writes, even when the
 * inspected Draft stays pinned or the receipts arrive out of order. */
type ChatRevision<T> = {
  revision: T;
  acknowledge: (receipt?: WorkspaceChatRevisionReceipt) => void;
};
export function useWorkspaceChatRevision(
  scope: string,
  inspectedRevision: number
): ChatRevision<number>;
export function useWorkspaceChatRevision(
  scope: string,
  inspectedRevision: number | undefined
): ChatRevision<number | undefined>;
export function useWorkspaceChatRevision(scope: string, inspectedRevision: number | undefined) {
  const writes = useMemo(() => createStore(() => new Set<number>()), [scope]);
  const confirmed = useStore(writes);
  let revision = inspectedRevision;
  while (revision !== undefined && confirmed.has(revision)) revision++;

  const acknowledge = useCallback(
    (receipt?: WorkspaceChatRevisionReceipt) => {
      const previous = receipt?.previous_workspace_revision;
      // A replay may report today's revision, including changes from other writers.
      if (previous === undefined || receipt?.workspace_revision !== previous + 1) return;
      writes.setState(
        (known) => (known.has(previous) ? known : new Set(known).add(previous)),
        true
      );
    },
    [writes]
  );
  return { revision, acknowledge };
}
