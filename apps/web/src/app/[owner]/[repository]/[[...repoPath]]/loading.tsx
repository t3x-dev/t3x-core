'use client';

import { useContext } from 'react';
import { LoadingSpinner } from '@/components/layout/ApiStatus';
import { ProjectShellLayoutContext } from '@/components/project/ProjectShellLayoutContext';
import workbench from '@/components/project/RepositoryWorkbench.module.css';
import { Skeleton } from '@/components/ui/skeleton';

export default function Loading() {
  const hasRepositoryShell = useContext(ProjectShellLayoutContext);
  if (!hasRepositoryShell) return <LoadingSpinner message="Loading repository view..." />;

  return (
    <div
      className="mx-auto w-full max-w-[var(--repo-page-max-width)] px-[var(--project-page-gutter)] pt-[var(--repo-frame-top)]"
      data-repository-view-pending=""
    >
      <output className="sr-only">Loading view…</output>
      <div aria-hidden="true" className={`${workbench.primary} min-h-36 space-y-3 p-4`}>
        <Skeleton className="mb-5 h-5 w-36 bg-[var(--stroke-default)] motion-reduce:animate-none" />
        <Skeleton className="h-4 w-3/4 bg-[var(--stroke-default)] motion-reduce:animate-none" />
        <Skeleton className="h-4 w-1/2 bg-[var(--stroke-default)] motion-reduce:animate-none" />
      </div>
    </div>
  );
}
