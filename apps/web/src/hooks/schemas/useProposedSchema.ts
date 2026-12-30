import { useEffect } from 'react';
import { useQuery } from '@/hooks/shared/useQuery';
import { readAssistantSchemaSettings } from '@/infrastructure/workspaceAssistant';

/** The Schema changes this person's chats proposed for one draft, to read. */
export function useProposedSchema(projectId: string, workspaceId: string, settingsId: string) {
  const query = useQuery({
    // A later message proposes something else, so it may not reuse what an earlier one read.
    queryKey: ['schema-proposal', projectId, workspaceId, settingsId],
    queryFn: () => readAssistantSchemaSettings(projectId, workspaceId),
  });
  const { refetch } = query;
  // It can be decided on the Schema page in another tab.
  useEffect(() => {
    window.addEventListener('focus', refetch);
    return () => window.removeEventListener('focus', refetch);
  }, [refetch]);
  return query;
}
