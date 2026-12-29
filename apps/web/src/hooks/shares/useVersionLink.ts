import { useEffect, useState } from 'react';
import { createShareLink, listShareLinks, revokeShareLink } from '@/infrastructure/misc';
import type { ShareLink } from '@/types/api';

/** The public link of one committed version. Turning it off ends every link this version has. */
export function useVersionLink(projectId: string, digest: string) {
  const [attempt, setAttempt] = useState(0);
  const [links, setLinks] = useState<ShareLink[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true;
    listShareLinks('commit', digest).then(
      (found) => {
        if (current) setLinks(found.filter((link) => link.project_id === projectId));
      },
      () => {
        if (current) setFailed(true);
      }
    );
    return () => {
      current = false;
    };
  }, [projectId, digest, attempt]);

  async function run(action: () => Promise<void>, message: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch {
      setError(message);
    } finally {
      setBusy(false);
    }
  }

  return {
    status: failed ? 'failed' : links ? 'ready' : 'loading',
    link: links?.[0] ?? null,
    error,
    busy,
    create: () =>
      run(
        async () => setLinks([await createShareLink('commit', digest, projectId)]),
        'Could not create the link. Try again.'
      ),
    revoke: () =>
      run(async () => {
        for (const link of links ?? []) {
          await revokeShareLink(link.id);
          setLinks((rest) => rest?.filter((item) => item.id !== link.id) ?? null);
        }
      }, 'Could not turn the link off. It may still work, so try again.'),
    retry() {
      setFailed(false);
      setAttempt((value) => value + 1);
    },
  } as const;
}
