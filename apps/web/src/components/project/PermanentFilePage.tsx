'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { ErrorMessage, LoadingSpinner } from '@/components/layout/ApiStatus';
import { Button } from '@/components/ui/button';
import { repositoryObjectHref } from '@/domain/project/objectLocation';
import { stateAddress } from '@/domain/project/stateNodeHistory';
import { useProjectFile } from '@/hooks/projects/useProjectFile';

/** Opens a file where it is today, from the path it had in one Commit. */
export function PermanentFilePage({
  projectId,
  repositoryPath,
  commit,
  path,
}: {
  projectId: string;
  repositoryPath: string;
  commit: string;
  path: string;
}) {
  const router = useRouter();
  const file = useProjectFile(projectId, path, commit);
  const field = (at: string) => new URLSearchParams({ view: 'structure', field: stateAddress(at) });
  const current = file.data?.path ? `${repositoryPath}?${field(file.data.path)}` : null;
  useEffect(() => {
    if (current) router.replace(current, { scroll: false });
  }, [current, router]);
  if (file.error) return <ErrorMessage error={file.error} onRetry={file.refetch} />;
  if (!file.data || current) return <LoadingSpinner message="Finding this file…" />;
  return (
    <div className="flex flex-col items-center gap-4 p-8 text-center">
      <h1 className="font-medium">This file is not on main</h1>
      <p className="text-sm text-muted-foreground">
        <code>{path}</code> was removed, or its change has not been merged yet.
      </p>
      <Button asChild variant="outline">
        <Link href={repositoryObjectHref(repositoryPath, 'commits', commit, field(path))}>
          Open it as it was in commit #{commit}
        </Link>
      </Button>
    </div>
  );
}
