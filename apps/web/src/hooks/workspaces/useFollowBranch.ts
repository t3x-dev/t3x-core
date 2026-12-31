import { useEffect, useRef, useState } from 'react';
import type { useComposeActivity } from './useComposeActivity';

type Activity = Pick<
  ReturnType<typeof useComposeActivity>,
  'view' | 'newActivity' | 'loadLatest' | 'prepareReconciliation' | 'reconciliationPreview'
>;

/**
 * Brings a draft with edits to the newest commit of its branch, and keeps the edits. When the
 * branch and the draft changed the same value, it stops there, because only a person can choose.
 */
export function useFollowBranch({
  activity,
  ready,
  adopt,
}: {
  activity: Activity;
  /** Nothing else is being written, and the person may edit. */
  ready: boolean;
  /** Takes over the prepared comparison. It answers whether that worked. */
  adopt: () => Promise<boolean>;
}) {
  const { view, newActivity, loadLatest, prepareReconciliation } = activity;
  const [state, setState] = useState<{
    place: string;
    step: 'busy' | 'asks' | 'failed' | 'done';
  }>();
  const asked = useRef<string>(undefined);
  // An open draft learns about a new commit before it shows it.
  const seen = newActivity ?? view;
  const head = seen?.synchronization?.required ? seen.synchronization.currentRefHead : undefined;
  const loaded = !newActivity;
  const place =
    seen && head !== undefined
      ? JSON.stringify([seen.basis.refHead, head, seen.workspaceRevision, loaded])
      : undefined;
  useEffect(() => {
    if (!place || !ready || asked.current === place) return;
    asked.current = place;
    if (!loaded) {
      // The page owns the error of this read and offers to refresh.
      void loadLatest().catch(() => undefined);
      return;
    }
    setState({ place, step: 'busy' });
    void prepareReconciliation().then((preview) => {
      if (!preview) setState({ place, step: 'failed' });
      else if (preview.conflicts.length) setState({ place, step: 'asks' });
    });
  }, [place, ready, loaded, loadLatest, prepareReconciliation]);

  const preview = activity.reconciliationPreview;
  const taken = useRef<string>(undefined);
  const busy = state?.step === 'busy' && state.place === place;
  useEffect(() => {
    if (!busy || !place || !view || !preview || preview.conflicts.length) return;
    if (taken.current === place) return;
    taken.current = place;
    const fits =
      preview.refName === view.basis.refName &&
      preview.baseHead === view.basis.refHead &&
      preview.currentRefHead === head &&
      preview.workspaceRevision === view.workspaceRevision;
    if (!fits) return setState({ place, step: 'failed' });
    void adopt().then((done) => setState({ place, step: done ? 'done' : 'failed' }));
  }, [busy, place, head, view, preview, adopt]);

  const step = state?.step === 'done' || state?.place === place ? state?.step : undefined;
  return {
    /** The draft is being updated, or will be as soon as nothing else is written. */
    following: place !== undefined && step !== 'asks' && step !== 'failed',
    /** Both sides changed the same value. */
    asks: place !== undefined && step === 'asks',
    /** The draft was updated while this page was open. */
    followed: place === undefined && step === 'done',
  };
}
