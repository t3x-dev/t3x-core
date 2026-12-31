import type { WorkspaceAuthoringView } from '@t3x-dev/api-client';
import { useEffect, useRef } from 'react';
import { useQuery } from '@/hooks/shared/useQuery';
import { getSharedApiClient } from '@/infrastructure/sharedApiClient';
import type { WorkspaceCandidate } from '@/types/workspaces';

/** Reads what a draft changes, without the list of steps that led there. */
export function useStateDraft(draft: WorkspaceCandidate | undefined) {
  const { data, isLoading } = useQuery({
    queryKey: ['state-draft', draft?.projectId, draft?.id, String(draft?.revision)],
    queryFn: () =>
      getSharedApiClient().workspaces.authoring.read(draft!.projectId, draft!.id, { limit: 1 }),
    enabled: draft !== undefined,
    staleTime: 0,
  });
  // After an edit, what the draft held stays in view until its new content is here.
  const last = useRef<{ id: string; revision: number; view: WorkspaceAuthoringView }>(undefined);
  const { id, revision = 0 } = draft ?? {};
  useEffect(() => {
    if (id && data) last.current = { id, revision, view: data };
  }, [id, revision, data]);
  const kept = last.current;
  return (
    data ?? (isLoading && kept && kept.id === id && kept.revision < revision ? kept.view : null)
  );
}
