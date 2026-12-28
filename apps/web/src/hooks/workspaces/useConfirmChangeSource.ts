import { useState } from 'react';
import { getSharedApiClient } from '@/infrastructure/sharedApiClient';

/** Record that a person checked the source an AI tool reported with an edit. */
export function useConfirmChangeSource(projectId: string, workspaceId: string) {
  const [confirmed, setConfirmed] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  return {
    confirmed,
    pending,
    failed,
    confirm: async (actionId: string) => {
      setPending(actionId);
      setFailed(null);
      try {
        const { confirmation } = await getSharedApiClient().workspaces.authoring.confirmSource(
          projectId,
          workspaceId,
          actionId
        );
        if (!confirmation) return false;
        setConfirmed((all) => ({ ...all, [actionId]: confirmation.actorId }));
        return true;
      } catch {
        setFailed(actionId);
        return false;
      } finally {
        setPending(null);
      }
    },
  };
}
