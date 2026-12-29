import { ChevronRight, GitBranch } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ReportedSource } from '@/components/changes/ReportedSource';
import { AccountAvatar } from '@/components/settings/AccountAvatar';
import { Skeleton } from '@/components/ui/skeleton';
import { ActionSources } from '@/components/workspace-shell/live/ActionSources';
import { commitActor, commitTitle, historyTime, itemTime } from '@/domain/format/formatters';
import { valueText } from '@/domain/format/valueText';
import { commitActorIds } from '@/domain/history/historySearch';
import { type ChangeOrigin, type ChangePlace, originAction } from '@/domain/project/changeOrigin';
import { historyCommitHref } from '@/domain/project/objectLocation';
import type { PullRequestChange } from '@/domain/project/pullRequestChanges';
import type { ApiPullRequestMergeReview } from '@/domain/project/pullRequestMergeReview';
import { getProjectIdHistoryPath } from '@/domain/project/repoPath';
import { useActorName } from '@/hooks/accounts/useActorLabel';
import { useChangeOrigins } from '@/hooks/projects/useChangeOrigins';
import { useWorkspaceCommitChanges } from '@/hooks/workspaces/useWorkspaceCommitChanges';
import styles from './ChangeStory.module.css';

const channels: Partial<Record<string, string>> = {
  mcp: 'with an AI app',
  assistant: 'with the T3X assistant',
  import: 'by import',
};

interface StoryProps {
  projectId: string;
  repositoryPath?: string;
  review: Pick<ApiPullRequestMergeReview, 'source_commit_id' | 'target_commit_id'>;
  change: PullRequestChange;
  branches: { sourceBranch: string; targetBranch: string };
}

/** Where both sides of a change come from: who wrote each value, when, and what led to it. */
export function ChangeStory(props: StoryProps) {
  const [open, setOpen] = useState(false);
  return (
    <details className={styles.story} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary aria-label={`Where ${props.change.name} comes from`}>
        <ChevronRight aria-hidden="true" size={14} />
        Where this comes from
      </summary>
      {open && <Sides {...props} />}
    </details>
  );
}

function Sides({ projectId, repositoryPath, review, change, branches }: StoryProps) {
  const { data, error, isLoading, refetch } = useChangeOrigins(projectId, review, change);
  if (error)
    return (
      <p className={styles.quiet} role="alert">
        Could not read where this comes from.{' '}
        <button type="button" onClick={refetch}>
          Try again
        </button>
      </p>
    );
  if (!data)
    return (
      <div className={styles.sides} aria-busy={isLoading}>
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
      </div>
    );
  const shared = { projectId, repositoryPath, place: data.place };
  return (
    <>
      {change.conflict && change.base !== undefined && (
        <p className={styles.base}>
          Both started from <strong>{valueText(change.base)}</strong>
        </p>
      )}
      <div className={styles.sides}>
        <Side
          {...shared}
          side="target"
          branch={branches.targetBranch}
          value={change.before}
          origin={data.target}
        />
        <Side
          {...shared}
          side="source"
          branch={branches.sourceBranch}
          value={change.proposed}
          origin={data.source}
        />
      </div>
    </>
  );
}

function Side({
  side,
  branch,
  value,
  origin,
  ...rest
}: {
  side: 'source' | 'target';
  branch: string;
  value: unknown;
  origin?: ChangeOrigin;
  projectId: string;
  repositoryPath?: string;
  place: ChangePlace;
}) {
  return (
    <section className={styles.side} data-side={origin && side} aria-label={`On ${branch}`}>
      <header>
        <GitBranch aria-hidden="true" size={14} />
        <span>{branch}</span>
      </header>
      <div className={styles.body}>
        <p className={styles.value} data-absent={value === undefined || undefined}>
          {value !== undefined ? valueText(value) : origin ? 'Removed' : 'Not there yet'}
        </p>
        {origin?.kind === 'commit' ? (
          <Author {...rest} commit={origin.commit} />
        ) : (
          origin && <p className={styles.quiet}>Unchanged for more than 50 commits</p>
        )}
      </div>
    </section>
  );
}

function Author({
  commit,
  projectId,
  repositoryPath,
  place,
}: {
  commit: Extract<ChangeOrigin, { kind: 'commit' }>['commit'];
  projectId: string;
  repositoryPath?: string;
  place: ChangePlace;
}) {
  const changes = useWorkspaceCommitChanges(projectId, commit.hash);
  const action = originAction(changes.data, place);
  const confirmer = action?.reportedSource?.confirmation?.actorId;
  const actorName = useActorName([...commitActorIds(commit), confirmer], projectId);
  const who = commitActor(commit, actorName) ?? 'Author not recorded';
  const how = action && channels[action.channel];
  return (
    <>
      <div className={styles.author}>
        <AccountAvatar name={who.replace(/^@/, '')} size={28} />
        <p>
          <strong>{who}</strong>
          {how && ` ${how}`}
          <time dateTime={commit.committed_at} title={historyTime(commit.committed_at)}>
            {itemTime(commit.committed_at)}
          </time>
        </p>
      </div>
      <Link
        prefetch={false}
        className={styles.commit}
        title={commit.hash}
        href={historyCommitHref(getProjectIdHistoryPath(projectId, { repositoryPath }), commit)}
      >
        {commitTitle(commit.message, commit.operation_count)}
      </Link>
      {action && (
        <>
          <ReportedSource
            action={action}
            projectId={projectId}
            source={action.reportedSource}
            note={action.reportedSource ? action.reason : undefined}
            verifiedBy={confirmer && (actorName(confirmer) ?? confirmer.replace(/^\w+:/, ''))}
          />
          <ActionSources projectId={projectId} action={action} expanded />
        </>
      )}
      {changes.error && (
        <p className={styles.quiet} role="alert">
          Could not read the recorded source.{' '}
          <button type="button" onClick={changes.retry}>
            Try again
          </button>
        </p>
      )}
    </>
  );
}
