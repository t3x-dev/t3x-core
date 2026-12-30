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
  pinned?: boolean;
  /** The newest message, or the start of a chat without one. Unknown before it is loaded. */
  activeAt?: string;
  draftKey?: string;
  /** Unknown before the chat is loaded, and on a server without conversation links. */
  visibility?: ConversationVisibility;
}

export const chatPinned = (chat: Conversation) => chat.metadata?.workspace_pinned === true;

export function withChatPin(chat: Conversation, workspaceId: string, pinned: boolean) {
  const metadata: Record<string, unknown> = { ...chat.metadata, workspace_id: workspaceId };
  if (pinned) metadata.workspace_pinned = true;
  else delete metadata.workspace_pinned;
  return { metadata };
}

export const chatActiveAt = (chat: Conversation) => chat.last_message_at ?? chat.created_at;

const DAY = 86_400_000;
const days = [
  ['Today', 0],
  ['Yesterday', 1],
  ['Previous 7 days', 7],
  ['Older', Number.POSITIVE_INFINITY],
] as const;

/** Chats under the day somebody last wrote in them, in the order they came. Empty days are left out. */
export function chatsByDay(items: ConversationItem[], now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  // Rounding keeps a day of 23 or 25 hours one day.
  const age = ({ activeAt }: ConversationItem) => {
    const at = new Date(activeAt ?? '');
    const day = new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime();
    return Number.isNaN(day) ? Number.POSITIVE_INFINITY : Math.round((today - day) / DAY);
  };
  return days.flatMap(([label, limit], index) => {
    const after = index ? days[index - 1]![1] : Number.NEGATIVE_INFINITY;
    const group = items.filter((item) => age(item) > after && age(item) <= limit);
    return group.length ? [{ label, items: group }] : [];
  });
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
