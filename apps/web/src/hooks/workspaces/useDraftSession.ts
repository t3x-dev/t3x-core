import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DraftYOp } from '@/domain/workspaces/draftStructure';
import { readProjectFiles } from '@/domain/workspaces/projectFiles';
import { getWorkspaceYOpsRootKey } from '@/domain/workspaces/yopsPaths';
import { useBranchDraft } from './useBranchDraft';
import { useFollowBranch } from './useFollowBranch';

/** This person's draft on a branch, brought up to date before anything is written to it. */
export function useDraftSession(input: Parameters<typeof useBranchDraft>[0]) {
  const { workspace, draft, activity } = useBranchDraft(input);
  const { view, reconcile, publish, restore, loadLatest } = activity;
  const behind = view?.synchronization?.required === true;
  // Without edits there is nothing to choose, so the draft can follow the branch.
  const empty = behind && view.hasChanges === false;
  const followed = useRef(false);
  useEffect(() => {
    if (!empty || followed.current) return;
    followed.current = true;
    void reconcile();
  }, [empty, reconcile]);
  const document = view?.current;
  const files = useMemo(
    () => readProjectFiles(document, getWorkspaceYOpsRootKey(workspace.schemaBindings)),
    [document, workspace.schemaBindings]
  );
  const [writing, setWriting] = useState(0);
  const change = useCallback(
    async (operations: readonly DraftYOp[], reason: string) => {
      setWriting((count) => count + 1);
      try {
        const saved = await publish({
          request_id: crypto.randomUUID(),
          operations: files.toDraft(operations),
          reason,
        });
        return saved.compositionRevision;
      } finally {
        setWriting((count) => count - 1);
      }
    },
    [files, publish]
  );
  const { prepareReconciliation, decideReconciliation, reconciliationPreview } = activity;
  const [discarding, setDiscarding] = useState<'asked' | 'sent' | 'failed'>();
  /** Takes every change of content out of the draft again. */
  const discard = useCallback(async () => {
    setDiscarding('asked');
    if (!(await prepareReconciliation('reset_content'))) setDiscarding('failed');
  }, [prepareReconciliation]);
  useEffect(() => {
    if (discarding !== 'asked' || !reconciliationPreview) return;
    setDiscarding('sent');
    void decideReconciliation('reset_content').then((done) =>
      setDiscarding(done ? undefined : 'failed')
    );
  }, [discarding, reconciliationPreview, decideReconciliation]);
  const adopt = useCallback(() => decideReconciliation('adopt'), [decideReconciliation]);
  const branch = useFollowBranch({
    activity,
    ready: behind && !empty && !writing && !discarding && !activity.awaitingPublishRefresh,
    adopt,
  });
  /** The draft catches up by itself. Otherwise somebody has to choose a value first. */
  const follow = behind && (empty || branch.following);
  const error =
    draft.error ??
    (document === undefined ? activity.error : null) ??
    (behind || discarding === 'failed' ? activity.reconciliationError : null);
  /** The draft shown here holds everything that was written to it. */
  const settled = !writing && !activity.awaitingPublishRefresh;
  return useMemo(
    () => ({
      workspace,
      view,
      files,
      change,
      discard,
      restore,
      reload: loadLatest,
      error,
      behind,
      follow,
      asks: branch.asks,
      settled,
    }),
    [
      workspace,
      view,
      files,
      change,
      discard,
      restore,
      loadLatest,
      error,
      behind,
      follow,
      branch.asks,
      settled,
    ]
  );
}

export type DraftSession = ReturnType<typeof useDraftSession>;
