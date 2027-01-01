import { WorkspaceClarificationSchema } from '@t3x-dev/api-client';
import { selectedActionView } from '@t3x-dev/application';
import { z } from 'zod';
import { publishWorkspaceAuthoringAction } from '../workspace-authoring';
import type { AssistantCapabilities } from './contracts';
import { createGitHubTools } from './github-tools';
import { createLinkTools } from './link-tools';
import { presentation, presentationIntent } from './presentation';
import { createProposalTools } from './proposal-tools';
import { createPullRequestTools } from './pull-request-tools';
import { createReadTools } from './read-tools';
import { createRepositoryTools } from './repository-tools';
import { createSourceTools } from './source-tools';
import { createTableTools } from './table-tools';
import { type AssistantCapabilityInput, createToolContext } from './tool-context';

export type { AssistantCapabilityInput } from './tool-context';

export function createAssistantCapabilities(
  input: AssistantCapabilityInput
): AssistantCapabilities {
  const context = createToolContext(input);
  const { prepared, capability } = context;
  const capabilities: AssistantCapabilities = {
    askClarification: capability(
      'askClarification',
      'Stop for one decision that blocks the edit. Give grounded options or [] for free text. Only include deferLabel if allowed. No confirmation for routine choices, new items or postponed facts. Call alone.',
      WorkspaceClarificationSchema,
      async (question) => ({ status: 'awaiting_answer', question })
    ),
    ...createReadTools(input.db, context),
    ...createSourceTools(input.db, context),
    ...createLinkTools(context),
    ...createTableTools(input.db, context),
    ...createRepositoryTools(input.db, input.actor, context),
    ...createPullRequestTools(input.db, context),
    ...createGitHubTools(context, input.signal),
  };
  const rich = prepared.input.richMessages;
  if (rich) {
    capabilities.presentWorkspace = capability(
      'presentWorkspace',
      'Offer one grounded summary or side tool. Use preview for a short value or comparison, tool for deeper work. Never use to edit or confirm. Call alone after any reads.',
      presentationIntent,
      async (intent) => presentation(prepared, intent)
    );
  }

  Object.assign(capabilities, createProposalTools(input, context));
  if (input.exactEdit && !rich) {
    const exact = structuredClone(input.exactEdit);
    capabilities.applyUserEdit = capability(
      'applyUserEdit',
      'Apply only the exact current-state edit already supplied and authorized by the user. You cannot change its operations or assert evidence.',
      z.object({}).strict(),
      async (_args, operationId) => {
        const saved = await publishWorkspaceAuthoringAction(input.db, {
          projectId: prepared.input.projectId,
          workspaceId: prepared.input.workspaceId,
          actionId: operationId,
          actor: input.actor,
          channel: exact.channel,
          operations: exact.operations,
          reason: exact.reason,
          expectedRevision: prepared.compositionRevision,
          expectedWorkspaceRevision: prepared.workspaceRevision,
          expectedRefHead: prepared.basis.refHead,
        });
        return {
          status: saved.value.kind === 'no_change' ? 'no_change' : 'published',
          operationId,
          actionId: operationId,
          workspaceRevision: saved.draft.revision,
          compositionRevision: saved.value.ledger.compositionRevision,
          affectedNodeIds:
            selectedActionView(saved.value.ledger, operationId)?.cards.map((card) => card.nodeId) ??
            [],
        };
      }
    );
  }
  return capabilities;
}
