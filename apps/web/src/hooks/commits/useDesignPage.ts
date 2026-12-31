import { useEffect, useRef } from 'react';
import { create } from 'zustand';
import { ApiError } from '@/infrastructure/core';
import { type DesignChoices, generatePageDesign } from '@/infrastructure/pageDesigns';

type Progress = { state: 'working' } | { state: 'failed'; reason: string };

/** Kept outside the dialog, so that closing Share does not lose a design in progress. */
const useProgress = create<Record<string, Progress | undefined>>(() => ({}));

/** Why it stopped, when the person can do something about it. */
function reasonOf(error: unknown) {
  const code = error instanceof ApiError ? error.code : null;
  if (code === 'GENERATION_NOT_CONFIGURED' || code === 'RATE_LIMITED' || code === 'CONFLICT')
    return (error as ApiError).message;
  return 'Did not finish';
}

/** Let T3X design the page. `onReady` runs when the design waits for the person. */
export function useDesignPage(projectId: string, digest: string, onReady: () => void) {
  const progress = useProgress((all) => all[projectId]);
  const working = progress?.state === 'working';
  const wasWorking = useRef(working);
  const ready = useRef(onReady);
  ready.current = onReady;
  useEffect(() => {
    if (wasWorking.current && !progress) ready.current();
    wasWorking.current = working;
  }, [progress, working]);

  return {
    working,
    problem: progress?.state === 'failed' ? progress.reason : null,
    start: async (choices: DesignChoices) => {
      if (useProgress.getState()[projectId]?.state === 'working') return;
      const set = (next?: Progress) => useProgress.setState({ [projectId]: next });
      set({ state: 'working' });
      try {
        await generatePageDesign(projectId, digest, choices);
        set();
      } catch (error) {
        set({ state: 'failed', reason: reasonOf(error) });
      }
    },
  };
}
