'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { DraftFolderImport } from '@/components/workspaces/DraftFolderImport';
import { FILES_ROOT, insideFilesRoot } from '@/domain/workspaces/draftFiles';
import { isSemanticEnvelope } from '@/domain/workspaces/draftStructure';
import { getWorkspaceYOpsRootKey } from '@/domain/workspaces/yopsPaths';
import { useComposeActivity } from '@/hooks/workspaces/useComposeActivity';
import { useWorkspaceAuthoringBootstrap } from '@/hooks/workspaces/useWorkspaceAuthoringBootstrap';
import type { WorkspaceCandidate } from '@/types/workspaces';
import styles from './AddFirstFiles.module.css';

type Props = {
  workspace: WorkspaceCandidate;
  /** Where the added files wait for a review. */
  reviewHref: string;
  /** Only while the project has no README of its own. */
  onReadme?: (text: string) => Promise<void>;
};

/** Brings a folder into a project that has no commits. Every file keeps its name and place. */
export function AddFirstFiles(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button type="button">Add files</button>
      </DialogTrigger>
      <DialogContent className={`${styles.dialog} sm:max-w-[640px]`}>
        <DialogHeader>
          <DialogTitle>Add files</DialogTitle>
          <DialogDescription>
            Each file gets its own path, history and link. You review them before the first commit.
          </DialogDescription>
        </DialogHeader>
        <FolderToDraft {...props} />
      </DialogContent>
    </Dialog>
  );
}

function FolderToDraft({ workspace, reviewHref, onReadme }: Props) {
  const router = useRouter();
  const draft = useWorkspaceAuthoringBootstrap(workspace, undefined, true);
  const activity = useComposeActivity(workspace, draft.active);
  const [saving, setSaving] = useState(false);
  const document = activity.view?.current;
  const error = draft.error ?? (document === undefined ? activity.error : null);
  if (error)
    return (
      <p role="alert" className={styles.message}>
        {error}
      </p>
    );
  if (document === undefined)
    return <output className={styles.message}>Opening your draft…</output>;
  if (isSemanticEnvelope(document))
    return <p className={styles.message}>This project keeps its content in an older format.</p>;
  // People see their files at the top of the project, without the name that holds them.
  const content =
    document !== null && typeof document === 'object' && !Array.isArray(document) ? document : {};
  const roots = Object.keys(content);
  const filesOnly =
    roots.length === 0 ? workspace.schemaBindings.length === 0 : roots.join() === FILES_ROOT;
  return (
    <DraftFolderImport
      document={filesOnly ? (content[FILES_ROOT] ?? {}) : document}
      rootKey={filesOnly ? '' : getWorkspaceYOpsRootKey(workspace.schemaBindings)}
      pending={saving}
      onSelectionChange={() => {}}
      onReadme={onReadme}
      onAdd={async (operations, reason) => {
        setSaving(true);
        try {
          await activity.publish({
            request_id: crypto.randomUUID(),
            operations: filesOnly ? insideFilesRoot(operations) : operations,
            reason,
          });
          router.push(reviewHref);
        } finally {
          setSaving(false);
        }
      }}
    />
  );
}
