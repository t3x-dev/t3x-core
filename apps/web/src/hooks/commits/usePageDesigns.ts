import type { PageDesigns } from '@t3x-dev/api-client';
import { useEffect, useState } from 'react';
import {
  approvePageDesign,
  fetchPageDesigns,
  removePageDesign,
} from '@/infrastructure/pageDesigns';

const NONE: PageDesigns = { approved: null, proposed: null };

/** The page designs of a project, filled from one version. The simple page works without them. */
export function usePageDesigns(projectId: string, digest: string) {
  const [designs, setDesigns] = useState<PageDesigns | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setDesigns(null);
    const controller = new AbortController();
    fetchPageDesigns(projectId, digest, controller.signal).then(
      (found) => {
        if (!controller.signal.aborted) setDesigns(found);
      },
      () => {
        if (!controller.signal.aborted) setDesigns(NONE);
      }
    );
    // An app may propose a design in another window, so look again when the person comes back.
    const lookAgain = () => {
      if (document.visibilityState !== 'visible') return;
      fetchPageDesigns(projectId, digest, controller.signal).then(
        (found) => {
          if (!controller.signal.aborted) setDesigns(found);
        },
        () => {
          // What was read before stays on screen.
        }
      );
    };
    document.addEventListener('visibilitychange', lookAgain);
    return () => {
      controller.abort();
      document.removeEventListener('visibilitychange', lookAgain);
    };
  }, [projectId, digest]);

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch {
      setError('That did not work. The design may have changed, so look at it again.');
    }
    try {
      setDesigns(await fetchPageDesigns(projectId, digest));
    } catch {
      setError('Could not load the designs. Close this and open it again.');
    } finally {
      setBusy(false);
    }
  }

  return {
    /** Null until they are read. */
    designs,
    error,
    busy,
    reload: () => run(async () => {}),
    approve: (design: string) => run(() => approvePageDesign(projectId, design)),
    remove: (status: 'proposed' | 'approved', design: string) =>
      run(() => removePageDesign(projectId, status, design)),
  };
}
