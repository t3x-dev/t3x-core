'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { createContext, type ReactNode, useContext, useMemo } from 'react';
import { getCanonicalRepositoryPath } from '@/domain/project/repoPath';
import { workspaceReviewHref } from '@/domain/workspaces/reviewNavigation';
import { useSessionReadEpoch, useSessionUserId } from '@/hooks/shared/useSession';
import { WorkspaceRouteContext } from '@/hooks/workspaces/workspaceRoute';
import type { ReviewTarget } from './useDraftReviewPreparation';

interface ReviewEntry {
  projectId: string;
  workspaceId: string;
  target: ReviewTarget;
  pathname: string;
  query: string;
  href: string;
}

interface ReviewHistory {
  inline?: ReviewEntry;
  open: (projectId: string, workspaceId: string, target: ReviewTarget) => void;
  leave: () => void;
  replace: (href: string) => void;
}

const Context = createContext<ReviewHistory | null>(null);
export function useReviewHistory() {
  return useContext(Context);
}

/** Only an entry created by this live Workspace can keep Compose behind a fixed address.
 * A copy, reload or new session has no such entry and resolves just the addressed Review.
 * Browser history holds an opaque key, never the Draft, permissions or decision evidence. */
export function WorkspaceReviewHistory({ children }: { children: ReactNode }) {
  const user = useSessionUserId();
  const epoch = useSessionReadEpoch();
  const entries = useMemo(() => new Map<string, ReviewEntry>(), [user, epoch]);
  const path = usePathname();
  const query = useSearchParams().toString();
  const location = path + (query ? '?' + query : '');
  const key = typeof window === 'undefined' ? undefined : window.history.state?.t3xReview;
  const candidate = entries.get(key);
  const inline = candidate?.href === location ? candidate : undefined;

  const history = useMemo<ReviewHistory>(
    () => ({
      inline,
      open(projectId, workspaceId, target) {
        if (
          inline?.projectId === projectId &&
          inline.workspaceId === workspaceId &&
          inline.target.snapshotId === target.snapshotId
        )
          return;
        const pathname = inline?.pathname ?? path;
        const params = new URLSearchParams(inline?.query ?? query);
        params.set('workspaceMode', 'compose');
        params.delete('reviewPane');
        params.delete('workspaceTool');
        const href = workspaceReviewHref(projectId, workspaceId, {
          repositoryPath: getCanonicalRepositoryPath(pathname),
          snapshotId: target.snapshotId,
          snapshotNumber: target.number,
          branch: target.refName,
          pane: 'changes',
        });
        const id = crypto.getRandomValues(new Uint32Array(4)).join('-');
        entries.set(id, {
          projectId,
          workspaceId,
          target,
          pathname,
          query: params.toString(),
          href,
        });
        window.history.pushState({ t3xReview: id }, '', href);
      },
      leave() {
        if (inline && window.history.state?.t3xReview === key)
          window.history.pushState(null, '', inline.pathname + '?' + inline.query);
      },
      replace(href) {
        if (!inline || href === inline.href || window.history.state?.t3xReview !== key) return;
        entries.set(key, { ...inline, href });
        window.history.replaceState({ t3xReview: key }, '', href);
      },
    }),
    [entries, inline, key, path, query]
  );
  return <Context.Provider value={history}>{children}</Context.Provider>;
}

/** Routing and branch selection use the mounted Workspace's address while its tool is open. */
export function useWorkspaceLocation() {
  const pathname = usePathname();
  const params = useSearchParams();
  const inline = useReviewHistory()?.inline;
  const route = useContext(WorkspaceRouteContext);
  return useMemo(
    () =>
      route
        ? { pathname: inline?.pathname ?? pathname, params: new URLSearchParams(route.query) }
        : inline
          ? { pathname: inline.pathname, params: new URLSearchParams(inline.query) }
          : { pathname, params },
    [pathname, params, inline, route?.query]
  );
}
