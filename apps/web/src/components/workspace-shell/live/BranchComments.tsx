import Link from 'next/link';
import { CommentList } from '@/components/project/PullRequestComments';
import styles from '@/components/project/PullRequestComments.module.css';
import { getProjectIdRepoPath, pullRequestsHref } from '@/domain/project/repoPath';
import { useBranchComments } from '@/hooks/projects/useBranchComments';

/** What people wrote about this branch, before the draft that can answer it. The chat reads it too. */
export function BranchComments({
  projectId,
  repositoryPath,
  branch,
}: {
  projectId: string;
  repositoryPath?: string | null;
  branch: string;
}) {
  const comments = useBranchComments(projectId, branch);
  if (!comments.length) return null;
  const base = repositoryPath ?? getProjectIdRepoPath(projectId);
  const numbers = [...new Set(comments.map((comment) => comment.pull_request_number))];
  return (
    <div className={styles.beside}>
      <CommentList
        projectId={projectId}
        repositoryPath={base}
        comments={comments}
        label={`Open comments on ${branch}`}
      />
      {numbers.map((number) => (
        <Link
          key={number}
          className={styles.start}
          href={pullRequestsHref(projectId, base, number, 'overview')}
        >
          Open pull request #{number}
        </Link>
      ))}
    </div>
  );
}
