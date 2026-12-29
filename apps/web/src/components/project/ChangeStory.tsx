import { ChevronRight, GitBranch } from 'lucide-react';
import { useState } from 'react';
import { ValueStory } from '@/components/changes/ValueStory';
import { Skeleton } from '@/components/ui/skeleton';
import { valueText } from '@/domain/format/valueText';
import type { ChangeOrigin } from '@/domain/project/changeOrigin';
import type { PullRequestChange } from '@/domain/project/pullRequestChanges';
import type { ApiPullRequestMergeReview } from '@/domain/project/pullRequestMergeReview';
import { useChangeOrigins } from '@/hooks/projects/useChangeOrigins';
import styles from './ChangeStory.module.css';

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
  const shared = { projectId, repositoryPath };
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
        {origin && <ValueStory {...rest} origin={origin} />}
      </div>
    </section>
  );
}
