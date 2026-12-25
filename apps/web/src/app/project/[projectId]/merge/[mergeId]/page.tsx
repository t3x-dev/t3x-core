'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { pullRequestsHref } from '@/domain/project/repoPath';
import { useRepositoryRouteParams } from '@/hooks/projects/repositoryRouteContext';
import { useProjectPullRequestsApi } from '@/hooks/projects/useProjectPullRequestsApi';

/** Old links can only open the matching PR. No draft is loaded or submitted here. */
export default function LegacyMergePage() {
  const { projectId, mergeId } = useRepositoryRouteParams() as {
    projectId: string;
    mergeId: string;
  };
  const pathname = usePathname();
  const router = useRouter();
  const value = useSearchParams().get('pullRequest') ?? '';
  const number = /^[1-9][0-9]*$/.test(value) ? Number(value) : NaN;
  const { fetchPullRequest } = useProjectPullRequestsApi();
  const list = pullRequestsHref(projectId, pathname);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    if (!Number.isSafeInteger(number)) {
      router.replace(list);
      return;
    }
    let ignore = false;
    setUnavailable(false);
    fetchPullRequest(projectId, number)
      .then((pr) => {
        if (ignore) return;
        if (pr.project_id !== projectId || pr.number !== number || pr.merge_draft_id !== mergeId) {
          setUnavailable(true);
          return;
        }
        router.replace(pullRequestsHref(projectId, pathname, number));
      })
      .catch(() => {
        if (!ignore) setUnavailable(true);
      });
    return () => {
      ignore = true;
    };
  }, [projectId, mergeId, number, pathname, router, list, fetchPullRequest]);

  return (
    <output className="block p-6">
      {unavailable ? (
        <>
          This merge link is no longer available.{' '}
          <Link className="underline" href={list}>
            Open pull requests
          </Link>
        </>
      ) : (
        'Opening pull requests…'
      )}
    </output>
  );
}
