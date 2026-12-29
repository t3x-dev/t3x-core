import { API_V1, fetchWithTimeout, handleResponse } from './core';

/** End the session on the server. A hosted T3X signs in another way, so it replaces this file. */
export async function postLogout(): Promise<void> {
  const res = await fetchWithTimeout(`${API_V1}/auth/logout`, { method: 'POST' });
  if (res.status === 401) return;
  await handleResponse<{ logged_out: true }>(res);
}
