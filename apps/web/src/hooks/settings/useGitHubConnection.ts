import { useCallback, useEffect, useState } from 'react';
import {
  connectGitHub,
  disconnectGitHub,
  type GitHubConnection,
  getGitHubConnection,
} from '@/infrastructure/github';

export function useGitHubConnection() {
  const [connection, setConnection] = useState<GitHubConnection>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  const run = useCallback(async (request: () => Promise<GitHubConnection>) => {
    setBusy(true);
    setError(undefined);
    try {
      setConnection(await request());
      return true;
    } catch (cause) {
      setError(cause);
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  const load = useCallback(() => run(getGitHubConnection), [run]);
  useEffect(() => void load(), [load]);

  return {
    connection,
    busy,
    error,
    load,
    connect: (token: string) => run(() => connectGitHub(token)),
    disconnect: () => run(disconnectGitHub),
  };
}
