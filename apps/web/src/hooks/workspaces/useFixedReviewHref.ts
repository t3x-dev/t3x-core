import type { ReviewSnapshotV1 } from '@t3x-dev/api-client';
import { useCallback } from 'react';
import { workspaceReviewHref } from '@/domain/workspaces/reviewNavigation';
import { useRepositoryObjectAddressResolver } from '@/hooks/projects/useRepositoryObjectAddress';
import { ApiError } from '@/infrastructure/core';

export function useFixedReviewHref(repositoryPath?: string) {
  const resolveAddress = useRepositoryObjectAddressResolver();
  return useCallback(
    async (snapshot: ReviewSnapshotV1, pane?: string | null) => {
      const address =
        repositoryPath && /^rvs_[0-9a-f]{32}$/.test(snapshot.snapshotId)
          ? await resolveAddress(snapshot.projectId, 'review', snapshot.snapshotId).catch(
              (error: unknown) => {
                if (error instanceof ApiError && error.code === 'NOT_FOUND') return null;
                throw error;
              }
            )
          : null;
      return workspaceReviewHref(snapshot.projectId, snapshot.workspaceId, {
        snapshotId: snapshot.snapshotId,
        snapshotNumber: address?.number,
        repositoryPath: address ? repositoryPath : undefined,
        branch: snapshot.review.precondition.refName,
        pane,
      });
    },
    [repositoryPath, resolveAddress]
  );
}
