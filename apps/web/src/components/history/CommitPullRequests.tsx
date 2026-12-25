'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { pullRequestsHref } from '@/domain/project/repoPath';
import {
  type ApiProjectPullRequest,
  useProjectPullRequestsApi,
} from '@/hooks/projects/useProjectPullRequestsApi';
import { useQuery } from '@/hooks/shared/useQuery';
import type { ApiCommit } from '@/types/api';
import { withReturnTo } from '@/utils/navigationReturn';
import styles from './HistoryList.module.css';

/** PR titles and branch names are not commit identities. Match recorded endpoints only. */
export function CommitPullRequests({
  commit,
  returnTo,
  preview,
}: {
  commit: ApiCommit;
  returnTo: string;
  preview: boolean;
}) {
  const pathname = usePathname();
  const [earlier, setEarlier] = useState<{ before: number; found: ApiProjectPullRequest[] }>();
  const { fetchPullRequests } = useProjectPullRequestsApi();
  const { data, error, refetch, isLoading } = useQuery({
    queryKey: ['history-pull-requests', commit.project_id, earlier?.before],
    staleTime: 30000,
    queryFn: (signal) =>
      fetchPullRequests(commit.project_id, {
        status: 'all',
        limit: 50,
        before: earlier?.before,
        signal,
      }),
  });
  const found = [
    ...(earlier?.found ?? []),
    ...(data?.pull_requests ?? []).filter(
      (pr) =>
        pr.project_id === commit.project_id &&
        (pr.merge_commit_id === commit.hash || pr.source_commit_id === commit.hash)
    ),
  ];
  const next = data?.page?.next_before;
  if (preview && !found.length) return null;
  return (
    <div className={styles.pullRequests}>
      {found.map((pr) => (
        <Link
          prefetch={false}
          key={pr.id}
          href={withReturnTo(
            pullRequestsHref(commit.project_id, pathname, pr.number, 'activity'),
            returnTo
          )}
        >
          {pr.merge_commit_id === commit.hash ? 'Merged via' : 'Source of'} PR #{pr.number} ·{' '}
          {pr.source_branch} → {pr.target_branch} · {pr.title}
        </Link>
      ))}
      {!preview &&
        (error ? (
          <button type="button" onClick={refetch}>
            Retry pull request lookup
          </button>
        ) : next ? (
          <button
            type="button"
            disabled={isLoading}
            onClick={() => setEarlier({ found, before: next })}
          >
            Check older pull requests
          </button>
        ) : null)}
    </div>
  );
}
