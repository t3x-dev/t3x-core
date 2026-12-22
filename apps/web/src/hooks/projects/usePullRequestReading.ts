'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  type ApiPullRequestMergeReview,
  changedSlots,
} from '@/domain/project/pullRequestMergeReview';
import { useSessionUserId } from '@/hooks/shared/useSession';

export interface ReadingPosition {
  path: string;
  field?: string;
}

function validPosition(
  value: unknown,
  review: ApiPullRequestMergeReview
): value is ReadingPosition {
  if (!value || typeof value !== 'object' || !('path' in value)) return false;
  const node = review.nodes.find((item) => item.path === value.path);
  if (!node) return false;
  return (
    !('field' in value) ||
    value.field === undefined ||
    changedSlots(node).some((slot) => slot.key === value.field)
  );
}

/** Personal navigation only. Never restore content or a merge decision from the browser. */
export function usePullRequestReading(
  projectId: string | undefined,
  number: number,
  review: ApiPullRequestMergeReview | null
) {
  const user = useSessionUserId();
  const key =
    projectId && review
      ? JSON.stringify([
          't3x.pr-reading.v1',
          user,
          projectId,
          number,
          review.source_commit_id,
          review.target_commit_id,
          review.merge_base_commit_id,
        ])
      : null;
  const [saved, setSaved] = useState<{ key: string; position: ReadingPosition } | null>(null);
  useEffect(() => {
    if (!key) return;
    try {
      const position = JSON.parse(window.sessionStorage.getItem(key) ?? 'null');
      setSaved(position ? { key, position } : null);
    } catch {
      // The comparison remains usable when storage is unavailable.
    }
  }, [key]);
  const position = useMemo(
    () =>
      saved && key === saved.key && review && validPosition(saved.position, review)
        ? saved.position
        : null,
    [key, review, saved]
  );
  const select = useCallback(
    (next: ReadingPosition) => {
      if (!key || !review || !validPosition(next, review)) return;
      setSaved({ key, position: next });
      try {
        window.sessionStorage.setItem(key, JSON.stringify(next));
      } catch {
        // The current page keeps its place.
      }
    },
    [key, review]
  );
  return { position, select };
}

export type PullRequestReading = ReturnType<typeof usePullRequestReading>;
