import type { StateExportArtifact } from '@t3x-dev/api-client';
import { useEffect, useState } from 'react';
import { ApiError } from '@/infrastructure/core';
import { downloadStateExport, fetchStateExport } from '@/infrastructure/stateExport';

export type StateShareFormat = 'html' | 'markdown' | 'yaml';
type ShareResult = { format: StateShareFormat } & (
  | { artifact: StateExportArtifact }
  | { error: string }
);

async function readShareFile(
  projectId: string,
  digest: string,
  format: StateShareFormat,
  signal: AbortSignal
) {
  try {
    return await fetchStateExport(projectId, digest, format, 'document', signal);
  } catch (cause) {
    // A plain file cannot hold relations or two fields with one name. The full file can.
    if (format !== 'yaml' || !(cause instanceof ApiError) || cause.code !== 'INVALID_REQUEST')
      throw cause;
    return fetchStateExport(projectId, digest, format, 'full-state-value', signal);
  }
}

/** The file for one committed version, in the format on screen. */
export function useStateShare(projectId: string, digest: string, format: StateShareFormat) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<ShareResult | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    readShareFile(projectId, digest, format, controller.signal).then(
      (artifact) => {
        if (!controller.signal.aborted) setResult({ format, artifact });
      },
      () => {
        if (!controller.signal.aborted) {
          setResult({ format, error: 'Could not load this version. Try again.' });
        }
      }
    );
    return () => controller.abort();
  }, [projectId, digest, format, attempt]);

  const current = result?.format === format ? result : null;
  return {
    artifact: current && 'artifact' in current ? current.artifact : null,
    error: current && 'error' in current ? current.error : null,
    retry() {
      setResult(null);
      setAttempt((value) => value + 1);
    },
    download: downloadStateExport,
  };
}
