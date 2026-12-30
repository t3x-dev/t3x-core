/** One project as one file, to move it between two T3X installations. */

import { API_V1, fetchWithTimeout, handleResponse } from './core';
import type { ProjectDetail } from './types';

/** A large project takes a while to pack, send and check. */
const TIMEOUT = 10 * 60_000;

export interface ProjectFileBranch {
  name: string;
  /** `apart`: both sides have moved on, or it needs an approval. The versions are on `kept_as`. */
  outcome: 'added' | 'moved' | 'unchanged' | 'apart';
  kept_as: string;
  head: string | null;
}
export interface AddedFromFile {
  versions: number;
  conversations: number;
  files: number;
  conversations_left_out: number;
  branches: ProjectFileBranch[];
}

export async function downloadProjectFile(projectId: string): Promise<Blob> {
  const query = new URLSearchParams({ project_id: projectId });
  const response = await fetchWithTimeout(`${API_V1}/export/project?${query}`, undefined, TIMEOUT);
  if (!response.ok) await handleResponse(response);
  return response.blob();
}

export async function createProjectFromFile(
  file: File,
  name: string,
  namespace: string
): Promise<Pick<ProjectDetail, 'project_id'>> {
  const body = new FormData();
  body.append('file', file);
  body.append('name', name);
  body.append('namespace', namespace);
  return handleResponse(
    await fetchWithTimeout(`${API_V1}/import/project`, { method: 'POST', body }, TIMEOUT)
  );
}

export async function addVersionsFromFile(projectId: string, file: File): Promise<AddedFromFile> {
  const body = new FormData();
  body.append('file', file);
  return handleResponse(
    await fetchWithTimeout(
      `${API_V1}/projects/${encodeURIComponent(projectId)}/import`,
      { method: 'POST', body },
      TIMEOUT
    )
  );
}
