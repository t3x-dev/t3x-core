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

interface Bookmark {
  key: string;
  position: ReadingPosition | null;
  seen: Set<string>;
}

function itemId({ path, field }: ReadingPosition) {
  return JSON.stringify([path, field]);
}

function readBookmark(key: string): Bookmark {
  const empty = { key, position: null, seen: new Set<string>() };
  try {
    const raw = JSON.parse(window.sessionStorage.getItem(key) ?? 'null');
    if (typeof raw?.path !== 'string' || (raw.field !== undefined && typeof raw.field !== 'string'))
      return empty;
    return {
      key,
      position: { path: raw.path, field: raw.field },
      seen: new Set(
        Array.isArray(raw.seen) ? raw.seen.filter((id: unknown) => typeof id === 'string') : []
      ),
    };
  } catch {
    return empty;
  }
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
  const [saved, setSaved] = useState<Bookmark | null>(null);
  useEffect(() => {
    setSaved(key ? readBookmark(key) : null);
  }, [key]);

  // Every changed field is an item. A presence-only change has one row of its own.
  const { items, locations, hasObjects } = useMemo(() => {
    const locations = new Map<string, ReadingPosition>();
    const items: ReadingPosition[] = [];
    let hasObjects = false;
    for (const node of review?.nodes ?? []) {
      const path = { path: node.path };
      locations.set(itemId(path), path);
      const fields = changedSlots(node);
      if (!fields.length) {
        items.push(path);
        hasObjects = true;
      }
      for (const slot of fields) {
        const item = { ...path, field: slot.key };
        locations.set(itemId(item), item);
        items.push(item);
      }
    }
    return { items, locations, hasObjects };
  }, [review]);

  const current = key === saved?.key ? saved : null;
  const position = current?.position ? (locations.get(itemId(current.position)) ?? null) : null;
  const seen = useMemo(
    () => new Set(items.map(itemId).filter((id) => current?.seen.has(id))),
    [items, current]
  );
  const save = useCallback(
    (next: ReadingPosition, toggle: boolean) => {
      if (!key) return;
      const id = itemId(next);
      const position = locations.get(id);
      if (!position) return;
      const marked = new Set(seen);
      if (toggle) {
        if (marked.has(id)) marked.delete(id);
        else marked.add(id);
      }
      setSaved({ key, position, seen: marked });
      try {
        window.sessionStorage.setItem(key, JSON.stringify({ ...position, seen: [...marked] }));
      } catch {
        // Keep all in-page navigation and marks when storage is blocked.
      }
    },
    [key, locations, seen]
  );

  const start = !position
    ? 0
    : position.field === undefined
      ? items.findIndex((item) => item.path === position.path)
      : items.indexOf(position) + 1;
  const unread = (item: ReadingPosition) => !seen.has(itemId(item));
  const nextUnread =
    items.find((item, index) => index >= start && unread(item)) ?? items.find(unread);
  return {
    ready: !!current,
    position,
    select: (next: ReadingPosition) => save(next, false),
    toggle: (next: ReadingPosition) => save(next, true),
    isRead: (item: ReadingPosition) => seen.has(itemId(item)),
    nextUnread,
    count: seen.size,
    total: items.length,
    unit: hasObjects
      ? items.length === 1
        ? 'item'
        : 'items'
      : items.length === 1
        ? 'field'
        : 'fields',
  };
}

export type PullRequestReading = ReturnType<typeof usePullRequestReading>;
