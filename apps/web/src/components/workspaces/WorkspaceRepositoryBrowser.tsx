import { ArrowLeft, ArrowRight, ExternalLink, RotateCw } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useEffect, useLayoutEffect, useState } from 'react';
import { getProjectTabLabel, projectTabHref } from '@/components/project/projectTabModel';
import { getCanonicalRepositoryPath, getProjectIdRepoPath } from '@/domain/project/repoPath';
import type { WorkspaceCandidate } from '@/types/workspaces';
import styles from './WorkspaceComposeSurface.module.css';
import type { RepositoryTool } from './WorkspaceDraftToolPanel';

// Navigation traverses this frame's entries only. history.back() can leave the parent Workspace.
type FrameNavigation = EventTarget & {
  canGoBack: boolean;
  canGoForward: boolean;
  back(): void;
  forward(): void;
};

export function WorkspaceRepositoryBrowser({
  tool,
  candidate,
  active,
  showTools,
}: {
  tool: RepositoryTool;
  candidate: Pick<WorkspaceCandidate, 'projectId' | 'targetBranch' | 'id'>;
  active: boolean;
  showTools: boolean;
}) {
  const canonical = getCanonicalRepositoryPath(usePathname());
  const repoPath = canonical ?? getProjectIdRepoPath(candidate.projectId);
  const src = projectTabHref(tool, {
    repoPath,
    settingsHref: `${repoPath}/settings`,
    projectIdNavigation: !canonical,
    branch: candidate.targetBranch,
    workspaceId: candidate.id,
  });
  const label = getProjectTabLabel(tool);
  const [page, setPage] = useState<Document | null>();
  const [location, setLocation] = useState({
    href: src,
    path: src.split('?')[0],
    back: false,
    forward: false,
  });
  const frameWindow = page?.defaultView as
    | (Window & { navigation?: FrameNavigation })
    | null
    | undefined;
  const navigation = frameWindow?.navigation;

  // Keep the display mode local to this document, including after in-frame navigation.
  useLayoutEffect(() => {
    if (page) page.documentElement.dataset.workspacePanel = showTools ? 'tools' : 'content';
  }, [page, showTools]);

  useEffect(() => {
    if (!page || !frameWindow) return;
    const sync = () => {
      if (!page.location) return;
      setLocation({
        href: page.location.href,
        path: page.location.pathname,
        back: navigation?.canGoBack ?? false,
        forward: navigation?.canGoForward ?? false,
      });
    };
    sync();
    const events = new AbortController();
    navigation?.addEventListener('currententrychange', sync, { signal: events.signal });
    frameWindow.addEventListener('popstate', sync, { signal: events.signal });
    frameWindow.addEventListener('hashchange', sync, { signal: events.signal });
    return () => events.abort();
  }, [page, frameWindow, navigation]);

  return (
    <section className={styles.repositoryBrowser} hidden={!active} aria-label={`${label} browser`}>
      <div className={styles.browserControls} hidden={!showTools && page !== null}>
        <button
          type="button"
          aria-label="Back"
          title="Back"
          disabled={!location.back || !navigation}
          onClick={() => navigation?.back()}
        >
          <ArrowLeft aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Forward"
          title="Forward"
          disabled={!location.forward || !navigation}
          onClick={() => navigation?.forward()}
        >
          <ArrowRight aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Reload page"
          title="Reload page"
          disabled={!page}
          onClick={() => page?.location.reload()}
        >
          <RotateCw aria-hidden="true" />
        </button>
        <span title={location.path}>{location.path}</span>
        <a
          href={location.href}
          target="_blank"
          rel="noopener noreferrer"
          title="Open in new tab"
          aria-label="Open page in new tab"
        >
          <ExternalLink aria-hidden="true" />
        </a>
      </div>
      {page === null && <output>This page cannot be displayed here. Open it in a new tab.</output>}
      <iframe
        data-repository-tool={tool}
        title={`${label} page`}
        src={src}
        allowFullScreen
        onLoad={(event) => setPage(event.currentTarget.contentDocument)}
      />
    </section>
  );
}
