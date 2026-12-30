/**
 * Conversations CRUD API
 */

import type { ConversationVisibility } from '@t3x-dev/api-client';
import { API_V1, buildQueryString, fetchWithTimeout, handleResponse } from './core';
import type { BuiltContext } from './pins';
import type { Conversation, ConversationListData } from './types';
import type { WorkspaceChatRevisionReceipt } from './workspaceChatMessages';

export async function listConversations(
  projectId: string,
  limit = 50,
  offset = 0,
  sort?: 'recent'
): Promise<ConversationListData> {
  const query = buildQueryString({ project_id: projectId, limit, offset, sort });
  const res = await fetchWithTimeout(`${API_V1}/conversations?${query}`);
  return handleResponse<ConversationListData>(res);
}

export async function createConversation(
  projectId: string,
  title?: string,
  parentCommitHash?: string,
  position?: { x: number; y: number },
  metadata?: Record<string, unknown>
): Promise<Conversation> {
  const res = await fetchWithTimeout(`${API_V1}/conversations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      project_id: projectId,
      title,
      parent_commit_hash: parentCommitHash,
      position_x: position?.x,
      position_y: position?.y,
      metadata,
    }),
  });
  return handleResponse<Conversation>(res);
}

export async function deleteConversation(conversationId: string, workspaceId?: string) {
  const scope = workspaceId ? `?workspace_id=${encodeURIComponent(workspaceId)}` : '';
  const res = await fetchWithTimeout(
    `${API_V1}/conversations/${encodeURIComponent(conversationId)}${scope}`,
    {
      method: 'DELETE',
    }
  );
  return handleResponse<
    { deleted: boolean; conversation_id: string } & WorkspaceChatRevisionReceipt
  >(res);
}

export async function getConversation(
  conversationId: string
): Promise<Conversation & { turns_count?: number }> {
  const res = await fetchWithTimeout(
    `${API_V1}/conversations/${encodeURIComponent(conversationId)}`
  );
  return handleResponse<Conversation & { turns_count?: number }>(res);
}

export async function updateConversation(
  conversationId: string,
  updates: {
    title?: string;
    visibility?: ConversationVisibility;
    parent_commit_hash?: string | null;
    position_x?: number;
    position_y?: number;
    provider?: string | null;
    model?: string | null;
    metadata?: Record<string, unknown>;
  }
): Promise<Conversation> {
  const res = await fetchWithTimeout(
    `${API_V1}/conversations/${encodeURIComponent(conversationId)}`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    }
  );
  return handleResponse<Conversation>(res);
}

/**
 * Fetch conversation memory and return its prompt text.
 * The response is `BuiltContext`; callers that need the estimate or sources
 * use `getConversationMemory`.
 */
export async function getConversationMemoryText(conversationId: string): Promise<{ text: string }> {
  const res = await fetchWithTimeout(
    `${API_V1}/conversations/${encodeURIComponent(conversationId)}/memory`
  );
  const memory = await handleResponse<BuiltContext>(res);
  return { text: memory.text };
}
