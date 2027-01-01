import { GitMerge } from 'lucide-react';
import { ErrorMessage, LoadingSpinner } from '@/components/layout/ApiStatus';
import { ItemList, ItemRow } from '@/components/page/PageLayout';
import {
  commitActorIds,
  historyTitle,
  participantName,
  revisionLabel,
} from '@/domain/history/historySearch';
import { historyCommitHref } from '@/domain/project/objectLocation';
import {
  getProjectIdHistoryPath,
  getProjectIdRepoPath,
  pullRequestsHref,
} from '@/domain/project/repoPath';
import { useActorName } from '@/hooks/accounts/useActorLabel';
import type { usePullRequestCommits } from '@/hooks/projects/usePullRequestCommits';
import styles from './PullRequestChecksPanel.module.css';

/** The commits that a merge would add, oldest first, as on GitHub. Each one opens in History. */
export function PullRequestCommits({
  projectId,
  repositoryPath,
  number,
  read: { data, error, refetch },
}: {
  projectId: string;
  repositoryPath?: string;
  number: number;
  read: ReturnType<typeof usePullRequestCommits>;
}) {
  const name = useActorName(data?.commits.flatMap(commitActorIds), projectId);
  if (!data)
    return error ? (
      <ErrorMessage error={error} onRetry={refetch} />
    ) : (
      <LoadingSpinner message="Loading commits…" />
    );
  const { commits, total } = data;
  if (!commits.length)
    return <p className={styles.empty}>This branch has no commits that the other one lacks.</p>;
  const history = getProjectIdHistoryPath(projectId, {
    repositoryPath,
    branch: 'all',
    returnTo: pullRequestsHref(
      projectId,
      repositoryPath ?? getProjectIdRepoPath(projectId),
      number,
      'commits'
    ),
  });
  return (
    <ItemList
      label="Commits"
      withoutStatus
      before={
        total > commits.length && (
          <p className={styles.empty}>
            The newest {commits.length} of {total} commits.
          </p>
        )
      }
    >
      {commits.map((commit) => (
        <ItemRow
          key={commit.hash}
          name={historyTitle(commit)}
          icon={commit.parents.length > 1 ? <GitMerge aria-label="Merge commit" /> : undefined}
          value={`Commit ${revisionLabel(commit)}`}
          quiet
          who={participantName(commit, name)}
          time={commit.committed_at}
          href={historyCommitHref(history, commit)}
        />
      ))}
    </ItemList>
  );
}
