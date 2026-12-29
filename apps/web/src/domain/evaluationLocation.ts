import { getProjectIdRepoPath } from './project/repoPath';

export function evaluationCompareHref(
  projectId?: string | null,
  selection: Record<string, string> = {}
) {
  const params = new URLSearchParams(selection);
  if (projectId) params.set('project', projectId);
  return params.size ? `/deploy/compare?${params}` : '/deploy/compare';
}

/** The agents of one repository, and the runs that prepare a comparison with them. */
export function runAgentsHref(base: string, prepare = false) {
  return `${base}/checks?view=agents${prepare ? '&prepare=1' : ''}`;
}

export function evaluationDeployHref(projectId: string, prepare = false) {
  return runAgentsHref(getProjectIdRepoPath(projectId), prepare);
}
