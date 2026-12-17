import { useEffect, useState } from 'react';
import { fetchTurns } from '@/queries/turns';
import type { Turn } from '@/types/api';

const previewPageSize = 6;
export function useChatPreview(project_id: string, conversation_id: string) {
  const [messages, setMessages] = useState<Turn[]>([]);
  const [error, setError] = useState(false);
  const [more, setMore] = useState(true);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void fetchTurns(project_id, conversation_id, {
      order: 'desc',
      limit: previewPageSize,
      offset,
      signal: controller.signal,
    })
      .then(({ turns }) => {
        if (controller.signal.aborted) return;
        if (
          turns.some(
            (turn) => turn.project_id !== project_id || turn.conversation_id !== conversation_id
          )
        )
          throw new Error('Chat changed');
        setMessages((prev) => [...prev, ...turns]);
        setMore(turns.length === previewPageSize);
        setLoading(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setMessages([]);
          setError(true);
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [project_id, conversation_id, offset]);
  return { messages, error, more, loading, loadEarlier: () => setOffset(messages.length) };
}
