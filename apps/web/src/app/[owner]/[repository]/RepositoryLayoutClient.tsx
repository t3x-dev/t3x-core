'use client';

import {
  type ReactNode,
  Suspense,
  use,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ProjectDetailProvider,
  useRepositoryProjectDetail,
} from '@/components/project/ProjectDetailContext';
import { ProjectShell, type ProjectShellProject } from '@/components/project/ProjectShell';
import { ProjectShellLayoutContext } from '@/components/project/ProjectShellLayoutContext';
import {
  getProjectTabSegment,
  PROJECT_TABS,
  resolveProjectRouteTab,
} from '@/components/project/projectTabModel';
import { addressedRepository } from '@/components/project/RepositoryFrame';
import {
  RepositoryAddressContext,
  RepositoryViewData,
  useRepositoryRouteParams,
} from '@/components/project/RepositoryRouteContext';
import {
  useWorkspaceLocation,
  WorkspaceReviewHistory,
} from '@/components/workspaces/WorkspaceReviewHistory';
import { repositoryBranch, repositoryBranchRoute } from '@/domain/project/repoPath';
import { isRetiredRepositoryLocation } from '@/domain/project/repositoryLocation';
import { schemaDocumentScope } from '@/domain/schemas/schemaDocumentRoute';
import { usePrefetchPullRequestList } from '@/hooks/projects/usePrefetchPullRequestList';
import { useRepositoryAddress } from '@/hooks/projects/useRepositoryAddress';
import { useSessionReadEpoch, useSessionUserId } from '@/hooks/shared/useSession';
import type { SchemaDocumentStartup } from '@/server/schemaDocument';
import {
  apiProjectToSummary,
  type DirectoryStateEntry,
  useProjectStore,
} from '@/store/projectStore';
import {
  beginSchemaDocumentTiming,
  ensureSettingsNavigationTiming,
  markNavigationTiming,
} from '@/utils/navigationTiming';

/** Only a refused read takes the project's name and tabs away. Any other failure keeps them. */
function isAccessError(error?: Error | null) {
  return (
    !!error &&
    'code' in error &&
    ['UNAUTHORIZED', 'FORBIDDEN', 'SESSION_NOT_CURRENT', 'NOT_FOUND'].includes(String(error.code))
  );
}

function RepositoryNavigationShell({
  children,
  project,
  view,
  pathname,
  query,
}: {
  children: ReactNode;
  project: ProjectShellProject;
  view: string;
  pathname: string;
  query: URLSearchParams;
}) {
  const detail = useRepositoryProjectDetail(project.id ?? null);
  const storedProject = useProjectStore(
    (state) =>
      (project.id && state.details[project.id]) ||
      state.projects.find((item) => item.id === project.id)
  );
  if (isAccessError(detail.error)) return children;

  const activeTab = resolveProjectRouteTab(view || null, query);
  const summary = storedProject ?? detail.project;
  return (
    <ProjectShell
      activeTab={activeTab}
      branch={repositoryBranch(pathname, query)}
      hideUnknownVisibility
      immersive={
        activeTab === 'schemas' || (activeTab === 'browse' && query.get('schemaView') === 'release')
      }
      pageTitle={null}
      project={
        summary?.canonical_path === project.canonical_path ? { ...project, ...summary } : project
      }
      workspaceId={query.get('workspace')}
    >
      <ProjectShellLayoutContext.Provider value>{children}</ProjectShellLayoutContext.Provider>
    </ProjectShell>
  );
}

function RepositoryLayoutContent({
  children,
  userId,
  startup,
  startupEpoch,
}: {
  children: ReactNode;
  userId: string | null;
  startup?: Promise<SchemaDocumentStartup | undefined>;
  startupEpoch: number;
}) {
  const { owner, name, creating, organizationSettings } = useRepositoryRouteParams();
  const { pathname, params: query } = useWorkspaceLocation();
  const suffix = `/${pathname.split('/').slice(3).join('/')}`;
  const retired = isRetiredRepositoryLocation(suffix, query);
  const settings = !organizationSettings && !retired && suffix.replace(/\/$/, '') === '/settings';
  useEffect(() => {
    if (settings) ensureSettingsNavigationTiming();
  }, [settings, pathname]);
  const entry = useProjectStore((state) => state.directoryStateEntry);
  const readEpoch = useSessionReadEpoch();
  const queryString = query.toString();
  const document = startup ? use(startup) : undefined;
  const startupPath = document?.address.canonical_path;
  const location = `${pathname}${queryString ? `?${queryString}` : ''}`;
  const sameDocument =
    document && schemaDocumentScope(document.location) === schemaDocumentScope(location);
  const [leftDocument, setLeftDocument] = useState(false);
  useEffect(() => {
    if (document && !sameDocument) setLeftDocument(true);
  }, [document, sameDocument]);
  const authorizedStartup =
    document?.userId === userId &&
    startupEpoch === readEpoch &&
    startupPath &&
    (pathname === startupPath || pathname.startsWith(`${startupPath}/`))
      ? document
      : undefined;
  const initial = !leftDocument && sameDocument ? authorizedStartup : undefined;
  const startupRequestId = initial?.requestId;
  useLayoutEffect(() => {
    if (startupRequestId) beginSchemaDocumentTiming(startupRequestId);
  }, [startupRequestId]);
  const initialProject = useMemo(
    () => initial && apiProjectToSummary({ ...initial.project, metadata: undefined }),
    [initial]
  );
  const incoming = useMemo(
    () =>
      entry &&
      entry.userId === userId &&
      entry.readEpoch === readEpoch &&
      entry.project.canonical_path === pathname &&
      !queryString &&
      entry.expiresAt > Date.now()
        ? entry
        : undefined,
    [entry, pathname, queryString, userId, readEpoch]
  );
  const [claimedEntry, setClaimedEntry] = useState<DirectoryStateEntry>();
  const opening =
    incoming ??
    (claimedEntry?.project.canonical_path === pathname && claimedEntry.readEpoch === readEpoch
      ? claimedEntry
      : undefined);
  useEffect(() => {
    if (incoming) {
      setClaimedEntry(incoming);
      if (useProjectStore.getState().directoryStateEntry === incoming)
        useProjectStore.setState({ directoryStateEntry: null });
    } else if (!opening && claimedEntry) {
      setClaimedEntry(undefined);
    }
  }, [claimedEntry, incoming, opening]);
  const lookup = useRepositoryAddress(
    owner,
    name,
    !creating && !organizationSettings && !retired,
    opening?.address,
    authorizedStartup?.address
  );
  const address = lookup.current?.address;
  useEffect(() => {
    if (settings && address && !address.redirect) markNavigationTiming('settings', 'address');
  }, [settings, address]);
  const addressMatchesEntry =
    address &&
    !address.redirect &&
    address.project_id === opening?.project.id &&
    address.canonical_path === pathname;
  const directoryStateEntry = addressMatchesEntry ? opening : undefined;
  const detailProjectId = address?.project_id ?? (!lookup.current ? opening?.project.id : null);
  const canonical = address?.canonical_path;
  const branchRoute = repositoryBranchRoute(suffix);
  const viewSuffix = branchRoute?.suffix ?? suffix.replace(/\/$/, '');
  const projectId =
    address && canonical && (pathname === canonical || pathname.startsWith(`${canonical}/`))
      ? address.project_id
      : null;
  const liveWorkspace =
    viewSuffix === '/workspaces' &&
    !query.has('reviewSnapshot') &&
    query.get('reviewPane') !== 'checks';
  const legacyFixed =
    (viewSuffix === '/workspaces' || (!viewSuffix && query.get('tab') === 'workspaces')) &&
    (query.has('reviewSnapshot') || query.get('reviewPane') === 'checks');
  // A retained live inventory subscribes to focus and realtime events. A direct Review
  // must release it even when it follows a visit to Workspace in the very same tab.
  const fixedAddress = legacyFixed || /^\/(reviews\/|changes(?:\/|$))/.test(viewSuffix);
  const shellBranch =
    viewSuffix === '/workspace-shell' ? (repositoryBranch(pathname, query) ?? 'main') : undefined;
  const viewNeedsData =
    (!legacyFixed && ['', '/state', '/schemas'].includes(viewSuffix)) ||
    liveWorkspace ||
    !!shellBranch;
  const earlySchemaRead =
    viewSuffix === '/schemas' &&
    !address?.redirect &&
    !query.has('candidate') &&
    query.get('schemaView') !== 'review';
  const view = viewSuffix.slice(1);
  usePrefetchPullRequestList(
    view === 'pull-requests' && address && !address.redirect && !query.get('pr') ? projectId : null
  );
  // Old Workspace links and fixed reviews keep the shared frame under the Workspace tab.
  const hasProjectTab =
    !view ||
    view === 'workspaces' ||
    view === 'pull-requests' ||
    view === 'settings' ||
    PROJECT_TABS.some((tab) => getProjectTabSegment(tab.id) === view);
  const knownProject = useProjectStore(
    (state) =>
      Object.values(state.details).find((item) => item.canonical_path === `/${owner}/${name}`) ??
      state.projects.find((item) => item.canonical_path === `/${owner}/${name}`)
  );
  const navigationProject =
    hasProjectTab && !creating && !organizationSettings && !retired
      ? address && projectId && !address.redirect
        ? {
            id: projectId,
            name: address.name,
            namespace: address.namespace,
            canonical_path: address.canonical_path,
            path_status: address.path_status,
          }
        : !lookup.current && opening
          ? opening.project
          : isAccessError(lookup.current?.error)
            ? undefined
            : (!lookup.current && knownProject) || addressedRepository(owner, name)
      : undefined;

  return (
    <RepositoryAddressContext.Provider
      value={{ ...lookup, directoryStateEntry: lookup.current ? directoryStateEntry : opening }}
    >
      <ProjectDetailProvider
        projectId={detailProjectId ?? null}
        settings={settings}
        deferStats={settings || ['checks', 'pull-requests', 'reviews'].includes(view)}
        initialProject={initialProject}
      >
        <RepositoryViewData
          active={viewNeedsData}
          initialSchema={initial}
          projectId={fixedAddress ? null : projectId}
          stateBranch={
            ['', '/state'].includes(viewSuffix) && !query.get('commit')
              ? (repositoryBranch(pathname, query) ?? 'main')
              : undefined
          }
          schemaBranch={
            earlySchemaRead ? (repositoryBranch(pathname, query) ?? undefined) : undefined
          }
          schemaWorkspaceId={earlySchemaRead ? (query.get('workspace') ?? undefined) : undefined}
          scopeToBranch={!!shellBranch}
          workspaceBranch={
            shellBranch ??
            (liveWorkspace && !query.get('workspace')
              ? (repositoryBranch(pathname, query) ?? undefined)
              : undefined)
          }
        >
          {navigationProject ? (
            <RepositoryNavigationShell
              project={initialProject ?? navigationProject}
              view={view}
              pathname={pathname}
              query={new URLSearchParams(queryString)}
            >
              {children}
            </RepositoryNavigationShell>
          ) : (
            children
          )}
        </RepositoryViewData>
      </ProjectDetailProvider>
    </RepositoryAddressContext.Provider>
  );
}

export default function RepositoryLayoutClient({
  startup,
  children,
}: {
  startup?: Promise<SchemaDocumentStartup | undefined>;
  children: ReactNode;
}) {
  const userId = useSessionUserId();
  const startupEpoch = useRef(useSessionReadEpoch());
  return (
    <Suspense fallback={null}>
      <WorkspaceReviewHistory>
        <RepositoryLayoutContent
          key={userId}
          userId={userId}
          startup={startup}
          startupEpoch={startupEpoch.current}
        >
          {children}
        </RepositoryLayoutContent>
      </WorkspaceReviewHistory>
    </Suspense>
  );
}
