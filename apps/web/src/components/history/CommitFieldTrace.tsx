'use client';

import { useCallback } from 'react';
import { historyCommitHref } from '@/domain/project/objectLocation';
import { getProjectIdHistoryPath } from '@/domain/project/repoPath';
import { useCommitByHash } from '@/hooks/commits/useCommitByHash';
import type { ApiCommit } from '@/types/api';
import { StateNodeHistoryPanel } from './StateNodeHistoryPanel';

const positions = new Map<string, { focus: string; scanned: number; scroll?: number }>();

/** Start at the inspected revision even when the value was deleted there. */
export function CommitFieldTrace({
  commit,
  path,
  repositoryPath,
  returnTo,
  onBack,
  parent,
}: {
  commit: ApiCommit;
  path: string;
  repositoryPath?: string;
  returnTo: string;
  onBack: () => void;
  parent: ApiCommit | null;
}) {
  const { loadCommit } = useCommitByHash();
  const readParent = useCallback(
    (hash: string, projectId: string) =>
      parent?.hash === hash && parent.project_id === projectId
        ? Promise.resolve(parent)
        : loadCommit(hash, projectId),
    [parent, loadCommit]
  );
  const key = JSON.stringify([commit.project_id, commit.hash, path]);
  const location = getProjectIdHistoryPath(commit.project_id, {
    repositoryPath,
    field: path,
    returnTo,
  });
  return (
    <StateNodeHistoryPanel
      key={key}
      commit={commit}
      path={path}
      name={path.split('/').at(-1) || path}
      onBack={onBack}
      field={{
        ...positions.get(key),
        readParent,
        href: (revision) =>
          revision.hash === commit.hash ? undefined : historyCommitHref(location, revision),
        remember: (focus, scanned, scroll) => {
          positions.delete(key);
          positions.set(key, { focus, scanned, scroll });
          if (positions.size > 24) positions.delete(positions.keys().next().value!);
        },
      }}
    />
  );
}
