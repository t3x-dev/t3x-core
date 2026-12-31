import {
  type WorkspaceChatBlock,
  WorkspaceChatBlockSchema,
  WorkspaceDisplayTargetSchema,
  type WorkspaceRichMessage,
} from '@t3x-dev/api-client';
import { actionById } from '@t3x-dev/application';
import { generationValueAtPath } from '@t3x-dev/core';
import { z } from 'zod';
import { workspaceContentEpoch } from '../workspace-authoring';
import type { PreparedAssistantContext } from './contracts';

// The model can name a read target. It never supplies the displayed values,
// a command, a receipt, a URL, or the version against which it is resolved.
export const presentationIntent = z.strictObject({
  message: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .describe('One brief explanation, without links or status claims.'),
  format: z.enum(['preview', 'tool']),
  target: z.enum(['field', 'changes', 'activity', 'action', 'content', 'review']),
  path: z
    .string()
    .min(1)
    .max(1000)
    .optional()
    .describe(
      'For field only, copy the exact YOps path from displayPaths or readStructure, e.g. catalog/summary.'
    ),
  actionId: z
    .string()
    .min(1)
    .max(200)
    .optional()
    .describe('Published ID from the ledger for action only.'),
});

export function presentation(
  prepared: PreparedAssistantContext,
  intent: z.infer<typeof presentationIntent>
) {
  const { target: kind, message, format, ...identity } = intent;
  const target = WorkspaceDisplayTargetSchema.safeParse({ kind, ...identity }).data;
  if (
    !target ||
    (target.kind === 'action' && !actionById(prepared.ledger, target.actionId)) ||
    (target.kind === 'field' && generationValueAtPath(prepared.current, target.path) === undefined)
  ) {
    return {
      status: 'unavailable',
      message: 'This reference is unavailable. Choose a current Workspace object.',
    };
  }
  // Preserve a valid bound target when the model repeats a link in its explanation.
  return {
    status: 'available',
    message: message.includes('#workspace-') ? 'See the requested item below.' : message,
    target,
    format,
  };
}

export function messageScope(prepared: PreparedAssistantContext): WorkspaceRichMessage {
  return {
    version: 1,
    projectId: prepared.input.projectId,
    workspaceId: prepared.input.workspaceId,
    workspaceRevision: prepared.workspaceRevision,
    compositionRevision: prepared.compositionRevision,
    contentEpoch: workspaceContentEpoch(prepared.basis),
    baseDigest: prepared.basis.baseDigest,
    refHead: prepared.basis.refHead,
  };
}

// Project only completed, system-dispatched results. General read tools and
// provider prose never turn into controls, even when their shape looks similar.
export function blockFromResult(
  name: string,
  operationId: string,
  value: unknown
): WorkspaceChatBlock | undefined {
  if (!value || typeof value !== 'object' || !('status' in value)) return;
  if (name === 'askClarification' && value.status === 'awaiting_answer' && 'question' in value)
    return WorkspaceChatBlockSchema.parse({ kind: 'input', question: value.question });
  if (
    name === 'requestProposal' &&
    value.status === 'candidate' &&
    'kind' in value &&
    value.kind === 'content' &&
    'transitionId' in value
  )
    return WorkspaceChatBlockSchema.parse({
      kind: 'proposal',
      transitionId: value.transitionId,
      operationId,
    });
  if (
    name === 'showSchemaChangeCard' &&
    value.status === 'awaiting_confirmation' &&
    'settings' in value &&
    value.settings &&
    typeof value.settings === 'object' &&
    'settingsId' in value.settings &&
    'workspaceRevision' in value.settings
  )
    return WorkspaceChatBlockSchema.parse({
      kind: 'schema',
      settingsId: value.settings.settingsId,
      ...('intent' in value &&
        typeof value.intent === 'string' && { intent: value.intent.slice(0, 500) }),
      workspaceRevision: value.settings.workspaceRevision,
    });
  if (name === 'prepareCommit' && value.status === 'available' && 'commit' in value)
    return WorkspaceChatBlockSchema.parse({ kind: 'draft_commit', ...(value.commit as object) });
  if (
    name === 'preparePullRequest' &&
    value.status === 'available' &&
    'pullRequest' in value &&
    value.pullRequest &&
    typeof value.pullRequest === 'object'
  )
    return WorkspaceChatBlockSchema.parse({ kind: 'pull_request', ...value.pullRequest });
  if (name === 'prepareGitHubChange' && value.status === 'available' && 'change' in value)
    return WorkspaceChatBlockSchema.parse({ kind: 'github', change: value.change });
  if (
    name === 'presentWorkspace' &&
    value.status === 'available' &&
    'target' in value &&
    'format' in value
  )
    return WorkspaceChatBlockSchema.parse({
      kind: 'display',
      target: value.target,
      format: value.format,
    });
}
