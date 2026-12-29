'use client';

import { FolderUp } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { DraftFolderImport } from '@/components/workspaces/DraftFolderImport';
import { readProjectFiles } from '@/domain/workspaces/projectFiles';
import { getWorkspaceYOpsRootKey } from '@/domain/workspaces/yopsPaths';
import { useBranchDraft } from '@/hooks/workspaces/useBranchDraft';
import type { WorkspaceCandidate } from '@/types/workspaces';
import styles from './AddFiles.module.css';

export type AddFilesProps = {
  projectId: string;
  branch: string;
  head: string | null;
  workspaces: WorkspaceCandidate[];
  /** Where the added files wait for a review. */
  reviewHref: string;
  /** This person's draft on the branch. */
  draftHref: string;
  /** Only while the project has no README of its own. */
  onReadme?: (text: string) => Promise<void>;
  /** The list of drafts is out of date after this. */
  onAdded?: () => void;
};

/** Brings a folder into a project. Every file keeps its name and place. */
export function AddFiles(props: AddFilesProps) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button type="button">
          <FolderUp aria-hidden="true" />
          Add files
        </button>
      </DialogTrigger>
      <DialogContent className={`${styles.dialog} sm:max-w-[640px]`}>
        <DialogHeader>
          <DialogTitle>Add files</DialogTitle>
          <DialogDescription>
            Each file gets its own path, history and link. You review them before they are
            committed.
          </DialogDescription>
        </DialogHeader>
        <FolderToDraft {...props} />
      </DialogContent>
    </Dialog>
  );
}

function FolderToDraft({
  reviewHref,
  draftHref,
  branch,
  onReadme,
  onAdded,
  ...rest
}: AddFilesProps) {
  const router = useRouter();
  const { workspace, draft, activity } = useBranchDraft({ ...rest, branch });
  const [saving, setSaving] = useState(false);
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
  if (document === undefined || follow)
    return <output className={styles.message}>Opening your draft…</output>;
  if (behind)
    return (
      <p className={styles.message}>
        {branch} has newer commits than your draft. <Link href={draftHref}>Update your draft</Link>{' '}
        first, then add the files.
      </p>
    );
  return (
    <DraftFolderImport
      document={files.document}
      rootKey={files.rootKey}
      moves={files.moves}
      pending={saving}
      onSelectionChange={() => {}}
      onReadme={onReadme}
      onAdd={async (operations, reason) => {
        setSaving(true);
        try {
          await activity.publish({
            request_id: crypto.randomUUID(),
            operations: files.toDraft(operations),
            reason,
          });
          onAdded?.();
          router.push(reviewHref);
        } finally {
          setSaving(false);
        }
      }}
    />
  );
}
