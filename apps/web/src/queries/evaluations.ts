import { requireEvaluation } from '@/domain/project/evaluation';
import { getEngineRun, listEngineRuns } from '@/infrastructure/runner';

export const PAGE_SIZE = 20;

export async function evaluationPageQuery(projectId: string, page: number) {
  if (!projectId) throw new Error('Select a repository.');
  const data = await listEngineRuns({
    project_id: projectId,
    offset: (page - 1) * PAGE_SIZE,
    limit: PAGE_SIZE + 1,
  });
  const rows = data.runs.slice(0, PAGE_SIZE).map((row) => requireEvaluation(row, projectId));
  return { rows, hasMore: data.runs.length > PAGE_SIZE };
}

export async function evaluationQuery(id: string, projectId?: string | null) {
  if (!id) throw new Error('Select a run.');
  return requireEvaluation(await getEngineRun(id), projectId, id);
}
