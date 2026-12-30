import type { ConversationVisibility } from '@t3x-dev/api-client';
import type { Conversation } from '@/types/api';

export interface ChatFolder {
  id: string;
  name: string;
  pinned?: boolean;
}

export interface ConversationItem {
  id: string;
  name: string;
  folder?: ChatFolder;
  archived?: boolean;
  draftKey?: string;
  /** Unknown before the chat is loaded, and on a server without conversation links. */
  visibility?: ConversationVisibility;
}

export function chatFolder(chat: Conversation): ChatFolder | undefined {
  const id = chat.metadata?.workspace_folder_id;
  const name = chat.metadata?.workspace_folder_name;
  if (typeof id !== 'string' || !id.trim()) return;
  return { id, name: typeof name === 'string' && name.trim() ? name : 'Folder' };
}

export function withChatFolder(chat: Conversation, workspaceId: string, folder?: ChatFolder) {
  const metadata: Record<string, unknown> = { ...chat.metadata, workspace_id: workspaceId };
  if (folder) {
    metadata.workspace_folder_id = folder.id;
    metadata.workspace_folder_name = folder.name;
  } else {
    delete metadata.workspace_folder_id;
    delete metadata.workspace_folder_name;
  }
  return { metadata };
}

export function readFolders(serialized: string | null): ChatFolder[] {
  if (!serialized) return [];
  const items: unknown = JSON.parse(serialized);
  return Array.isArray(items)
    ? items
        .filter(
          (item) =>
            typeof item?.id === 'string' &&
            item.id.trim() &&
            typeof item.name === 'string' &&
            item.name.trim()
        )
        .map(({ id, name, pinned }) => ({ id, name, pinned: pinned === true }))
    : [];
}

export function conversationFolders(local: ChatFolder[], threads: ConversationItem[]) {
  const folders = new Map(local.map((folder) => [folder.id, folder]));
  for (const { folder } of threads)
    if (folder && !folders.has(folder.id)) folders.set(folder.id, folder);
  return [...folders.values()].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));
}
