'use client';

import { type ReactNode, useContext } from 'react';
import { PageSkeleton } from '@/components/page/PageSkeleton';
import { useWorkspaceLocation } from '@/components/workspaces/WorkspaceReviewHistory';
import { repositoryBranch, repositoryBranchRoute } from '@/domain/project/repoPath';
import { ProjectShell, type ProjectShellProject } from './ProjectShell';
import { resolveProjectRouteTab } from './projectTabModel';
import { RepositoryAddressContext, useRepositoryRouteParams } from './RepositoryRouteContext';

/** What the address alone says about a repository. It claims nothing about access or visibility. */
export function addressedRepository(owner: string, name: string): ProjectShellProject {
  return { name, namespace: owner, canonical_path: `/${owner}/${name}` };
}

/** Lists whose title never depends on what they hold. */
const PAGE_TITLES = new Map([
  ['schemas', 'Schema'],
  ['reviews', 'Reviews'],
  ['checks', 'Run'],
  ['history', 'History'],
  ['community', 'Community'],
  ['settings', 'Repository settings'],
]);

function useRoute() {
  const { pathname, params } = useWorkspaceLocation();
  const suffix = `/${pathname.split('/').slice(3).join('/')}`;
  const [, view, detail] = (repositoryBranchRoute(suffix)?.suffix ?? suffix).split('/');
  return {
    branch: repositoryBranch(pathname, params),
    tab: resolveProjectRouteTab(view || null, new URLSearchParams(params.toString())),
    title: detail || params.has('pr') ? undefined : PAGE_TITLES.get(view),
  };
}

/** Keeps the logo, the location and the tabs in place while the page has nothing to show yet. */
export function RepositoryFrame({
  children,
  project,
}: {
  children: ReactNode;
  project?: ProjectShellProject;
}) {
  const { owner, name } = useRepositoryRouteParams();
  const { branch, tab } = useRoute();
  return (
    <ProjectShell
      activeTab={tab}
      branch={branch}
      hideUnknownVisibility
      pageTitle={null}
      project={project ?? addressedRepository(owner, name)}
    >
      {children}
    </ProjectShell>
  );
}

export function RepositoryViewLoading({ project }: { project?: ProjectShellProject }) {
  const { title } = useRoute();
  const { directoryStateEntry } = useContext(RepositoryAddressContext);
  return (
    <RepositoryFrame project={directoryStateEntry?.project ?? project}>
      <PageSkeleton title={title} />
    </RepositoryFrame>
  );
}
