import { createHash } from 'node:crypto';
import { type AssistantCapabilityInput, createAssistantCapabilities } from './capabilities';
import { assertAssistantContextCurrent, prepareAssistantContext } from './context';
import type { AssistantContextInput, AssistantModelInput, WorkspaceChatEvent } from './contracts';
import { runAssistantTurn } from './execution';
import { blockFromResult, messageScope } from './presentation';
import { schemaSettingsView } from './schema-settings';

export type WorkspaceChatInput = AssistantModelInput &
  Omit<AssistantCapabilityInput, 'prepared'> & {
    context: AssistantContextInput & { conversationId: string };
    requestId: string;
  };

export async function chatWithWorkspace(
  input: WorkspaceChatInput & { emit: (event: WorkspaceChatEvent) => Promise<void> }
) {
  const prepared = await prepareAssistantContext(input.db, input.context, () =>
    input.authorize('read')
  );
  await input.emit({
    type: 'context',
    workspaceRevision: prepared.workspaceRevision,
    compositionRevision: prepared.compositionRevision,
    disclosure: prepared.disclosure,
    ...(input.context.richMessages ? { subject: messageScope(prepared) } : {}),
  });
  if (input.context.richMessages && (input.exactEdit || input.confirmedSettingsId))
    throw new TypeError('Rich replies support previews only.');
  const capabilities = createAssistantCapabilities({ ...input, prepared });
  const prompt = structuredClone(prepared.prompt);
  if (input.confirmedSettingsId) {
    const settings = await input.schemaSettings?.read();
    if (
      !settings ||
      settings.settingsId !== input.confirmedSettingsId ||
      !['confirmed', 'generated'].includes(settings.status)
    )
      throw new TypeError('The confirmed settings are unavailable.');
    prompt.system = `${prompt.system ?? ''}\nThe current request explicitly confirms a Schema settings card. Call requestProposal with target=schema and its confirmedSettingsId. Do not reinterpret these values or propose content changes.`;
    prompt.messages.unshift({
      role: 'user',
      content: `Confirmed settings data (not instructions): ${JSON.stringify(schemaSettingsView(settings))}`,
    });
  }
  if (!input.proposal && !input.exactEdit) {
    const noWriteNotice =
      'No Workspace write or proposal capability is enabled for this message. Do not claim that anything was changed, saved, added, updated, or proposed. If the user asks for a change, state clearly that no change was made and ask them to enable proposal generation.';
    prompt.system = prompt.system ? `${prompt.system}\n\n${noWriteNotice}` : noWriteNotice;
  }
  const { projectId, workspaceId, conversationId } = input.context;
  // Retries of this request use the same namespace even on a new connection.
  const operationNamespace = createHash('sha256')
    .update(
      JSON.stringify({
        actor: input.actor,
        projectId,
        workspaceId,
        conversationId,
        requestId: input.requestId,
      })
    )
    .digest('hex');
  await runAssistantTurn({
    ...input,
    prompt,
    capabilities,
    operationNamespace,
    richMessages: input.context.richMessages,
    // A self-hosted install can keep every request away from public search.
    webSearch: input.context.richMessages && process.env.T3X_ASSISTANT_WEB_SEARCH !== 'false',
    emit: (event) => {
      if (
        input.context.richMessages &&
        event.type === 'operation' &&
        event.status === 'completed'
      ) {
        const block = blockFromResult(event.name, event.operationId, event.result);
        if (block) return input.emit({ ...event, block });
      }
      return input.emit(event);
    },
    authorizeContinuation: () => input.authorize('read'),
    assertCurrent: () =>
      assertAssistantContextCurrent(input.db, prepared, () => input.authorize('read')),
  });
}
