'use client';

import dynamic from 'next/dynamic';
import { usePathname, useSearchParams } from 'next/navigation';
import Changes from '@/app/project/[projectId]/changes/[workspaceId]/[snapshotId]/page';
import Settings from '@/app/project/[projectId]/settings/page';
import { ProjectChecksPage } from '@/components/checks/ProjectChecksPage';
import { ProjectReviewsPage } from '@/components/reviews/ProjectReviewsPage';
import {
  getCanonicalRepositoryPath,
  getProjectIdRepoPath,
  repositoryBranch,
} from '@/domain/project/repoPath';
import { CHAT_VIEW_VALUE } from '@/domain/sourceEvidenceNavigation';
import { RepositoryRouteContext } from '@/hooks/projects/repositoryRouteContext';
import type { UseBranchesResult } from '@/hooks/shared/useBranches';
import { ProjectRouteShell } from './ProjectRouteShell';

const Diff = dynamic(() => import('@/app/project/[projectId]/diff/page'));
const Issue = dynamic(() => import('@/components/issues/IssuePage').then((m) => m.IssuePage));
const Merge = dynamic(() => import('@/app/project/[projectId]/merge/[mergeId]/page'));
const History = dynamic(() =>
  import('@/components/history/CommitHistoryPage').then((m) => m.CommitHistoryPage)
);
const SharedChat = dynamic(() =>
  import('@/components/sources/SharedChatPage').then((m) => m.SharedChatPage)
);
const Source = dynamic(() =>
  import('@/components/sources/ConversationSourceEvidencePage').then(
    (m) => m.ConversationSourceEvidencePage
  )
);

export function RepositoryNestedPage({
  commitHash,
  historyBranches,
  projectId,
  segments,
}: {
  commitHash?: string;
  historyBranches?: UseBranchesResult;
  projectId: string;
  segments: string[];
}) {
  const query = useSearchParams();
  const pathname = usePathname();
  const [view, first = '', second = ''] = segments;
  const params = {
    projectId,
    mergeId: first,
    workspaceId: first,
    snapshotId: second,
  };
  let content;
  switch (view) {
    case 'checks':
      content = <ProjectChecksPage projectId={projectId} recordId={first || undefined} />;
      break;
    case 'reviews':
      content = <ProjectReviewsPage projectId={projectId} />;
      break;
    case 'issues':
      content = (
        <Issue
          projectId={projectId}
          number={first}
          repositoryPath={getCanonicalRepositoryPath(pathname) ?? getProjectIdRepoPath(projectId)}
        />
      );
      break;
    case 'settings':
      content = <Settings />;
      break;
    case 'diff':
      content = <Diff />;
      break;
    case 'merge':
      content = <Merge />;
      break;
    case 'changes':
      content = <Changes />;
      break;
    case 'history':
      content = (
        <History
          projectId={projectId}
          commitHash={commitHash}
          historyBranches={historyBranches}
          previewNumber={commitHash ? undefined : first || undefined}
        />
      );
      break;
    case 'sources':
      content =
        query.get('view') === CHAT_VIEW_VALUE ? (
          <SharedChat projectId={projectId} conversationId={second} />
        ) : (
          <Source
            projectId={projectId}
            conversationId={second}
            branch={repositoryBranch(pathname, query)}
            commitId={query.get('commit')}
            turnHash={query.get('turn')}
            returnTo={query.get('returnTo')}
          />
        );
      break;
    default:
      return null;
  }
  return (
    <RepositoryRouteContext.Provider value={params}>
      <ProjectRouteShell projectId={projectId}>{content}</ProjectRouteShell>
    </RepositoryRouteContext.Provider>
  );
}
