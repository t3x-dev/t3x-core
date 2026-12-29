'use client';
import type { ShowcaseItem } from '@t3x-dev/api-client';
import { useState } from 'react';
import {
  fetchExploreLikes,
  fetchExploreShowcase,
  saveExploreLike,
} from '@/infrastructure/exploreShowcase';
import { useExploreResource } from './useExploreData';

export function useExploreShowcase(enabled: boolean) {
  return useExploreResource(fetchExploreShowcase, 'showcase', enabled);
}

/** The likes of this person. A press shows at once, and goes back when it was not saved. */
export function useExploreLikes(scope: string, enabled: boolean) {
  const saved = useExploreResource(fetchExploreLikes, scope, enabled);
  const [pressed, setPressed] = useState<Record<string, { liked: boolean; likes: number }>>({});
  const read = (item: ShowcaseItem) =>
    pressed[item.id] ?? {
      liked: saved.data?.ids.includes(item.id) ?? false,
      likes: item.likes.total,
    };
  async function toggle(item: ShowcaseItem) {
    const before = read(item);
    const liked = !before.liked;
    const show = (value: typeof before) => setPressed((all) => ({ ...all, [item.id]: value }));
    show({ liked, likes: Math.max(0, before.likes + (liked ? 1 : -1)) });
    try {
      show(await saveExploreLike(item.id, liked));
    } catch {
      show(before);
    }
  }
  return { read, toggle };
}
