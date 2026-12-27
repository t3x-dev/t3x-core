import type { WorkspaceChatBlock } from '@t3x-dev/api-client';
import { useCallback, useEffect, useState } from 'react';
import {
  type GitHubChangeStatus,
  getGitHubChange,
  sendGitHubChange,
} from '@/infrastructure/github';

export type GitHubBlock = Extract<WorkspaceChatBlock, { kind: 'github' }>;
export type { GitHubChangeStatus } from '@/infrastructure/github';

const POLL_MS = 3000;

/** A GitHub change prepared in chat. The server keeps its state, and only `send` writes. */
export function useGitHubChange(projectId: string, turnHash: string) {
  const [status, setStatus] = useState<GitHubChangeStatus>();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();

  const refresh = useCallback(async () => {
    try {
      setStatus(await getGitHubChange(projectId, turnHash));
      setError(undefined);
    } catch {
      setError('Could not check whether this was sent to GitHub.');
    }
  }, [projectId, turnHash]);
  useEffect(() => void refresh(), [refresh]);

  // Another tab or an earlier page may have sent it.
  useEffect(() => {
    if (status?.state !== 'running' || sending) return;
    const timer = setTimeout(refresh, POLL_MS);
    return () => clearTimeout(timer);
  }, [status, sending, refresh]);

  async function send() {
    if (sending || (status?.state !== 'ready' && status?.state !== 'failed')) return;
    setSending(true);
    setError(undefined);
    try {
      setStatus(await sendGitHubChange(projectId, turnHash));
    } catch (cause) {
      // The request may have arrived. The server knows, so ask before offering it again.
      await refresh();
      setError(cause instanceof Error ? cause.message : 'This was not sent to GitHub.');
    } finally {
      setSending(false);
    }
  }

  return { status, sending, error, send, refresh };
}
