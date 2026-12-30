// Lists shorten a name to the space they have, so a stored name keeps its last words.
export const MAX_CONVERSATION_TITLE_LENGTH = 60;
const PLACEHOLDER_TITLES = new Set([
  'new chat',
  'new conversation',
  'untitled conversation',
  'temporary chat',
  'compose assistant',
]);

export function deriveConversationTitleFromMessage(message: string): string {
  const normalized = message.replace(/\s+/g, ' ').trim();
  if (!normalized) return 'New Chat';
  if (normalized.length <= MAX_CONVERSATION_TITLE_LENGTH) return normalized;
  return `${normalized.slice(0, MAX_CONVERSATION_TITLE_LENGTH - 3).trimEnd()}...`;
}

export function normalizeGeneratedConversationTitle(
  rawTitle: string | null | undefined,
  fallback: string
): string {
  const normalized = (rawTitle ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["'`“”‘’]+|["'`“”‘’]+$/g, '')
    .replace(/^(title|标题)\s*[:：]\s*/i, '')
    .trim();

  const title = normalized || fallback;
  if (title.length <= MAX_CONVERSATION_TITLE_LENGTH) return title;
  return `${title.slice(0, MAX_CONVERSATION_TITLE_LENGTH - 3).trimEnd()}...`;
}

export function isPlaceholderConversationTitle(title: string | null | undefined): boolean {
  if (title == null) return false;
  return PLACEHOLDER_TITLES.has(title.trim().toLowerCase());
}
