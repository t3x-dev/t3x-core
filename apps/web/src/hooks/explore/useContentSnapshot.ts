'use client';
import { fetchContentPage, fetchContentSnapshot } from '@/infrastructure/contentSnapshots';
import { useExplorePage, useExploreResource } from './useExploreData';
export function useContentSnapshot(snapshotId: string) {
  return useExploreResource(fetchContentSnapshot, snapshotId);
}

export function useContentCatalog(query: string, enabled = true) {
  return useExplorePage(fetchContentPage, query, enabled, (item) => item.snapshotId);
}
