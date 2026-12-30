import { useCallback, useEffect, useState } from 'react';
import { copyableChat } from '@/domain/workspaces/chatCopy';
import { useClipboard } from '@/hooks/shared/useClipboard';
import { fetchConversationSourceEvidence } from '@/queries/sourceEvidence';

const PAGE_SIZE = 100;

/** Copies every message of a chat, also the ones that are not on screen. */
export function useCopyChat(projectId: string) {
  const { copy } = useClipboard();
  const [state, setState] = useState<'copying' | 'copied' | 'failed'>();
  const copyChat = useCallback(
    async (id: string, name: string) => {
      setState('copying');
      try {
        const turns: { role: string; content: string }[] = [];
        for (;;) {
          const page = await fetchConversationSourceEvidence(projectId, id, {
            limit: PAGE_SIZE,
            offset: turns.length,
          });
          turns.push(...page.turns.items);
          if (!page.turns.items.length || turns.length >= page.turns.total) break;
        }
        setState((await copy(copyableChat(name, turns))) ? 'copied' : 'failed');
      } catch {
        setState('failed');
      }
    },
    [copy, projectId]
  );
  useEffect(() => {
    if (state !== 'copied' && state !== 'failed') return;
    const timer = window.setTimeout(() => setState(undefined), 2500);
    return () => window.clearTimeout(timer);
  }, [state]);
  return { state, copyChat };
}
