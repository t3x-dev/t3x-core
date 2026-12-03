'use client';
import { fetchContentSnapshot } from '@/infrastructure/contentSnapshots';
import { useExploreResource } from './useExploreData';
export function useContentSnapshot(snapshotId: string) {
  return useExploreResource(fetchContentSnapshot, snapshotId);
}
