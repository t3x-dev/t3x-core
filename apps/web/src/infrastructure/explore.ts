import {
  ExploreSchemaReleaseSchema,
  PublicCatalogTagSuggestionsSchema,
  PublicProjectDetailSchema,
  PublicProjectPageSchema,
  PublicRepositorySchema,
  SchemaTargetPageSchema,
} from '@t3x-dev/api-client';
import { publicRepositoryQuery } from '@/domain/project/publicRepository';
import { API_V1, ApiError, fetchWithTimeout, handleResponse } from './core';
import { listProjectPage } from './projects';

/** Public Explore reads use the same projection even when the browser has a session cookie. */
export async function readGuestExplore(path: string, signal?: AbortSignal) {
  return handleResponse(
    await fetchWithTimeout(
      `${API_V1}/public/explore/${path}`,
      { credentials: 'omit' },
      undefined,
      signal
    )
  );
}

export async function fetchGuestProjects(query: string, signal?: AbortSignal) {
  return PublicProjectPageSchema.parse(await readGuestExplore(`projects?${query}`, signal));
}

export async function fetchPublicCatalogTags(query: string, signal?: AbortSignal) {
  return PublicCatalogTagSuggestionsSchema.parse(await readGuestExplore(`tags?${query}`, signal));
}

export async function fetchGuestProject(projectId: string, signal?: AbortSignal) {
  return PublicProjectDetailSchema.parse(
    await readGuestExplore(`projects/${encodeURIComponent(projectId)}`, signal)
  );
}

/** Null when the project is private or does not exist. The server never says which. */
export async function fetchPublicRepository(key: string, signal?: AbortSignal) {
  const [owner, name] = JSON.parse(key) as [string, string];
  try {
    return PublicRepositorySchema.parse(
      await readGuestExplore(publicRepositoryQuery(owner, name), signal)
    );
  } catch (error) {
    if (error instanceof ApiError && error.code === 'NOT_FOUND') return null;
    throw error;
  }
}

/** The projects this person changed last, newest first. */
export async function fetchOwnRecentProjects(_scope: string, signal?: AbortSignal) {
  const { items } = await listProjectPage(
    4,
    '',
    undefined,
    { editable: true, sort: 'updated', include_fields: true },
    signal
  );
  return items;
}

export async function fetchPublicProjects(query: string, signal?: AbortSignal) {
  return PublicProjectPageSchema.parse(
    await handleResponse(
      await fetchWithTimeout(`${API_V1}/explore/projects?${query}`, undefined, undefined, signal)
    )
  );
}
export async function fetchPublicProject(projectId: string, signal?: AbortSignal) {
  return PublicProjectDetailSchema.parse(
    await handleResponse(
      await fetchWithTimeout(
        `${API_V1}/explore/projects/${encodeURIComponent(projectId)}`,
        undefined,
        undefined,
        signal
      )
    )
  );
}
export async function fetchSchemaTargets(query: string, signal?: AbortSignal) {
  return SchemaTargetPageSchema.parse(
    await handleResponse(
      await fetchWithTimeout(
        `${API_V1}/explore/schema-targets?${query}`,
        undefined,
        undefined,
        signal
      )
    )
  );
}
function checkRelease(payload: unknown, query: string) {
  const result = ExploreSchemaReleaseSchema.parse(payload);
  const params = new URLSearchParams(query);
  const expectedHash = params.get('expectedHash');
  if (
    (expectedHash !== null && result.artifactHash !== expectedHash) ||
    (expectedHash === null && result.item.identity.ownerProjectId !== null) ||
    result.item.release.hash !== result.artifactHash ||
    result.item.identity.canonicalName !== params.get('canonicalName') ||
    result.item.release.version !== params.get('version') ||
    (params.has('sourceProjectId') &&
      result.item.identity.ownerProjectId !== params.get('sourceProjectId'))
  ) {
    throw new Error('Release does not match the selected source, version and hash.');
  }
  return result;
}

export async function fetchGuestRelease(query: string, signal?: AbortSignal) {
  return checkRelease(await readGuestExplore(`schema-release?${query}`, signal), query);
}

export async function fetchExploreRelease(query: string, signal?: AbortSignal) {
  return checkRelease(
    await handleResponse(
      await fetchWithTimeout(
        `${API_V1}/explore/schema-release?${query}`,
        undefined,
        undefined,
        signal
      )
    ),
    query
  );
}
