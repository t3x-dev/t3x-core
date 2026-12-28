import { API_V1, fetchWithTimeout, handleResponse } from './core';

interface TokenCount {
  requests: number;
  input_tokens: number;
  output_tokens: number;
}

export interface RepositoryStorage {
  project_id: string;
  name: string;
  deleted: boolean;
  files: number;
  chats: number;
  history: number;
  total: number;
}

export interface AccountUsage {
  ai: {
    summary: (TokenCount & { period: string })[];
    total: TokenCount;
    by_model: (TokenCount & { model: string })[];
    by_project: (TokenCount & { project_id: string | null; name: string | null })[];
  };
  storage: { total: number; repositories: RepositoryStorage[] };
  connected_apps: {
    key_id: string;
    name: string | null;
    client_id: string | null;
    requests: number;
  }[];
  checks: { project_id: string; name: string; checks: number }[];
}

/** Everything the signed-in account used in the last days, today included. */
export async function getAccountUsage(days: number, signal?: AbortSignal): Promise<AccountUsage> {
  const to = new Date();
  // Usage is counted in UTC days, so the range starts at the beginning of one.
  const from = new Date(
    Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate() - days + 1)
  );
  const query = new URLSearchParams({ from: from.toISOString(), to: to.toISOString() });
  const get = async <T>(path: string) =>
    handleResponse<T>(
      await fetchWithTimeout(`${API_V1}${path}?${query}`, undefined, 10_000, signal)
    );
  const [ai, account] = await Promise.all([
    get<AccountUsage['ai']>('/usage'),
    get<Omit<AccountUsage, 'ai'>>('/usage/account'),
  ]);
  return { ai, ...account };
}
