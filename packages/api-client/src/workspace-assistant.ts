import { z } from 'zod';
import type { WorkspaceAuthoringAction, WorkspaceAuthoringCard } from './workspace-authoring';

/** Text suggestions only. Answering creates a normal user turn, never a command. */
export const WorkspaceClarificationSchema = z
  .object({
    question: z.string().trim().min(1).max(600),
    options: z.array(z.string().trim().min(1).max(160)).max(5),
    deferLabel: z.string().trim().min(1).max(80).optional(),
  })
  .strict();
export type WorkspaceClarification = z.infer<typeof WorkspaceClarificationSchema>;

export interface WorkspaceAssistantReceipt {
  operationId: string;
  status: 'candidate' | 'published' | 'no_change' | 'unknown';
  transitionId?: string;
  workspaceRevision?: number;
  actionId?: string;
  changes?: { action: WorkspaceAuthoringAction; cards: WorkspaceAuthoringCard[] };
}
