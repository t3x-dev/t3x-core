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
  calculateTable: 'read',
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

// Validate the whole batch before allocating an operation ID. Read tools can
// share a step. Decisions and changes need their own turn through the model.
export function planToolBatch(
  calls: AssistantToolCall[],
  capabilities: AssistantCapabilities,
  seen: ReadonlySet<string>,
  corrected: boolean
):
  | { kind: 'execute'; batch: PlannedTool[] }
  | {
      kind: 'correct';
      feedback: { status: 'invalid_tool_batch' | 'invalid_schema_target'; error: string };
    } {
  if (calls.length > 8) throw new TypeError('Invalid Assistant tool response');
  const ids = new Set<string>();
  const batch = calls.map((call) => {
    if (typeof call.id !== 'string' || !call.id.trim() || ids.has(call.id) || seen.has(call.id))
      throw new TypeError('Repeated or invalid provider tool call identity');
    ids.add(call.id);
    const role = roleOf(call.name);
    const capability =
      role && Object.hasOwn(capabilities, call.name) ? capabilities[call.name] : undefined;
    if (!role || !capability || capability.definition.name !== call.name)
      throw new TypeError(`Capability ${call.name} is not available`);
    return { call, capability, role };
  });

  if (batch.some(({ role }) => role === 'question') && batch.length !== 1)
    throw new TypeError('Ask a question separately before requesting any changes.');
  if (batch.length > 1 && batch.some(({ role }) => role === 'display'))
    throw new TypeError('Offer one Workspace tool separately. No changes were requested.');
  const writes = batch.filter(({ role }) => role === 'proposal' || role === 'apply');
  if (writes.length > 1)
    throw new TypeError('Prepare one proposal at a time. No changes were requested.');
  const settings = batch.some(({ role }) => role === 'settings');
  const mixed = batch.length > 1 && batch.some(({ role }) => role !== 'read');
  const wrongTarget = capabilities.showSchemaChangeCard && calls.some(schemaCardUsesDraftPath);
  // The provider must see read results before choosing the target of a write.
  if (mixed && (corrected || (settings && writes.length)))
    throw new TypeError('Use a separate tool step for each change.');
  if (wrongTarget && corrected)
    throw new TypeError('A Draft path cannot identify a Schema parent. No card was created.');

  if (mixed || wrongTarget) {
    const error = wrongTarget
      ? 'No tools were run. A Draft path was passed to a Schema card. Recheck the user request. For changes to values, compare recentActivity with the current Draft, askClarification if unresolved or use requestProposal for the intended values only. Only for definition changes, readSchema separately and use semantic parent names.'
      : settings
        ? 'No tools in this batch were executed. Read Schema in a separate step, then call showSchemaChangeCard once with the complete requested Node subtree. The server splits additions into individually confirmed timeline cards.'
        : 'No tools in this batch were executed. Read the needed context first. Inspect the results before asking a question or proposing a single edit in a separate step.';

    return {
      kind: 'correct',
      feedback: {
        status: wrongTarget ? 'invalid_schema_target' : 'invalid_tool_batch',
        error,
      },
    };
  }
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
  settings:
    "Give one brief reply in the user's language after the tool has created the editable Schema cards in the Workspace timeline: summarize the requested changes and tell the user to adjust parameters, then Confirm each card to generate, validate and apply its snapshot to Draft. A child card waits only for its parent Node; sibling Slots can be confirmed in either order. Nothing has been applied yet. Mention a blocker only if the tool actually reports one. Do not enumerate internal statuses, routine checks, unrelated content gaps or claim readiness to publish. Confirm updates the cards without another chat reply. This continuation is text-only; do not request tools or claim a completed edit.",
  schema:
    "Explain the actual Schema tool result in the user's language. A candidate is not an applied change. This continuation is text-only; do not request tools or claim content or Commit changes.",
  proposal:
    "The adjacent card lists the exact values and alone reports save status, so do not repeat it as a list. In two or three short sentences in the user's language, say what the proposal does for the request and any choice you made, such as where a new item goes. Describe a proposal, not an accomplished action. Always say which part of the request it leaves out (including deferred and unsupported details) by comparing generatedEdits with the original request. If previousEdits is present, this proposal replaces an earlier one that was not applied: say in a few words that its changes are kept, or name any that are missing from generatedEdits. Suggest a permitted alternative if useful. If partial, refer to the preview instead of guessing. The only link you may use is [a few words](#workspace-reply), which opens this proposal. Do not ask for confirmation or claim a save, undo or Commit. No publication receipt is available.",
};
export type Explanation = keyof typeof explanationInstructions;

// Only native definition failures are correctable. Re-throw authorization,
// version and storage failures without asking the model to try again.
export function invalidDefinitionFeedback(name: string, failure: unknown, corrected: boolean) {
  if (
    name !== 'showSchemaChangeCard' ||
    !(failure instanceof Error) ||
    !failure.message.startsWith('INVALID_SCHEMA:') ||
    corrected
  )
    throw failure;
  return {
    status: 'invalid_definition',
    error: failure.message,
    guidance:
      'No card was saved. Correct only the definition representation using native slots and children, keeping the requested action and target unchanged; otherwise ask the user for clarification.',
  };
}
