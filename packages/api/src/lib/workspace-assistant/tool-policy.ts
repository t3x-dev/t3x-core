import { WorkspaceClarificationSchema } from '@t3x-dev/api-client';
import type {
  AssistantCapabilities,
  AssistantCapability,
  AssistantEvent,
  AssistantToolCall,
} from './contracts';

type StopReason = Extract<AssistantEvent, { type: 'done' }>['reason'];

// Every registered tool needs an explicit execution role. Only reads can be
// grouped. The provider cannot grant itself a different role via tool input.
const toolRoles = {
  readConversationHistory: 'read',
  readSchema: 'read',
  readBaseStructure: 'read',
  readStructure: 'read',
  searchStructure: 'read',
  readAction: 'read',
  readNodeHistory: 'read',
  searchSources: 'read',
  readSource: 'read',
  readLink: 'read',
  calculateTable: 'read',
  readCommits: 'read',
  compareVersions: 'read',
  readPullRequests: 'read',
  readGitHub: 'read',
  askClarification: 'question',
  presentWorkspace: 'display',
  prepareCommit: 'display',
  preparePullRequest: 'display',
  showSchemaChangeCard: 'settings',
  requestProposal: 'proposal',
  applyUserEdit: 'apply',
} as const;

export type AssistantToolName = keyof typeof toolRoles;
type PlannedTool = {
  call: AssistantToolCall;
  capability: AssistantCapability;
  role: (typeof toolRoles)[AssistantToolName];
};

function roleOf(name: string) {
  if (typeof name === 'string' && Object.hasOwn(toolRoles, name))
    return toolRoles[name as AssistantToolName];
}

// Listing a tool in a prompt does not grant permission to run it. Only these
// three roles can operate with read access alone.
export function requiresProposalAccess(name: AssistantToolName) {
  const role = toolRoles[name];
  return role !== 'read' && role !== 'display' && role !== 'question';
}

// Schema parents are semantic names. A keyed content path belongs to a
// Draft value, even if the provider also supplied a plausible definition.
function schemaCardUsesDraftPath(call: { name: string; input: unknown }) {
  if (call.name !== 'showSchemaChangeCard' || !call.input || typeof call.input !== 'object')
    return false;
  return Object.entries(call.input).some(
    ([key, path]) =>
      (key === 'nodePath' || key === 'targetNodePath') &&
      typeof path === 'string' &&
      path.startsWith('content/trees/[key=')
  );
}

type BatchFeedback = {
  status: 'invalid_tool_batch' | 'invalid_schema_target' | 'unknown_tool';
  error: string;
};

// Validate the whole batch before allocating an operation ID. Read tools can
// share a step. Decisions and changes need their own turn through the model.
// A batch that breaks a rule runs nothing. The model reads why and can choose again.
export function planToolBatch(
  calls: AssistantToolCall[],
  capabilities: AssistantCapabilities,
  seen: ReadonlySet<string>
): { kind: 'execute'; batch: PlannedTool[] } | { kind: 'correct'; feedback: BatchFeedback } {
  const correct = (status: BatchFeedback['status'], error: string) => ({
    kind: 'correct' as const,
    feedback: { status, error: `No tools in this batch were executed. ${error}` },
  });
  const ids = new Set<string>();
  for (const { id } of calls) {
    // Without an identity of its own, a result cannot be matched to its call.
    if (typeof id !== 'string' || !id.trim() || ids.has(id) || seen.has(id))
      throw new TypeError('Repeated or invalid provider tool call identity');
    ids.add(id);
  }
  if (calls.length > 8) return correct('invalid_tool_batch', 'Use at most 8 tools in one step.');

  const batch: PlannedTool[] = [];
  for (const call of calls) {
    const role = roleOf(call.name);
    const capability =
      role && Object.hasOwn(capabilities, call.name) ? capabilities[call.name] : undefined;
    if (!role || !capability || capability.definition.name !== call.name)
      return correct(
        'unknown_tool',
        `${String(call.name).slice(0, 100)} is not available. Use one of: ${Object.keys(capabilities).join(', ')}.`
      );
    batch.push({ call, capability, role });
  }

  if (capabilities.showSchemaChangeCard && calls.some(schemaCardUsesDraftPath))
    return correct(
      'invalid_schema_target',
      'A Draft path was passed to a Schema card. Recheck the user request. For changes to values, compare recentActivity with the current Draft, askClarification if unresolved or use requestProposal for the intended values only. Only for definition changes, readSchema separately and use semantic parent names.'
    );
  // The provider must see read results before choosing the target of a write.
  if (batch.length > 1 && batch.some(({ role }) => role !== 'read'))
    return correct(
      'invalid_tool_batch',
      batch.some(({ role }) => role === 'settings')
        ? 'Read Schema in a separate step, then call showSchemaChangeCard once with the complete requested Node subtree. The server splits additions into individually confirmed timeline cards.'
        : 'Read the needed context first. Inspect the results before asking a question, offering a tool or proposing a single edit in a separate step.'
    );
  return { kind: 'execute', batch };
}

export function afterTool(
  { call, role }: PlannedTool,
  result: unknown
):
  | { kind: 'read' }
  | { kind: 'finish'; reason: StopReason; text?: string }
  | { kind: 'explain'; what: Explanation }
  | { kind: 'candidate'; transitionId: string } {
  switch (role) {
    case 'read':
      return { kind: 'read' };
    case 'display':
      if (
        !result ||
        typeof result !== 'object' ||
        !('message' in result) ||
        typeof result.message !== 'string'
      )
        throw new TypeError('Invalid display result');
      return { kind: 'finish', reason: 'completed', text: result.message };
    case 'question':
      return {
        kind: 'finish',
        reason: 'awaiting_answer',
        text: WorkspaceClarificationSchema.parse(call.input).question,
      };
    case 'apply':
      return { kind: 'finish', reason: 'completed' };
    case 'settings':
      return { kind: 'explain', what: 'settings' };
    case 'proposal':
      if (!result || typeof result !== 'object' || !('kind' in result)) break;
      if ('status' in result) {
        if (
          (result.status === 'blocked' ||
            (result.kind === 'content' && result.status === 'no_change')) &&
          'message' in result &&
          typeof result.message === 'string'
        )
          return { kind: 'finish', reason: 'completed', text: result.message };
        if (
          result.kind === 'content' &&
          result.status === 'candidate' &&
          'transitionId' in result &&
          typeof result.transitionId === 'string' &&
          result.transitionId
        )
          return { kind: 'candidate', transitionId: result.transitionId };
      }
      if (result.kind === 'schema') return { kind: 'explain', what: 'schema' };
  }
  // A missing outcome cannot be treated as a read and sent around the loop again.
  throw new TypeError('Invalid proposal result');
}

export const explanationInstructions = {
  stopped:
    "This is the last step of this reply, and no more tools can run. Answer in the user's language with what the tool results above show, and name the source of each fact. Say plainly which part of the request is not done or not found and why, and suggest the smallest next request. Nothing was changed, saved or proposed in this reply, so do not claim it.",
  settings:
    "Give one brief reply in the user's language after the tool has created the editable Schema cards in the Workspace timeline: summarize the requested changes and tell the user to adjust parameters, then Confirm each card to generate, validate and apply its snapshot to Draft. A child card waits only for its parent Node; sibling Slots can be confirmed in either order. Nothing has been applied yet. Mention a blocker only if the tool actually reports one. Do not enumerate internal statuses, routine checks, unrelated content gaps or claim readiness to publish. Confirm updates the cards without another chat reply. This continuation is text-only; do not request tools or claim a completed edit.",
  schema:
    "Explain the actual Schema tool result in the user's language. A candidate is not an applied change. This continuation is text-only; do not request tools or claim content or Commit changes.",
  proposal:
    "The adjacent card lists the exact values and alone reports save status, so do not repeat it as a list. In two or three short sentences in the user's language, say what the proposal does for the request and any choice you made, such as where a new item goes. New items are always added at the end of their list: if the request names another place, say that they are at the end. Describe a proposal, not an accomplished action. Always say which part of the request it leaves out (including deferred and unsupported details) by comparing generatedEdits with the original request. If previousEdits is present, this proposal replaces an earlier one that was not applied: say in a few words that its changes are kept, or name any that are missing from generatedEdits. Suggest a permitted alternative if useful. If partial, refer to the preview instead of guessing. The only link you may use is [a few words](#workspace-reply), which opens this proposal. Do not ask for confirmation or claim a save, undo or Commit. No publication receipt is available.",
};
export type Explanation = keyof typeof explanationInstructions;
