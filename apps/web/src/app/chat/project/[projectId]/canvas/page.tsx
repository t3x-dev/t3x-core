import { redirect } from 'next/navigation';
import { getProjectIdRepoPath } from '@/domain/project/repoPath';
import { legacyCanvasLocation } from '@/domain/project/repositoryLocation';

type LegacyCanvasSearchParams = Record<string, string | string[] | undefined>;

export default async function ChatProjectCanvasPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<LegacyCanvasSearchParams>;
}) {
  const [{ projectId }, query] = await Promise.all([params, searchParams]);
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (Array.isArray(value)) {
      for (const item of value) search.append(key, item);
    } else if (value !== undefined) search.set(key, value);
  }
  redirect(legacyCanvasLocation(getProjectIdRepoPath(projectId), search));
}
