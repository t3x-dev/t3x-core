import { createContext } from 'react';
import type { StateEntry } from '@/domain/project/workspaceEntry';
import type { LiveContext } from '@/hooks/workspaces/useLiveWorkspaceChat';
import type { useShellReconciliation } from '@/hooks/workspaces/useShellReconciliation';
import type { Tool } from '../shell';
// An open tab keeps its inspected version. Only the controls follow the live session.
export const LiveDraft = createContext<
  | (LiveContext & {
      stateEntry?: StateEntry;
      revision: number;
      reconciliation: ReturnType<typeof useShellReconciliation>;
      working: boolean;
      commit: (hash: string) => Tool;
      changes: Tool;
      /** Bring the change list back when its tab last showed a review. */
      showList: () => void;
      listRequest: number;
      history: Tool;
      browse?: Tool;
    })
  | null
>(null);
