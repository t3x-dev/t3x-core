import { redirect } from 'next/navigation';
import { evaluationCompareHref, evaluationDeployHref } from '@/domain/evaluationLocation';

/** Agents are part of Run now. Old links lead there. */
export default async function DeployPage({
  searchParams,
}: {
  searchParams: Promise<{ project?: string | string[]; prepare?: string | string[] }>;
}) {
  const { project, prepare } = await searchParams;
  const projectId = typeof project === 'string' ? project.trim() : '';
  redirect(projectId ? evaluationDeployHref(projectId, prepare === '1') : evaluationCompareHref());
}
