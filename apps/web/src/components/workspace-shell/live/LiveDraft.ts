import { createContext } from 'react';
import type { StateEntry } from '@/domain/project/workspaceEntry';
import type { SchemaProposalsController } from '@/hooks/schemas/useSchemaProposals';
import type { LiveContext } from '@/hooks/workspaces/useLiveWorkspaceChat';
import type { useShellReconciliation } from '@/hooks/workspaces/useShellReconciliation';
import type { Tool } from '../shell';

export interface DraftRequest {
  view: 'brief' | 'changes';
  count: number;
}

// An open read keeps its inspected version. Only the controls follow the live session.
export const LiveDraft = createContext<
  | (LiveContext & {
      stateEntry?: StateEntry;
      revision: number;
      reconciliation: ReturnType<typeof useShellReconciliation>;
      working: boolean;
      commit: (hash: string) => Tool;
      changes: Tool;
      /** What this person's chats proposed for the Schema. The Draft is where it is decided. */
      schema: SchemaProposalsController;
      /** What was asked for last: the whole brief, or its list of changes. */
      request: DraftRequest;
      history: Tool;
      browse?: Tool;
    })
  | null
>(null);

export const LiveActivity = createContext<LiveContext['activity'] | null>(null);
