import Link from 'next/link';
import { T3XHome } from '@/components/layout/T3XMark';
import { Person } from '@/components/shared/Person';
import { When } from '@/components/shared/When';
import { shortHash } from '@/domain/format/formatters';
import type { PullRequestActivity } from '@/domain/project/pullRequestActivity';
import styles from './PullRequestByline.module.css';

/** Who opened the pull request and when, then who finished it, when and in which commit. */
export function PullRequestByline({
  projectId,
  pullRequest,
  result,
  commitHref,
  celebrate,
}: {
  projectId: string;
  pullRequest: {
    author: string;
    status: string;
    mergeCommitId?: string;
    activity?: PullRequestActivity[];
  };
  /** What became of it, such as "Merged into main". */
  result?: string;
  commitHref?: string;
  /** It was merged here a moment ago. */
  celebrate?: boolean;
}) {
  const { author, activity = [], status, mergeCommitId } = pullRequest;
  const opened = activity.find(({ kind }) => kind === 'created');
  const finished = result ? activity.findLast(({ kind }) => kind === status) : undefined;
  return (
    <div className={styles.byline} aria-live="polite">
      <p>
        Opened by <Person id={author} projectId={projectId} />
        {opened?.createdAtIso && (
          <>
            {' · '}
            <When at={opened.createdAtIso} />
          </>
        )}
      </p>
      {result && (
        <p>
          {celebrate && <T3XHome />}
          <span>
            <strong>{result}</strong>
            {finished?.actor && finished.actor !== 'current-user' && (
              <>
                {' by '}
                <Person id={finished.actor} projectId={projectId} />
              </>
            )}
            {finished?.createdAtIso && (
              <>
                {' · '}
                <When at={finished.createdAtIso} />
              </>
            )}
            {commitHref && mergeCommitId && (
              <>
                {' · '}
                <Link href={commitHref} title={mergeCommitId}>
                  Commit {shortHash(mergeCommitId)}
                </Link>
              </>
            )}
          </span>
        </p>
      )}
    </div>
  );
}
