import { useEffect, useState } from 'react';
import {
  buildStructuredStateDiff,
  type StructuredDiffChange,
} from '@/domain/diff/structuredStateDiff';
import { getApiCommit } from '@/infrastructure/commits';
import type { ApiCommit } from '@/types/api';

/** Compare the exact candidate revisions; never substitute a moving branch HEAD. */
export function usePullRequestChangePreview(
  projectId?: string,
  source?: string,
  base?: string | null
) {
  const key = projectId && source && base ? JSON.stringify([projectId, source, base]) : null;
  const [result, setResult] = useState<{
    key: string;
    changes: StructuredDiffChange[];
    error: string | null;
    head?: ApiCommit;
    baseline?: ApiCommit;
  } | null>(null);
  useEffect(() => {
    if (!key || !projectId || !source || !base) return;
    let cancelled = false;
    Promise.all([getApiCommit(source, projectId), getApiCommit(base, projectId)])
      .then(([head, baseline]) => {
        if (!head.content?.trees || !baseline.content?.trees)
          throw new Error('Field preview is unavailable for these revisions.');
        if (
          head.hash !== source ||
          baseline.hash !== base ||
          head.project_id !== projectId ||
          baseline.project_id !== projectId
        )
          throw new Error('The comparison returned a different project or revision.');
        const changes = buildStructuredStateDiff({
          baseline: baseline.content,
          head: head.content,
          literalValues: true,
        });
        if (!cancelled)
          setResult({
            key,
            changes,
            error: null,
            head,
            baseline,
          });
      })
      .catch(() => {
        if (!cancelled)
          setResult({
            key,
            changes: [],
            error: 'Field preview unavailable. The comparison summary remains below.',
          });
      });
    return () => {
      cancelled = true;
    };
  }, [key, projectId, source, base]);
  return {
    head: result?.key === key ? result?.head : undefined,
    baseline: result?.key === key ? result?.baseline : undefined,
    changes: result?.key === key ? result?.changes : undefined,
    error: result?.key === key ? result?.error : null,
    loading: Boolean(key && result?.key !== key),
  };
}
