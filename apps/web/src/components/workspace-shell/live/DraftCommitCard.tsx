import type { WorkspaceChatBlock } from '@t3x-dev/api-client';
import { useContext, useState } from 'react';
import { ChangeCard } from '@/components/changes/ChangeCard';
import { composeDraftChangeCards } from '@/domain/workspaces/composeDraftChanges';
import { proposalChanges } from '@/domain/workspaces/proposalChanges';
import { CommitLink } from './Continuation';
import styles from './DraftBrief.module.css';
import { DraftCommit } from './DraftCommit';
import { LiveEditing } from './FieldEditor';
import { LiveDraft } from './LiveDraft';

type Block = Extract<WorkspaceChatBlock, { kind: 'draft_commit' }>;

/** "Commit it" in the chat gets the same buttons as the draft. The person presses them. */
export function DraftCommitCard({ block, active }: { block: Block; active: boolean }) {
  const { candidate, canEdit, view, activity, working, needsPullRequest } = useContext(LiveDraft)!;
  const { dirty, saving, open } = useContext(LiveEditing)!;
  const [done, setDone] = useState<string>();
  const [moved, setMoved] = useState(false);
  const changes = proposalChanges(
    composeDraftChangeCards(view.netDiff, view.base, view.current, view.moves)
  );
  const reload = () =>
    activity.loadLatest().catch(() => {
      // Activity owns its read error and offers to refresh.
    });
  const count = changes.total || (view.schemaHasChanges ? 1 : 0);
  const naming = !done && !moved && canEdit && active && count > 0;
  return (
    <ChangeCard
      label="Commit"
      stage={done ? 'draft' : active ? 'proposed' : 'earlier'}
      stageLabel={done ? `Committed to ${candidate.targetBranch}` : 'Your draft'}
      // The form shows the title in a field, ready to change.
      title={naming ? undefined : block.title}
      proof={
        done || moved
          ? undefined
          : count
            ? `${count} ${count === 1 ? 'change' : 'changes'}`
            : 'The draft has no changes now.'
      }
      action={done && <CommitLink candidate={candidate} hash={done} />}
    >
      {(naming || (!done && canEdit && moved)) && (
        <div className={styles.inCard}>
          <DraftCommit
            projectId={candidate.projectId}
            workspaceId={candidate.id}
            view={view}
            suggestedTitle={block.title}
            pullRequestOnly={block.pullRequest}
            needsPullRequest={needsPullRequest}
            blocked={
              working ||
              !!dirty ||
              saving.frozen ||
              activity.loading ||
              !!view.synchronization?.required
            }
            onReview={() => open('draft')}
            onBusy={activity.hold}
            onMoved={() => {
              setMoved(true);
              void reload();
            }}
            onSaved={(commit) => {
              setDone(commit);
              return reload();
            }}
          />
        </div>
      )}
    </ChangeCard>
  );
}
