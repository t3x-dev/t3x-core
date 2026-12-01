import { API_V1, fetchWithTimeout, handleResponse } from './core';
import type { Turn } from './types';

export interface WorkspaceChatRevisionReceipt {
  previous_workspace_revision?: number;
  workspace_revision?: number;
}

export interface WorkspaceChatMessageRequest {
  request_id: string;
  conversation_id?: string;
  content: string;
  if_revision?: number;
  content_blocks?: unknown[];
  title?: string;
  folder_id?: string;
  folder_name?: string;
}

export async function saveWorkspaceChatMessage(
  projectId: string,
  workspaceId: string,
  request: WorkspaceChatMessageRequest
): Promise<Turn & { workspace_revision: number }> {
  const url = `${API_V1}/projects/${encodeURIComponent(projectId)}/workspaces/${encodeURIComponent(workspaceId)}/source-chat/messages`;
  const response = await fetchWithTimeout(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });
  return handleResponse<Turn & { workspace_revision: number }>(response);
}

function archiveUrl(projectId: string, workspaceId: string) {
  return `${API_V1}/projects/${encodeURIComponent(projectId)}/workspaces/${encodeURIComponent(workspaceId)}/source-chat/archive`;
}

export async function fetchWorkspaceChatArchive(projectId: string, workspaceId: string) {
  return handleResponse<{ conversation_ids: string[]; archived_ids: string[] }>(
    await fetchWithTimeout(archiveUrl(projectId, workspaceId), { cache: 'no-store' })
  );
}

export async function setWorkspaceChatArchived(
  projectId: string,
  workspaceId: string,
  conversationId: string,
  archived: boolean
) {
  return handleResponse<{ conversation_id: string; archived: boolean }>(
    await fetchWithTimeout(archiveUrl(projectId, workspaceId), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversation_id: conversationId, archived }),
    })
  );
}
