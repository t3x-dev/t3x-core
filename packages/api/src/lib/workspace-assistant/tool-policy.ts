import type { AssistantCapabilities, AssistantCapability } from './capabilities';
import type { AssistantToolCall } from './contracts';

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
  | { kind: 'execute'; batch: Array<{ call: AssistantToolCall; capability: AssistantCapability }> }
  | {
      kind: 'correct';
      feedback: { status: 'invalid_tool_batch' | 'invalid_schema_target'; error: string };
    } {
  if (calls.length > 8) throw new TypeError('Invalid Assistant tool response');
  if (calls.some((call) => call.name === 'askClarification') && calls.length !== 1)
    throw new TypeError('Ask a question separately before requesting any changes.');
  if (calls.length > 1 && calls.some((call) => call.name === 'presentWorkspace'))
    throw new TypeError('Offer one Workspace tool separately. No changes were requested.');
  const writes = calls.filter(
    (call) => call.name === 'requestProposal' || call.name === 'applyUserEdit'
  );
  if (writes.length > 1)
    throw new TypeError('Prepare one proposal at a time. No changes were requested.');
  const settings = calls.some((call) => call.name === 'showSchemaChangeCard');
  const mixed = calls.length > 1 && (settings || writes.length > 0);
  const wrongTarget = capabilities.showSchemaChangeCard && calls.some(schemaCardUsesDraftPath);
  // The provider must see read results before choosing the target of a write.
  if (mixed && (corrected || (settings && writes.length)))
    throw new TypeError('Use a separate tool step for each change.');
  if (wrongTarget && corrected)
    throw new TypeError('A Draft path cannot identify a Schema parent. No card was created.');

  const ids = new Set<string>();
  const batch = calls.map((call) => {
    if (typeof call.id !== 'string' || !call.id.trim() || ids.has(call.id) || seen.has(call.id))
      throw new TypeError('Repeated or invalid provider tool call identity');
    ids.add(call.id);
    const capability =
      typeof call.name === 'string' && Object.hasOwn(capabilities, call.name)
        ? capabilities[call.name]
        : undefined;
    if (!capability) throw new TypeError(`Capability ${call.name} is not available`);
    return { call, capability };
  });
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

export const explanationInstructions = {
  settings:
    "Give one brief reply in the user's language after the tool has created the editable Schema cards in the Workspace timeline: summarize the requested changes and tell the user to adjust parameters, then Confirm each card to generate, validate and apply its snapshot to Draft. A child card waits only for its parent Node; sibling Slots can be confirmed in either order. Nothing has been applied yet. Mention a blocker only if the tool actually reports one. Do not enumerate internal statuses, routine checks, unrelated content gaps or claim readiness to publish. Confirm updates the cards without another chat reply. This continuation is text-only; do not request tools or claim a completed edit.",
  schema:
    "Explain the actual Schema tool result in the user's language. A candidate is not an applied change. This continuation is text-only; do not request tools or claim content or Commit changes.",
  proposal:
    "The adjacent card alone reports save status. In one or two short sentences in the user's language, describe the proposal, not an accomplished action. Explain any omissions (including deferred and unsupported details) by comparing generatedEdits with the original request. Suggest a permitted alternative if useful. If partial, refer to the preview instead of guessing. Use only returned paths for links. Do not ask for confirmation or claim a save, undo or Commit. No publication receipt is available.",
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
