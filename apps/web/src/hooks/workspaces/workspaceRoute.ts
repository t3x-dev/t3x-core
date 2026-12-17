import { usePathname } from 'next/navigation';
import { createContext, useContext, useLayoutEffect } from 'react';
import { getCanonicalRepositoryPath } from '@/domain/project/repoPath';

export interface WorkspaceRoute {
  query: string;
  repositoryPath?: string;
  // Only the pending editor may replace the visible editor.
  reveal?: () => void;
}

export const WorkspaceRouteContext = createContext<WorkspaceRoute | null>(null);

export function useWorkspaceRepositoryPath() {
  const path = usePathname();
  const route = useContext(WorkspaceRouteContext);
  return route ? route.repositoryPath : getCanonicalRepositoryPath(path);
}

export function useWorkspaceReady(ready: boolean) {
  const reveal = useContext(WorkspaceRouteContext)?.reveal;
  useLayoutEffect(() => {
    if (ready) reveal?.();
  }, [ready, reveal]);
}
