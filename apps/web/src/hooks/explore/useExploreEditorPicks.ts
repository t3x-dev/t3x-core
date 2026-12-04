'use client';
import { fetchExploreEditorPicks } from '@/infrastructure/exploreEditorPicks';
import { useExploreResource } from './useExploreData';
export function useExploreEditorPicks(type: string, enabled: boolean) {
  return useExploreResource(fetchExploreEditorPicks, type, enabled);
}
