import type { KeptWords as Kept, WorkspaceAuthoringAction } from '@t3x-dev/api-client';
import { Check, CircleAlert, Eraser } from 'lucide-react';
import { useState } from 'react';
import { When } from '@/components/shared/When';
import { AlertDialog } from '@/components/ui/alert-dialog';
import { useActorLabel } from '@/hooks/accounts/useActorLabel';
import { useRemoveWords } from '@/hooks/workspaces/useRemoveWords';
import styles from './SourceBox.module.css';

export type KeptAction = Partial<Pick<WorkspaceAuthoringAction, 'words' | 'wordsRemoval'>>;

const text: Record<Exclude<Kept, 'removed'>, string> = {
  same: 'Same words as in the commit',
  changed: 'Changed after the commit',
  missing: 'Words missing',
};

function RemovedWords({
  removal,
  projectId,
}: {
  removal?: WorkspaceAuthoringAction['wordsRemoval'];
  projectId: string;
}) {
  const label = useActorLabel([removal?.actorId], projectId);
  return (
    <span className={styles.kept} data-words="removed">
      <Eraser size={14} aria-hidden="true" />
      <span>
        Words removed
        {removal && (
          <>
            {` by ${label(removal.actorId)} · `}
            <When at={removal.removedAt} />
          </>
        )}
      </span>
    </span>
  );
}

/** Whether the words are still the ones that were saved with the commit. */
export function KeptWords({
  action: { words, wordsRemoval },
  projectId,
}: {
  action: KeptAction;
  projectId: string;
}) {
  if (!words) return null;
  if (words === 'removed') return <RemovedWords removal={wordsRemoval} projectId={projectId} />;
  const Icon = words === 'same' ? Check : CircleAlert;
  return (
    <span className={styles.kept} data-words={words}>
      <Icon size={14} aria-hidden="true" />
      {text[words]}
    </span>
  );
}

/** For the person who wrote the words and for the owner. */
export function RemoveWords({
  projectId,
  commit,
  action,
  onRemoved,
}: {
  projectId: string;
  commit: string;
  action: Pick<WorkspaceAuthoringAction, 'actionId' | 'wordsRemovable'>;
  onRemoved: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const { remove, busy, error } = useRemoveWords(projectId, commit, onRemoved);
  if (!action.wordsRemovable) return null;
  return (
    <div>
      <button type="button" className={styles.remove} onClick={() => setAsking(true)}>
        Remove words
      </button>
      {error && <p role="alert">{error}</p>}
      <AlertDialog
        open={asking}
        onOpenChange={setAsking}
        title="Remove these words?"
        description="Nobody can bring them back. The commit stays as it is. A chat in T3X keeps its messages."
        confirmLabel="Remove words"
        variant="destructive"
        loading={busy}
        onConfirm={() => void remove(action.actionId).finally(() => setAsking(false))}
      />
    </div>
  );
}
