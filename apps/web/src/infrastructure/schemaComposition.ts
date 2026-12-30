import type {
  ProjectSchemaVersionHistory,
  YSchemaArtifactFamily,
  YSchemaArtifactRegistryPage,
} from '@/types/schemaModules';
import { API_V1, fetchWithTimeout, handleResponse } from './core';

export async function loadYSchemaArtifactRegistry(
  projectId?: string,
  family?: YSchemaArtifactFamily
): Promise<YSchemaArtifactRegistryPage> {
  const path = projectId
    ? `/projects/${encodeURIComponent(projectId)}/yschema/artifacts`
    : '/yschema/artifacts';
  const query = family ? `family=${encodeURIComponent(family)}&limit=100` : 'limit=100';
  const response = await fetchWithTimeout(`${API_V1}${path}?${query}`);
  return handleResponse(response);
}

export async function loadProjectYSchemaVersions(
  projectId: string,
  family?: YSchemaArtifactFamily
): Promise<ProjectSchemaVersionHistory> {
  const query = family ? `?family=${encodeURIComponent(family)}` : '';
  const response = await fetchWithTimeout(
    `${API_V1}/projects/${encodeURIComponent(projectId)}/yschema/versions${query}`
  );
  return handleResponse(response);
}
