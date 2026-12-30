import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  hasSource,
  StoryAuthor,
  StoryCard,
  StoryRow,
  StoryRule,
  StorySource,
  useValueStory,
} from '@/components/changes/ValueStory';
import { Skeleton } from '@/components/ui/skeleton';
import { valueText } from '@/domain/format/valueText';
import type { PullRequestChange } from '@/domain/project/pullRequestChanges';
import type { ApiPullRequestMergeReview } from '@/domain/project/pullRequestMergeReview';
import { useChangeOrigins } from '@/hooks/projects/useChangeOrigins';
import styles from './ChangeStory.module.css';

/** Where both sides of a change come from: who wrote each value, when, and what led to it. */
export function ChangeStory({
  projectId,
  repositoryPath,
  review,
  change,
  branches,
  flush,
  children,
}: {
  projectId: string;
  repositoryPath?: string;
  review: Pick<ApiPullRequestMergeReview, 'source_commit_id' | 'target_commit_id'>;
  change: PullRequestChange;
  branches: { sourceBranch: string; targetBranch: string };
  flush?: boolean;
  /** Actions of the view that shows the card. */
  children?: ReactNode;
}) {
  const { data, error, refetch } = useChangeOrigins(projectId, review, change);
  const place = { projectId, repositoryPath };
  const target = useValueStory(place, data?.target);
  const source = useValueStory(place, data?.source);
  if (!data)
    return (
      <StoryCard flush={flush} actions={children}>
        {error ? (
          <p className={styles.message} role="alert">
            Could not read where this comes from.{' '}
            <button type="button" onClick={refetch}>
              Try again
            </button>
          </p>
        ) : (
          <Skeleton className="my-3 h-24 bg-[var(--surface-panel)]" aria-busy="true" />
        )}
      </StoryCard>
    );
  const sides = [
    { branch: branches.targetBranch, value: change.before, origin: data.target, story: target },
    { branch: branches.sourceBranch, value: change.proposed, origin: data.source, story: source },
  ];
  // The words behind the proposal lead. In a conflict both sides have a say.
  const quoted = sides
    .toReversed()
    .filter(
      ({ story, branch }) =>
        hasSource(story) && (change.conflict || branch === branches.sourceBranch)
    );
  const stateHref = source?.stateHref ?? target?.stateHref;
  return (
    <StoryCard
      flush={flush}
      source={
        quoted.length > 0 &&
        quoted.map(({ branch, story }) => (
          <div key={branch}>
            {quoted.length > 1 && <p className={styles.branch}>{branch}</p>}
            <StorySource projectId={projectId} story={story} />
          </div>
        ))
      }
      actions={
        (stateHref || children) && (
          <>
            {stateHref && (
              <Link prefetch={false} href={stateHref}>
                Open in State
              </Link>
            )}
            {children}
          </>
        )
      }
    >
      {sides.map(({ branch, value, origin, story }) => (
        <StoryRow key={branch} name={branch} label={`On ${branch}`}>
          {story ? (
            <>
              <StoryAuthor story={story} />
              {story.approval && (
                <Link prefetch={false} href={story.approval.href}>
                  Approved {story.approval.by && `by ${story.approval.by} `}in pull request{' '}
                  {story.approval.number}
                </Link>
              )}
            </>
          ) : (
            <p className={styles.quiet}>
              {origin
                ? 'Unchanged for more than 50 commits'
                : value === undefined
                  ? 'Not there yet'
                  : 'No earlier commit'}
            </p>
          )}
        </StoryRow>
      ))}
      {change.conflict && change.base !== undefined && (
        <StoryRow name="Before">{valueText(change.base)}</StoryRow>
      )}
      <StoryRule rule={source?.rule ?? target?.rule} />
    </StoryCard>
  );
}
