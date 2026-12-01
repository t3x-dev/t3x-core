'use client';

/**
 * useChatHistory — owns the chat-messages array, input buffer, and
 * pagination (initial load on conversation switch + loadMore). Does
 * not own the send flow; streaming messages are pushed via
 * `setMessages` exposed from this hook.
 *
 * Extracted from useConversationChat (PR23).
 */

import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { attachmentsFromContentBlocks } from '@/domain/conversations/turnAttachments';
import {
  type SourceThreadSession,
  sessionValue,
  useSourceThreadSessionRef,
  useSourceThreadSessionState,
} from '@/hooks/sourceThreads/sourceThreadSession';
import { ApiError } from '@/infrastructure/core';
import { isSourceThreadRequestAborted, sourceThreadApi } from '@/infrastructure/sourceThreads';
import type { Turn } from '@/infrastructure/types';
import { getTemporaryChat, isTemporaryChatId } from '@/store/temporaryChatsStore';

const CHAT_PAGE_SIZE = 100;

export interface ChatMessage {
  id: string;
  projectId?: string;
  conversationId?: string;
  role: 'user' | 'assistant';
  content: string;
  rings?: Record<string, unknown> | null;
  images?: ChatMessageImage[];
  files?: ChatMessageFile[];
}

/** `src` is a session preview; saved attachments carry their material and load on demand. */
export interface ChatMessageImage {
  id: string;
  src?: string;
  material?: { projectId: string; materialId: string };
}

export interface ChatMessageFile {
  id: string;
  name: string;
  mimeType: string;
}

export function attachmentMessageParts(
  projectId: string,
  contentBlocks: unknown[] | null | undefined
): Pick<ChatMessage, 'images' | 'files'> {
  const attachments = attachmentsFromContentBlocks(projectId, contentBlocks);
  const images = attachments
    .filter((attachment) => attachment.kind === 'image')
    .map((attachment) => ({
      id: attachment.materialId,
      material: { projectId, materialId: attachment.materialId },
    }));
  const files = attachments
    .filter((attachment) => attachment.kind === 'file')
    .map((attachment) => ({
      id: attachment.materialId,
      name: attachment.title,
      mimeType: attachment.mimeType,
    }));
  return {
    ...(images.length ? { images } : {}),
    ...(files.length ? { files } : {}),
  };
}

function turnMessage(projectId: string, turn: Turn): ChatMessage {
  return {
    id: turn.turn_hash,
    projectId: turn.project_id,
    conversationId: turn.conversation_id,
    role: turn.role as 'user' | 'assistant',
    content: turn.content,
    rings: turn.rings,
    ...(turn.role === 'user' ? attachmentMessageParts(projectId, turn.content_blocks) : {}),
  };
}

export interface UseChatHistoryReturn {
  messages: ChatMessage[];
  setMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  messagesRef: React.MutableRefObject<ChatMessage[]>;
  input: string;
  setInput: (value: string) => void;
  isChatLoading: boolean;
  isLoadingMore: boolean;
  hasMore: boolean;
  loadMore: () => Promise<void>;
}

export function useChatHistory(
  projectId: string,
  conversationId: string | undefined,
  session?: SourceThreadSession,
  onConversationMissing?: (id: string) => void
): UseChatHistoryReturn {
  const [messages, updateMessages] = useSourceThreadSessionState<ChatMessage[]>(
    session,
    'history.messages',
    []
  );
  const [input, setInput] = useSourceThreadSessionState(session, 'history.input', '');
  const [offset, setOffset] = useSourceThreadSessionState(session, 'history.offset', 0);
  const [hasMore, setHasMore] = useSourceThreadSessionState(session, 'history.hasMore', false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isChatLoading, setIsChatLoading] = useState(false);

  const messagesRef = useSourceThreadSessionRef(session, 'history.messagesRef', messages);
  const prevConversationIdRef = useSourceThreadSessionRef<string | undefined>(
    session,
    'history.previousConversation',
    undefined
  );
  const loadMoreAbortRef = useRef<AbortController | null>(null);
  const reportMissingConversation = useEffectEvent((id: string) => {
    if (conversationId === id) onConversationMissing?.(id);
  });

  const setMessages = useCallback<React.Dispatch<React.SetStateAction<ChatMessage[]>>>(
    (next) =>
      updateMessages((previous) => {
        const updated = typeof next === 'function' ? next(previous) : next;
        messagesRef.current = updated;
        return updated;
      }),
    [messagesRef, updateMessages]
  );

  // Initial load on conversation switch. If conversationId flipped
  // from undefined -> value while messages exist, we just created the
  // conversation mid-send — don't reload.
  useEffect(() => {
    const abortController = new AbortController();
    const currentConversationId = conversationId;
    const prevConversationId = prevConversationIdRef.current;
    prevConversationIdRef.current = currentConversationId;
    setIsLoadingMore(false);
    setIsChatLoading(false);

    const load = async () => {
      // The running request owns this history until it finishes. A remount must
      // not replace its user turn or partial reply with a database snapshot.
      if (sessionValue<boolean>(session, 'stream.running')) return;
      if (!currentConversationId) {
        setMessages([]);
        setOffset(0);
        setHasMore(false);
        return;
      }
      if (!projectId && isTemporaryChatId(currentConversationId)) {
        const chat = getTemporaryChat(currentConversationId);
        setMessages(
          (chat?.messages ?? []).map((message) => ({
            id: message.id,
            role: message.role,
            content: message.content,
          }))
        );
        setOffset(chat?.messages.length ?? 0);
        setHasMore(false);
        return;
      }
      if (!projectId) {
        setMessages([]);
        setOffset(0);
        setHasMore(false);
        return;
      }
      if (prevConversationId === undefined && messagesRef.current.length > 0) return;

      loadMoreAbortRef.current?.abort();
      loadMoreAbortRef.current = null;

      if (!session || prevConversationId !== currentConversationId) setMessages([]);
      setOffset(0);
      setHasMore(false);
      setIsChatLoading(true);
      try {
        const response = await sourceThreadApi.listTurns(
          projectId,
          currentConversationId,
          CHAT_PAGE_SIZE,
          0,
          {
            signal: abortController.signal,
            order: 'desc',
          }
        );
        if (abortController.signal.aborted) return;
        const loaded = response.turns
          .filter((turn) => turn.role === 'user' || turn.role === 'assistant')
          .map((turn) => turnMessage(projectId, turn))
          .reverse();
        setMessages(loaded);
        setHasMore(response.turns.length >= CHAT_PAGE_SIZE);
        setOffset(response.turns.length);
      } catch (err) {
        if (!abortController.signal.aborted && err instanceof ApiError && err.code === 'NOT_FOUND')
          reportMissingConversation(currentConversationId);
      } finally {
        if (!abortController.signal.aborted) {
          setIsChatLoading(false);
        }
      }
    };

    load();
    return () => {
      abortController.abort();
      loadMoreAbortRef.current?.abort();
    };
  }, [
    conversationId,
    projectId,
    session,
    prevConversationIdRef,
    messagesRef,
    setMessages,
    setOffset,
    setHasMore,
  ]);

  const loadMore = useCallback(async () => {
    if (!projectId || !conversationId || isLoadingMore || !hasMore) return;

    loadMoreAbortRef.current?.abort();
    const abortController = new AbortController();
    loadMoreAbortRef.current = abortController;

    setIsLoadingMore(true);
    try {
      const response = await sourceThreadApi.listTurns(
        projectId,
        conversationId,
        CHAT_PAGE_SIZE,
        offset,
        {
          order: 'desc',
          signal: abortController.signal,
        }
      );
      if (abortController.signal.aborted) return;
      if (response.turns.length === 0) {
        setHasMore(false);
        return;
      }
      const olderMessages = response.turns
        .filter((turn) => turn.role === 'user' || turn.role === 'assistant')
        .map((turn) => turnMessage(projectId, turn))
        .reverse();
      setMessages((prev) => [...olderMessages, ...prev]);
      setOffset((prev) => prev + response.turns.length);
      setHasMore(response.turns.length >= CHAT_PAGE_SIZE);
    } catch (err) {
      const isAbortError = abortController.signal.aborted || isSourceThreadRequestAborted(err);
      if (!isAbortError) {
        // Silently ignore.
      }
    } finally {
      if (!abortController.signal.aborted) {
        setIsLoadingMore(false);
      }
    }
  }, [
    projectId,
    conversationId,
    offset,
    hasMore,
    isLoadingMore,
    setMessages,
    setOffset,
    setHasMore,
  ]);

  return {
    messages,
    setMessages,
    messagesRef,
    input,
    setInput,
    isChatLoading,
    isLoadingMore,
    hasMore,
    loadMore,
  };
}
