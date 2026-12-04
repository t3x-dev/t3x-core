import { useEffect } from 'react';
import { markNavigationTiming } from '@/utils/navigationTiming';

export function useNavigationReadyTiming(
  surface: Parameters<typeof markNavigationTiming>[0],
  dataReady: boolean
) {
  useEffect(() => {
    markNavigationTiming(surface, 'shell');
    if (!dataReady) return;
    markNavigationTiming(surface, 'data');
    const frame = requestAnimationFrame(() => markNavigationTiming(surface, 'ready'));
    return () => cancelAnimationFrame(frame);
  }, [surface, dataReady]);
}
