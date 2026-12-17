import { API_V1, fetchWithTimeout, handleResponse } from './core';

export interface ChatFolder {
  id: string;
  name: string;
  pinned?: boolean;
}
export interface ChatPreferences {
  revision: number;
  folders: ChatFolder[];
  placements: Record<string, string | null>;
  removed: string[];
}
export interface DirectoryEntry {
  conversation_id: string;
  title: string;
  project_id: string;
  project_name: string;
  canonical_path?: string | null;
  branch: string;
  workspace_id: string;
  archived: boolean;
  created_at: string;
  folder_id?: string;
  folder_name?: string;
}
export interface ChatPage {
  user_id: string;
  chats: DirectoryEntry[];
  has_more: boolean;
  preferences: ChatPreferences;
}
export async function fetchAccountChats(offset: number, signal: AbortSignal) {
  return handleResponse<ChatPage>(
    await fetchWithTimeout(`${API_V1}/me/workspace-chats?offset=${offset}`, {
      cache: 'no-store',
      signal,
    })
  );
}
export async function saveChatFolders(userId: string, preferences: ChatPreferences) {
  return handleResponse<ChatPreferences>(
    await fetchWithTimeout(`${API_V1}/me/workspace-chat-folders`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...preferences, user_id: userId }),
    })
  );
}
