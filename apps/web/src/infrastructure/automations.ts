import { API_V1, fetchWithTimeout, handleResponse } from './core';
import type { WebhookData } from './misc';

export interface Automations {
  projects: { project_id: string; name: string; can_edit: boolean }[];
  webhooks: WebhookData[];
}

export async function getAutomations(signal?: AbortSignal): Promise<Automations> {
  return handleResponse(
    await fetchWithTimeout(`${API_V1}/automations`, undefined, undefined, signal)
  );
}
