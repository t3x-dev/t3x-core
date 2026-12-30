'use client';

import type { WorkspaceAuthoringView } from '@t3x-dev/api-client';
import Link from 'next/link';
import { type ReactNode, useEffect, useMemo, useRef } from 'react';
import type { DraftYOp } from '@/domain/workspaces/draftStructure';
import { type ProjectFiles, readProjectFiles } from '@/domain/workspaces/projectFiles';
import { getWorkspaceYOpsRootKey } from '@/domain/workspaces/yopsPaths';
import { useBranchDraft } from '@/hooks/workspaces/useBranchDraft';
import type { WorkspaceCandidate } from '@/types/workspaces';
import styles from './AddFiles.module.css';

export type OpenDraftProps = {
  projectId: string;
  branch: string;
  head: string | null;
  workspaces: WorkspaceCandidate[];
  /** This person's draft on the branch. */
  draftHref: string;
};

export interface OpenedDraft {
  files: ProjectFiles;
  schema: WorkspaceAuthoringView['currentSchema'];
  /** Goes up with every change of the draft. */
  revision: number;
  /** Resolves with the revision that holds the change. */
  change: (operations: readonly DraftYOp[], reason: string) => Promise<number>;
}

/** Opens this person's draft and brings it up to date before anything is written to it. */
export function OpenDraft({
  draftHref,
  children,
  ...input
}: OpenDraftProps & { children: (draft: OpenedDraft) => ReactNode }) {
  const { branch } = input;
  const { workspace, draft, activity } = useBranchDraft(input);
  const { view, reconcile } = activity;
  const behind = view?.synchronization?.required === true;
  // Without edits there is nothing to choose, so the draft can follow the branch.
  const follow = behind && view.hasChanges === false;
  const followed = useRef(false);
  useEffect(() => {
    if (!follow || followed.current) return;
    followed.current = true;
    void reconcile();
  }, [follow, reconcile]);
  const document = view?.current;
  const files = useMemo(
    () => readProjectFiles(document, getWorkspaceYOpsRootKey(workspace.schemaBindings)),
    [document, workspace.schemaBindings]
  );
  const error =
    draft.error ??
    (document === undefined ? activity.error : null) ??
    (behind ? activity.reconciliationError : null);
  if (error)
    return (
      <p role="alert" className={styles.message}>
        {error}
      </p>
    );
  if (!view || document === undefined || follow)
    return <output className={styles.message}>Opening your draft…</output>;
  if (behind)
    return (
      <p className={styles.message}>
        {branch} has newer commits than your draft. <Link href={draftHref}>Update your draft</Link>{' '}
        first.
      </p>
    );
  return children({
    files,
    schema: view.currentSchema,
    revision: view.compositionRevision,
    change: async (operations, reason) => {
      const saved = await activity.publish({
        request_id: crypto.randomUUID(),
        operations: files.toDraft(operations),
        reason,
      });
      return saved.compositionRevision;
    },
  });
}
