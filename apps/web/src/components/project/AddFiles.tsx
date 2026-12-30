'use client';

import { FilePlus, FileUp, FolderUp, Plus } from 'lucide-react';
import Link from 'next/link';
import { type ComponentProps, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { DraftFolderImport, type FoundFiles } from '@/components/workspaces/DraftFolderImport';
import { isConfigFileName } from '@/domain/project/stateDirectory';
import { pathNames } from '@/domain/workspaces/draftFiles';
import { readProjectFiles } from '@/domain/workspaces/projectFiles';
import { getWorkspaceYOpsRootKey } from '@/domain/workspaces/yopsPaths';
import { useBranchDraft } from '@/hooks/workspaces/useBranchDraft';
import type { WorkspaceCandidate } from '@/types/workspaces';
import styles from './AddFiles.module.css';

/** Files on their way into the draft, or a new file that a person is about to write. */
export type IncomingFiles = { found: Promise<FoundFiles>; into?: string } | 'new';
export type OnFiles = (incoming: IncomingFiles) => void;

export type AddFilesProps = {
  projectId: string;
  branch: string;
  head: string | null;
  workspaces: WorkspaceCandidate[];
  /** This person's draft on the branch. */
  draftHref: string;
  /** Only while the project has no README of its own. */
  onReadme?: (text: string) => Promise<void>;
  /** The list of drafts is out of date after this. */
  onAdded?: () => void;
};

const visible = ({ path }: { path: string }) => !/(?:^|\/)(?:\.|node_modules\/)/.test(path);

/** One button for everything that puts a file into a project. */
export function NewFilesMenu({
  onFiles,
  ...button
}: { onFiles: OnFiles } & Omit<ComponentProps<'button'>, 'onClick'>) {
  const files = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  const picker = (label: string, ref: typeof files, directory: boolean) => (
    <input
      ref={(element) => {
        ref.current = element;
        if (directory) element?.setAttribute('webkitdirectory', '');
      }}
      aria-label={label}
      accept={directory ? undefined : '.yaml,.yml,.json'}
      hidden
      multiple
      type="file"
      onChange={(event) => {
        const chosen = [...(event.target.files ?? [])].map((file) => ({
          path: file.webkitRelativePath || file.name,
          file,
        }));
        event.target.value = '';
        if (chosen.length) onFiles({ found: Promise.resolve(chosen.filter(visible)) });
      }}
    />
  );
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" {...button}>
            <Plus aria-hidden="true" />
            New
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className={styles.menu}>
          <DropdownMenuItem onSelect={() => onFiles('new')}>
            <FilePlus aria-hidden="true" /> New file
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => files.current?.click()}>
            <FileUp aria-hidden="true" /> Upload files
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => folder.current?.click()}>
            <FolderUp aria-hidden="true" /> Upload folder
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {picker('Files', files, false)}
      {picker('Folder', folder, true)}
    </>
  );
}

/** Takes files into this person's draft. Every file keeps its name and place. */
export function AddFiles({
  incoming,
  onClose,
  ...props
}: AddFilesProps & { incoming: IncomingFiles; onClose: () => void }) {
  const [written, setWritten] = useState<Exclude<IncomingFiles, 'new'>>();
  const start = incoming === 'new' ? written : incoming;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className={`${styles.dialog} sm:max-w-[640px]`}>
        <DialogHeader>
          <DialogTitle>{incoming === 'new' ? 'New file' : 'Add files'}</DialogTitle>
          <DialogDescription>
            Files go into your draft. Everyone else sees them after you commit.
          </DialogDescription>
        </DialogHeader>
        {start ? (
          <FilesToDraft {...props} start={start} onClose={onClose} />
        ) : (
          <NewFile onWritten={setWritten} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function NewFile({
  onWritten,
}: {
  onWritten: (file: { found: Promise<FoundFiles>; into: string }) => void;
}) {
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const names = pathNames(name);
  return (
    <form
      className={styles.newFile}
      onSubmit={(event) => {
        event.preventDefault();
        const last = names.at(-1);
        if (!last || !text.trim()) return;
        const path = isConfigFileName(last) ? last : `${last}.yaml`;
        onWritten({
          found: Promise.resolve([{ path, file: new File([text], path) }]),
          into: names.slice(0, -1).join('/'),
        });
      }}
    >
      <Label htmlFor="new-file-name">Name</Label>
      <Input
        id="new-file-name"
        autoComplete="off"
        placeholder="prices/bread.yaml"
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <Label htmlFor="new-file-text">Content</Label>
      <Textarea
        id="new-file-text"
        className={styles.text}
        placeholder={'sourdough: 6.50\nbaguette: 3.20'}
        spellCheck={false}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <Button type="submit" disabled={!names.length || !text.trim()}>
        Add to draft
      </Button>
    </form>
  );
}

function FilesToDraft({
  draftHref,
  branch,
  onReadme,
  onAdded,
  onClose,
  start,
  ...rest
}: AddFilesProps & { start: Exclude<IncomingFiles, 'new'>; onClose: () => void }) {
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
      start={start}
      document={files.document}
      rootKey={files.rootKey}
      moves={files.moves}
      pending={saving}
      onSelectionChange={(selected) => {
        if (!selected) onClose();
      }}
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
        } finally {
          setSaving(false);
        }
      }}
    />
  );
}
