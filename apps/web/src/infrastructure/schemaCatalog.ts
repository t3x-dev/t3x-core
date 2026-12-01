import {
  SchemaCatalogCollectionsSchema,
  SchemaCatalogPageSchema,
  type SchemaReleasePresentationReference,
  StatePresentationResultSchema,
} from '@t3x-dev/api-client';
import { API_V1, fetchWithTimeout, handleResponse } from './core';
import { fetchExploreRelease, readGuestExplore } from './explore';

export async function fetchGuestCatalog(query: string, signal?: AbortSignal) {
  return SchemaCatalogPageSchema.parse(await readGuestExplore(`catalog?${query}`, signal));
}

export async function fetchGuestCollections() {
  return SchemaCatalogCollectionsSchema.parse(await readGuestExplore('collections')).items;
}

export async function fetchSchemaCatalog(
  projectId: string | null,
  query: string,
  signal?: AbortSignal
) {
  const path = projectId
    ? `${API_V1}/projects/${encodeURIComponent(projectId)}/yschema/catalog`
    : `${API_V1}/yschema/catalog`;
  return SchemaCatalogPageSchema.parse(
    await handleResponse(await fetchWithTimeout(`${path}?${query}`, undefined, undefined, signal))
  );
}
export async function fetchSchemaCollections() {
  return SchemaCatalogCollectionsSchema.parse(
    await handleResponse(await fetchWithTimeout(`${API_V1}/yschema/catalog/collections`))
  ).items;
}
export async function fetchSchemaIntroduction(
  reference: Pick<SchemaReleasePresentationReference, 'projectId' | 'commitDigest'> & {
    presentationDigest?: string;
  }
) {
  const query = reference.presentationDigest
    ? `?presentation_digest=${encodeURIComponent(reference.presentationDigest)}`
    : '';
  const result = StatePresentationResultSchema.parse(
    await handleResponse(
      await fetchWithTimeout(
        `${API_V1}/projects/${encodeURIComponent(reference.projectId)}/commits/${encodeURIComponent(reference.commitDigest)}/presentation${query}`
      )
    )
  );
  if (
    result.commitDigest !== reference.commitDigest ||
    (reference.presentationDigest && result.presentation?.digest !== reference.presentationDigest)
  ) {
    throw new Error('Introduction does not match the selected release');
  }
  return result.presentation;
}

export type SchemaReleaseReading = {
  artifactHash: string;
  readme: string | null;
  manifest: Record<string, unknown>;
};

/** Resolve release reading lazily; discovery lists never download entire manifests. */
export async function fetchSchemaReleaseReading(
  projectId: string | null,
  canonicalName: string,
  version: string,
  hash: string,
  sourceProjectId?: string
) {
  const query = new URLSearchParams({
    canonicalName,
    version,
    expectedHash: hash,
    ...(sourceProjectId ? { sourceProjectId } : {}),
  });
  if (!projectId) return fetchExploreRelease(query.toString());
  const result = await handleResponse<SchemaReleaseReading>(
    await fetchWithTimeout(
      `${API_V1}/projects/${encodeURIComponent(projectId)}/schema-studio/source?${query}`
    )
  );
  if (result.artifactHash !== hash)
    throw new Error('Release reading does not match the selected hash.');
  return result;
}
