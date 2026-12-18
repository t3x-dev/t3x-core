import {
  type AssistantSchemaSettingsInput,
  type AssistantSchemaSettingsView,
  AssistantSchemaSettingsViewSchema,
  type WorkspaceAssistantReceipt,
  type WorkspaceClarification,
} from '@t3x-dev/api-client';
import { frameData, splitSseFrames } from './chat';
import { API_V1, handleResponse, injectAuthHeaders } from './core';
import type { WorkspaceChatRevisionReceipt } from './workspaceChatMessages';
export interface WorkspaceAssistantContext {
  workspaceId: string;
  richMessages?: boolean;
  displayPaths?: string[];
  workspaceRevision: number;
  sourceMaterialIds: string[];
  selectedActionId?: string;
  selectedNodeId?: string;
  selectedPath?: string;
  allowProposal?: boolean;
  posture?: 'source_only' | 'guided' | 'recommend';
  onCandidate?: (transitionId: string, turnId?: string, previewOnly?: boolean) => void;
  onSchemaSettings?: (conversationId?: string) => void;
  onChatRevision?: (receipt: WorkspaceChatRevisionReceipt) => void;
}
export type WorkspaceAssistantEvent = {
  type: 'context' | 'capabilities' | 'text' | 'operation' | 'proposal_ready' | 'done' | 'error';
  transitionId?: string;
  content?: string;
  turnHash?: string;
  richMessage?: unknown;
  message?: string;
  operationId?: string;
  name?: string;
  status?: string;
  result?: {
    question?: WorkspaceClarification;
    workspaceRevision?: number;
    status?: string;
    transitionId?: string;
    kind?: 'content' | 'schema';
    settings?: AssistantSchemaSettingsView;
    candidateId?: string;
    warnings?: string[];
    message?: string;
    previewOnly?: boolean;
  };
  disclosure?: { partial: boolean; omitted?: string[] };
  reason?: string;
};
export async function* streamWorkspaceAssistant(
  projectId: string,
  context: WorkspaceAssistantContext,
  turn: { conversationId: string; userTurnHash: string },
  options: {
    signal: AbortSignal;
    provider?: string;
    model?: string;
    reasoningEffort?: 'low' | 'medium' | 'high';
    contextMode?: 'auto' | 'compact' | 'expanded';
    fast?: boolean;
    confirmedSettingsId?: string;
  }
): AsyncGenerator<WorkspaceAssistantEvent> {
  const headers = await injectAuthHeaders(new Headers({ 'Content-Type': 'application/json' }));
  const res = await fetch(
    `${API_V1}/projects/${encodeURIComponent(projectId)}/workspaces/${encodeURIComponent(context.workspaceId)}/source-chat/assistant/stream`,
    {
      method: 'POST',
      headers,
      signal: options.signal,
      body: JSON.stringify({
        request_id: crypto.randomUUID(),
        conversation_id: turn.conversationId,
        user_turn_hash: turn.userTurnHash,
        if_revision: context.workspaceRevision,
        source_material_ids: context.sourceMaterialIds,
        selected_action_id: context.selectedActionId,
        selected_node_id: context.selectedNodeId,
        selected_path: context.selectedPath,
        allow_proposal: context.allowProposal ?? false,
        message_format: context.richMessages ? 'rich-v1' : undefined,
        display_paths: context.richMessages ? context.displayPaths : undefined,
        posture: context.posture ?? 'source_only',
        provider: options.provider,
        model: options.model,
        reasoning_effort: options.reasoningEffort,
        context_mode: options.contextMode,
        fast: options.fast,
        confirmed_settings_id: options.confirmedSettingsId,
      }),
    }
  );
  if (!res.ok) {
    await handleResponse(res);
    throw new Error('Assistant request failed');
  }
  const reader = res.body?.getReader();
  if (!reader) throw new Error('No Assistant stream');
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const parts = splitSseFrames(buffer, done);
      buffer = parts.remaining;
      for (const frame of parts.frames) {
        const data = frameData(frame);
        if (data) yield JSON.parse(data) as WorkspaceAssistantEvent;
      }
      if (done) break;
    }
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
}
const schemaSettingsUrl = (projectId: string, workspaceId: string) =>
  `${API_V1}/projects/${encodeURIComponent(projectId)}/workspaces/${encodeURIComponent(workspaceId)}/source-chat/assistant/schema-settings`;
export async function readAssistantSchemaSettings(
  projectId: string,
  workspaceId: string,
  conversationId: string
) {
  const response = await fetch(
    `${schemaSettingsUrl(projectId, workspaceId)}?conversation_id=${encodeURIComponent(conversationId)}`,
    { headers: await injectAuthHeaders(new Headers()) }
  );
  return AssistantSchemaSettingsViewSchema.nullable().parse(
    await handleResponse<unknown>(response)
  );
}
export async function confirmAssistantSchemaSettings(
  projectId: string,
  workspaceId: string,
  record: AssistantSchemaSettingsView,
  settings: AssistantSchemaSettingsInput | null,
  options: {
    generateSnapshot?: boolean;
    discardStudioCandidate?: boolean;
    applyToDraft?: boolean;
  } = {}
) {
  const response = await fetch(schemaSettingsUrl(projectId, workspaceId), {
    method: 'POST',
    headers: await injectAuthHeaders(new Headers({ 'Content-Type': 'application/json' })),
    body: JSON.stringify({
      conversationId: record.conversationId,
      settingsId: record.settingsId,
      ifRevision: record.revision,
      settings,
      ...options,
    }),
  });
  return AssistantSchemaSettingsViewSchema.parse(await handleResponse<unknown>(response));
}
export async function recoverWorkspaceAssistantOperation(
  projectId: string,
  workspaceId: string,
  operationId: string,
  signal?: AbortSignal
) {
  const res = await fetch(
    `${API_V1}/projects/${encodeURIComponent(projectId)}/workspaces/${encodeURIComponent(workspaceId)}/source-chat/assistant/operations/${encodeURIComponent(operationId)}`,
    { headers: await injectAuthHeaders(new Headers()), signal }
  );
  return handleResponse<WorkspaceAssistantReceipt>(res);
}
