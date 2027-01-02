import type { ReactNode } from 'react';
import { SidesStory, StoryPending } from '@/components/changes/SidesStory';
import { StoryRow } from '@/components/changes/ValueStory';
import { valueText } from '@/domain/format/valueText';
import type { PullRequestChange } from '@/domain/project/pullRequestChanges';
import type { ApiPullRequestMergeReview } from '@/domain/project/pullRequestMergeReview';
import { useChangeOrigins } from '@/hooks/projects/useChangeOrigins';

/** Where both sides of a pull request change come from. */
export function ChangeStory({
  projectId,
  repositoryPath,
  review,
  change,
  branches,
  merged,
  flush,
  children,
}: {
  projectId: string;
  repositoryPath?: string;
  review: Pick<ApiPullRequestMergeReview, 'source_commit_id' | 'target_commit_id'>;
  change: PullRequestChange;
  branches: { sourceBranch: string; targetBranch: string };
  /** The pull request is merged, so its approved changes have their yes. */
  merged?: boolean;
  flush?: boolean;
  /** Actions of the view that shows the card. */
  children?: ReactNode;
}) {
  const { data, error, refetch } = useChangeOrigins(projectId, review, change);
  if (!data)
    return (
      <StoryPending error={error} onRetry={refetch} flush={flush}>
        {children}
      </StoryPending>
    );
  const missing = (value: unknown) => (value === undefined ? 'Not there yet' : 'No earlier commit');
  return (
    <SidesStory
      projectId={projectId}
      repositoryPath={repositoryPath}
      before={{
        name: branches.targetBranch,
        origin: data.target,
        missing: missing(change.before),
      }}
      after={{
        name: branches.sourceBranch,
        origin: data.source,
        missing: missing(change.proposed),
      }}
      conflict={change.conflict}
      openInState
      approved={merged && (change.decision === 'reviewed' || change.decision === 'included')}
      chosen={
        change.decision === 'own'
          ? { value: change.after }
          : change.decision === 'kept'
            ? { value: change.before }
            : undefined
      }
      flush={flush}
      rows={
        change.conflict &&
        change.base !== undefined && <StoryRow name="Before">{valueText(change.base)}</StoryRow>
      }
    >
      {children}
    </SidesStory>
  );
}
