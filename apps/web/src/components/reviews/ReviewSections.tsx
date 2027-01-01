import Link from 'next/link';
import { RunStatus } from '@/components/checks/RunStatus';
import styles from '@/components/page/PageViews.module.css';
import type { ProjectReviewStatus } from '@/domain/project/reviews';

/** Every review, or pull requests with their own filters. Needs a repository address. */
export function ReviewSections({
  repositoryPath,
  pullRequests = false,
}: {
  repositoryPath?: string;
  pullRequests?: boolean;
}) {
  if (!repositoryPath) return null;
  return (
    <nav aria-label="Review views" className={styles.views}>
      <Link
        href={`${repositoryPath}/reviews`}
        draggable={false}
        aria-current={pullRequests ? undefined : 'page'}
      >
        All reviews
      </Link>
      <Link
        href={`${repositoryPath}/pull-requests`}
        draggable={false}
        aria-current={pullRequests ? 'page' : undefined}
      >
        Pull requests
      </Link>
    </nav>
  );
}

/** The icon of a note. Any other note is a warning. */
const NOTE_RESULTS: Partial<Record<ProjectReviewStatus, string>> = {
  approved: 'not_observed',
  pr_open: 'not_observed',
  pr_checking: 'running',
};

/** What a review waits for, in an open row. */
export function ReviewNote({
  status,
  children,
}: {
  status: ProjectReviewStatus;
  children: string;
}) {
  return (
    <p>
      <RunStatus status={NOTE_RESULTS[status] ?? 'warning'} label={children} />
    </p>
  );
}
