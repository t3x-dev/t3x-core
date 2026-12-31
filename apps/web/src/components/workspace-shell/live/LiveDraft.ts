import { createContext } from 'react';
import type { StateEntry } from '@/domain/project/workspaceEntry';
import type { SchemaProposalsController } from '@/hooks/schemas/useSchemaProposals';
import type { useFollowBranch } from '@/hooks/workspaces/useFollowBranch';
import type { LiveContext } from '@/hooks/workspaces/useLiveWorkspaceChat';
import type { useShellReconciliation } from '@/hooks/workspaces/useShellReconciliation';
import type { Tool } from '../shell';

// An open read keeps its inspected version. Only the controls follow the live session.
export const LiveDraft = createContext<
  | (LiveContext & {
      stateEntry?: StateEntry;
      revision: number;
      reconciliation: ReturnType<typeof useShellReconciliation>;
      follow: ReturnType<typeof useFollowBranch>;
      working: boolean;
      /** Somebody else has to review every change on this branch. */
      needsPullRequest: boolean;
      commit: (hash: string) => Tool;
      changes: Tool;
      /** What this person's chats proposed for the Schema. The Draft is where it is decided. */
      schema: SchemaProposalsController;
      /** Counts how often the draft was asked for. Each time it starts at its own page again. */
      request: number;
      history: Tool;
      browse?: Tool;
    })
  | null
>(null);

export const LiveActivity = createContext<LiveContext['activity'] | null>(null);
