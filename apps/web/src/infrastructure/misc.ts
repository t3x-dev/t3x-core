/**
 * Miscellaneous API: Share Links, Templates, Webhooks, Providers, Import, SSE Streaming
 */

// Provider types live in `@/types/providers` so components can depend on
// them without crossing the v2 components → infrastructure boundary. We
// pull in the value (`toLocalProviderId`) plus the types we need in the
// HTTP adapters below, and re-export the same surface so existing
// `from '@/infrastructure'` consumers keep working.
import {
  type LocalProviderClientId,
  type LocalProviderCredentialInput,
  type LocalProviderId,
  type LocalProviderStatus,
  type ModelAccessConfig,
  type ProviderInfo,
  type RoleAssignment,
  type TestConnectionResult,
  toLocalProviderId,
} from '@/types/providers';
import { API_V1, ApiError, buildQueryString, fetchWithTimeout, handleResponse } from './core';

export type {
  LocalProviderCredentialInput,
  LocalProviderId,
  LocalProviderStatus,
  ModelAccessConfig,
  ProviderInfo,
  RoleAssignment,
  TestConnectionResult,
};
export { toLocalProviderId };

// ============================================================================
// Share Links
// ============================================================================

export interface ShareLink {
  id: string;
  token: string;
  entity_type: string;
  entity_id: string;
  project_id: string;
  created_by: string | null;
  created_at: string;
  expires_at: string | null;
  revoked_at: string | null;
}

export interface SharedRun {
  title: string | null;
  description: string | null;
  tags: string[];
  passed: boolean;
  score: number | null;
  latency_ms: number | null;
  total_tokens: number | null;
  model: string | null;
  assertions: Array<{ passed: boolean; message: string }>;
}

interface SharedComparisonSide {
  model: string;
  prompt_version: string;
  run_count: number;
  pass_rate: number;
  avg_score: number;
  avg_latency_ms: number;
  avg_tokens: number;
}

export interface SharedComparison {
  title: string;
  winner: string | null;
  control: SharedComparisonSide | null;
  treatment: SharedComparisonSide | null;
}

export interface ShareResolveResult {
  token_info: ShareLink;
  entity: SharedRun | SharedComparison | { digest: string };
  /** A shared version, as one page without scripts. */
  page?: string;
}

export async function createShareLink(
  entityType: 'run' | 'comparison' | 'commit',
  entityId: string,
  projectId?: string
): Promise<ShareLink> {
  const res = await fetchWithTimeout(`${API_V1}/share`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      entity_type: entityType,
      entity_id: entityId,
      project_id: projectId,
    }),
  });
  return handleResponse<ShareLink>(res);
}

export async function resolveShareLink(token: string): Promise<ShareResolveResult> {
  const res = await fetchWithTimeout(`${API_V1}/share/${token}`);
  return handleResponse<ShareResolveResult>(res);
}

export async function revokeShareLink(id: string): Promise<ShareLink> {
  const res = await fetchWithTimeout(`${API_V1}/share/${id}`, {
    method: 'DELETE',
  });
  return handleResponse<ShareLink>(res);
}

export async function listShareLinks(entityType: string, entityId: string): Promise<ShareLink[]> {
  const res = await fetchWithTimeout(
    `${API_V1}/share/entity/${entityType}/${encodeURIComponent(entityId)}`
  );
  return handleResponse<ShareLink[]>(res);
}

// ============================================================================
// Webhooks
// ============================================================================

export interface WebhookData {
  webhook_id: string;
  project_id: string | null;
  url: string;
  events: string[];
  secret: string | null;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface CreateWebhookInput {
  url: string;
  events: string[];
  secret?: string;
  project_id?: string;
}

export interface UpdateWebhookInput {
  url?: string;
  events?: string[];
  secret?: string;
  active?: boolean;
}

export async function listWebhooks(projectId?: string): Promise<WebhookData[]> {
  const query = buildQueryString({ project_id: projectId });
  const res = await fetchWithTimeout(`${API_V1}/webhooks${query ? `?${query}` : ''}`);
  return handleResponse<WebhookData[]>(res);
}

export async function createWebhook(input: CreateWebhookInput): Promise<WebhookData> {
  const res = await fetchWithTimeout(`${API_V1}/webhooks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return handleResponse<WebhookData>(res);
}

export async function updateWebhook(id: string, input: UpdateWebhookInput): Promise<WebhookData> {
  const res = await fetchWithTimeout(`${API_V1}/webhooks/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return handleResponse<WebhookData>(res);
}

export async function deleteWebhook(id: string): Promise<void> {
  const res = await fetchWithTimeout(`${API_V1}/webhooks/${id}`, {
    method: 'DELETE',
  });
  await handleResponse(res);
}

export async function testWebhook(id: string): Promise<{ status: number; ok: boolean }> {
  const res = await fetchWithTimeout(`${API_V1}/webhooks/${id}/test`, {
    method: 'POST',
  });
  return handleResponse<{ status: number; ok: boolean }>(res);
}

// ============================================================================
// Providers — types + `toLocalProviderId` live in `@/types/providers`.
// Only the HTTP adapters remain here.
// ============================================================================

export async function listProviders(): Promise<ProviderInfo[]> {
  const res = await fetchWithTimeout(`${API_V1}/providers`);
  return handleResponse<ProviderInfo[]>(res);
}

export async function getProviderRoles(): Promise<RoleAssignment[]> {
  const res = await fetchWithTimeout(`${API_V1}/providers/roles`);
  return handleResponse<RoleAssignment[]>(res);
}

export async function updateProviderRoles(roles: RoleAssignment[]): Promise<RoleAssignment[]> {
  const res = await fetchWithTimeout(`${API_V1}/providers/roles`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ roles }),
  });
  return handleResponse<RoleAssignment[]>(res);
}

export async function testProvider(providerId: string): Promise<TestConnectionResult> {
  const res = await fetchWithTimeout(
    `${API_V1}/providers/${encodeURIComponent(providerId)}/test`,
    { method: 'POST' },
    30000 // Longer timeout for connection test
  );
  return handleResponse<TestConnectionResult>(res);
}

export async function getLocalProviderStatus(
  providerId: LocalProviderClientId | string
): Promise<LocalProviderStatus> {
  const localProviderId = toLocalProviderId(providerId);
  if (!localProviderId) {
    throw new ApiError('INVALID_PROVIDER', `Provider "${providerId}" does not support local setup`);
  }

  const res = await fetchWithTimeout(`${API_V1}/providers/local/${localProviderId}`);
  return handleResponse<LocalProviderStatus>(res);
}

export async function upsertLocalProvider(
  providerId: LocalProviderClientId | string,
  input: LocalProviderCredentialInput
): Promise<LocalProviderStatus> {
  const localProviderId = toLocalProviderId(providerId);
  if (!localProviderId) {
    throw new ApiError('INVALID_PROVIDER', `Provider "${providerId}" does not support local setup`);
  }

  const res = await fetchWithTimeout(`${API_V1}/providers/local/${localProviderId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return handleResponse<LocalProviderStatus>(res);
}

export async function deleteLocalProvider(
  providerId: LocalProviderClientId | string
): Promise<LocalProviderStatus> {
  const localProviderId = toLocalProviderId(providerId);
  if (!localProviderId) {
    throw new ApiError('INVALID_PROVIDER', `Provider "${providerId}" does not support local setup`);
  }

  const res = await fetchWithTimeout(`${API_V1}/providers/local/${localProviderId}`, {
    method: 'DELETE',
  });
  return handleResponse<LocalProviderStatus>(res);
}

export async function getModelAccessConfig(): Promise<ModelAccessConfig> {
  const res = await fetchWithTimeout(`${API_V1}/providers/model-access`);
  return handleResponse<ModelAccessConfig>(res);
}

export async function updateModelAccessConfig(
  config: ModelAccessConfig
): Promise<ModelAccessConfig> {
  const res = await fetchWithTimeout(`${API_V1}/providers/model-access`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(config),
  });
  return handleResponse<ModelAccessConfig>(res);
}

// ============================================================================
// Project Provider Config
// ============================================================================

export interface ProjectProviderConfig {
  roles: RoleAssignment[];
}

export async function getProjectProviderConfig(
  projectId: string
): Promise<ProjectProviderConfig | null> {
  const res = await fetchWithTimeout(`${API_V1}/projects/${encodeURIComponent(projectId)}`);
  const project = await handleResponse<{
    project_id: string;
    provider_config: ProjectProviderConfig | null;
    [key: string]: unknown;
  }>(res);
  return project.provider_config ?? null;
}

export async function updateProjectProviderConfig(
  projectId: string,
  config: ProjectProviderConfig | null
): Promise<ProjectProviderConfig | null> {
  const res = await fetchWithTimeout(`${API_V1}/projects/${encodeURIComponent(projectId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider_config: config }),
  });
  const project = await handleResponse<{
    project_id: string;
    provider_config: ProjectProviderConfig | null;
    [key: string]: unknown;
  }>(res);
  return project.provider_config ?? null;
}
