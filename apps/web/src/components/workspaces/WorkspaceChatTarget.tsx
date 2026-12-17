import { ChevronDown, FolderGit2, GitBranch } from 'lucide-react';
import { useId, useState } from 'react';
import { RepositoryProjectPicker } from '@/components/project/RepositoryProjectPicker';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { getProjectIdRepoPath } from '@/domain/project/repoPath';
import { useBranches } from '@/hooks/shared/useBranches';
import type { ChatTarget } from '@/hooks/workspaces/useNewChatTarget';
import styles from './WorkspaceComposeSurface.module.css';

function TargetForm({
  current,
  onChoose,
  onCancel,
}: {
  current: ChatTarget;
  onChoose: (target: ChatTarget) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [target, setTarget] = useState(current);
  const { branches, loading, error, refresh } = useBranches(
    target.projectId,
    Boolean(target.projectId)
  );
  const valid =
    !loading &&
    !error &&
    branches.includes(target.branch) &&
    (target.projectId !== current.projectId || target.branch !== current.branch);
  return (
    <div className="grid min-w-0 gap-3 text-sm">
      <RepositoryProjectPicker
        id={id}
        label="Repository"
        editableOnly
        value={target.projectId}
        selectedLabel={target.label}
        onChange={(projectId, label, path) =>
          setTarget(
            projectId === current.projectId
              ? current
              : {
                  projectId,
                  label,
                  repositoryPath: path || getProjectIdRepoPath(projectId),
                  branch: '',
                }
          )
        }
      />
      <div className="grid min-w-0 gap-1.5">
        <label htmlFor={id + '-branch'}>Branch</label>
        <select
          id={id + '-branch'}
          disabled={loading || !target.projectId || Boolean(error)}
          className="w-full min-w-0 rounded-md border bg-background px-2 py-1.5"
          value={target.branch}
          onChange={(event) => setTarget({ ...target, branch: event.target.value })}
        >
          <option value="">{loading ? 'Loading branches…' : 'Choose a branch'}</option>
          {branches.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
        {error ? (
          <p role="alert">
            {error}{' '}
            <button type="button" className="underline" onClick={() => void refresh()}>
              Retry
            </button>
          </p>
        ) : null}
        {target.projectId && !error && !loading && !branches.length ? (
          <p>No branches available.</p>
        ) : null}
      </div>
      <p className="text-xs leading-5 text-[var(--text-secondary)]">
        Only unsent text is copied to the new chat. Files and sources stay in this workspace.
      </p>
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="button" size="sm" disabled={!valid} onClick={() => onChoose(target)}>
          Switch target
        </Button>
      </div>
    </div>
  );
}

export function WorkspaceChatTarget({
  current,
  onChoose,
  disabled,
}: {
  current: ChatTarget;
  onChoose?: (target: ChatTarget) => void;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const label = (
    <>
      <FolderGit2 aria-hidden="true" />
      <span>{current.label}</span>
      <GitBranch aria-hidden="true" />
      <span>{current.branch}</span>
    </>
  );
  const title = current.label + ' · ' + current.branch;
  return (
    <div className={styles.chatTarget}>
      {onChoose ? (
        <Popover open={open && !disabled} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              title={title}
              aria-label={'Change chat target: ' + title}
              disabled={disabled}
            >
              {label}
              <ChevronDown aria-hidden="true" />
            </button>
          </PopoverTrigger>
          <PopoverContent
            side="top"
            align="start"
            collisionPadding={12}
            aria-label="New chat target"
            className="w-[min(21rem,calc(100vw-24px))] max-h-[var(--radix-popover-content-available-height)] overflow-y-auto"
          >
            <TargetForm
              current={current}
              onCancel={() => setOpen(false)}
              onChoose={(target) => {
                setOpen(false);
                onChoose(target);
              }}
            />
          </PopoverContent>
        </Popover>
      ) : (
        <div title={title}>{label}</div>
      )}
    </div>
  );
}
