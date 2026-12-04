import type { findProjectById } from '@t3x-dev/storage';
import { projectMetadataFields } from './repository-profile';

export const descriptionLimit = 4096;

export function publicCard(
  project: NonNullable<Awaited<ReturnType<typeof findProjectById>>>,
  namespace: string | null,
  canRead: boolean
) {
  const { metadata, repository_profile } = projectMetadataFields(project.metadataJson);
  return {
    projectId: project.projectId,
    name: project.name,
    namespace,
    description:
      typeof metadata?.description === 'string'
        ? Array.from(metadata.description).slice(0, descriptionLimit).join('')
        : '',
    tags: repository_profile.tags,
    icon: repository_profile.icon,
    createdAt: project.createdAt.toISOString(),
    repositoryPath: canRead ? `/project/${encodeURIComponent(project.projectId)}` : null,
  };
}
