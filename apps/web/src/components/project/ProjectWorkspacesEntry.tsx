'use client';

import { type ComponentProps, lazy, Suspense } from 'react';
import { LoadingSpinner } from '@/components/layout/ApiStatus';

const loadWorkspaces = () => import('./ProjectWorkspacesTab');
const Workspaces = lazy(() =>
  loadWorkspaces().then(({ ProjectWorkspacesTab }) => ({ default: ProjectWorkspacesTab }))
);

export function preloadProjectWorkspaces() {
  void loadWorkspaces().catch(() => {});
}

export function ProjectWorkspacesEntry(props: ComponentProps<typeof Workspaces>) {
  return (
    <Suspense fallback={<LoadingSpinner message="Loading Workspace…" />}>
      <Workspaces {...props} />
    </Suspense>
  );
}
