import { API_V1, fetchWithTimeout, handleResponse } from './core';
import type { WebhookData } from './misc';
import type { Recipe } from './recipes';

export interface Automations {
  projects: { project_id: string; name: string; can_edit: boolean }[];
  recipes: Recipe[];
  webhooks: WebhookData[];
}

export async function getAutomations(signal?: AbortSignal): Promise<Automations> {
  return handleResponse(
    await fetchWithTimeout(`${API_V1}/automations`, undefined, undefined, signal)
  );
}
