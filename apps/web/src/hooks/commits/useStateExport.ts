import { useEffect, useRef, useState } from 'react';
import {
  downloadStateExport,
  fetchStateExport,
  supportsExactStateExport,
} from '@/infrastructure/stateExport';

export function useStateExport(projectId: string, commitDigest: string) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [downloaded, setDownloaded] = useState(false);
  const requestInFlight = useRef<AbortController | null>(null);
  useEffect(() => {
    setDownloaded(false);
    setError(null);
    setPending(false);
    return () => {
      requestInFlight.current?.abort();
      requestInFlight.current = null;
    };
  }, [projectId, commitDigest]);
  const supported = supportsExactStateExport(projectId, commitDigest);

  async function download(format: 'json' | 'yaml', scope: Parameters<typeof fetchStateExport>[3]) {
    if (requestInFlight.current || !supported) return;
    const request = new AbortController();
    requestInFlight.current = request;
    setPending(true);
    setError(null);
    setDownloaded(false);
    try {
      const artifact = await fetchStateExport(
        projectId,
        commitDigest,
        format,
        scope,
        request.signal
      );
      if (request.signal.aborted) return;
      downloadStateExport(artifact);
      setDownloaded(true);
    } catch (cause) {
      if (request.signal.aborted) return;
      setError(cause instanceof Error ? cause.message : 'Export failed. Try again.');
    } finally {
      if (requestInFlight.current === request) {
        requestInFlight.current = null;
        setPending(false);
      }
    }
  }

  return {
    pending,
    error,
    downloaded,
    supported,
    download,
    reset() {
      setError(null);
      setDownloaded(false);
    },
  };
}
