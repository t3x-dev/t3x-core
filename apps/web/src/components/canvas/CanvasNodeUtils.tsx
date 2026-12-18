'use client';

import { useStore } from '@xyflow/react';
import { FilePlus, FileText, MessageSquare, Users } from 'lucide-react';
import type { ComponentType } from 'react';
import { useRef } from 'react';
import type { SourceType } from '@/types/nodes';

// Map canvas tone key to accent system key
export function getToneAccentKey(toneKey: string): 'commit' | 'pending' | 'branch' {
  switch (toneKey) {
    case 'main-latest':
    case 'main-history':
    case 'default':
      return 'commit';
    case 'branch-latest':
    case 'branch-history':
      return 'branch';
    case 'staging':
      return 'pending';
    default:
      return 'commit';
  }
}

// Source type icon mapping
export const SOURCE_ICONS: Record<
  SourceType,
  ComponentType<{ size?: number; className?: string }>
> = {
  conversation: MessageSquare,
  meeting: Users,
  file: FileText,
  evidence: FilePlus,
};

// Semantic zoom — 3-tier with hysteresis
// overview (dots) at very low zoom, default (cards), detail (expanded) at high zoom
export type ZoomTier = 'overview' | 'default' | 'detail';

export const OVERVIEW_ENTER = 0.35;
export const OVERVIEW_EXIT = 0.45;
const DETAIL_ENTER = 1.2;
const DETAIL_EXIT = 1.0;

export const constellationColors: Record<string, string> = {
  committed: 'var(--accent-commit)',
  staging: 'var(--accent-pending)',
  conversation: 'var(--accent-conversation)',
  leaf: 'var(--accent-leaf)',
};

export function useSemanticZoom(): ZoomTier {
  const zoom = useStore((s) => s.transform[2]);
  const tierRef = useRef<ZoomTier>('default');

  if (tierRef.current === 'overview' && zoom > OVERVIEW_EXIT) {
    tierRef.current = zoom > DETAIL_ENTER ? 'detail' : 'default';
  } else if (tierRef.current === 'default') {
    if (zoom < OVERVIEW_ENTER) tierRef.current = 'overview';
    else if (zoom > DETAIL_ENTER) tierRef.current = 'detail';
  } else if (tierRef.current === 'detail' && zoom < DETAIL_EXIT) {
    tierRef.current = zoom < OVERVIEW_ENTER ? 'overview' : 'default';
  }

  return tierRef.current;
}
