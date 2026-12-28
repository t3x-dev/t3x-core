import Link from 'next/link';
import styles from '@/components/checks/EvaluationRecords.module.css';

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
