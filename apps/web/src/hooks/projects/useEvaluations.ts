import { useQuery } from '@/hooks/shared/useQuery';
import { evaluationPageQuery, evaluationQuery } from '@/queries/evaluations';

export function useEvaluations(projectId: string, page: number) {
  return useQuery({
    queryKey: ['repository-evaluations', projectId, page],
    queryFn: () => evaluationPageQuery(projectId, page),
    staleTime: 0,
  });
}

export function useEvaluation(id: string, projectId?: string | null) {
  return useQuery({
    queryKey: ['evaluation', projectId, id],
    queryFn: () => evaluationQuery(id, projectId),
    staleTime: 0,
  });
}
