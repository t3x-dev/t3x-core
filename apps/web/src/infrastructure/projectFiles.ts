import { API_V1, fetchWithTimeout, handleResponse } from './core';

export interface ProjectFile {
  /** Where the file is now. Null when the branch no longer has it. */
  path: string | null;
  moved: boolean;
  commit: string;
  value?: unknown;
}

export async function getProjectFile(projectId: string, path: string, commit?: string) {
  const query = new URLSearchParams({ path, ...(commit ? { commit } : {}) });
  return handleResponse<ProjectFile>(
    await fetchWithTimeout(`${API_V1}/projects/${encodeURIComponent(projectId)}/file?${query}`)
  );
}
