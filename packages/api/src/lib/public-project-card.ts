import type { findProjectById } from '@t3x-dev/storage';
import { projectMetadataFields } from './repository-profile';

export const descriptionLimit = 4096;

export function publicCard(
  project: NonNullable<Awaited<ReturnType<typeof findProjectById>>>,
  address: { namespace: string | null; canonical_path: string | null } | undefined,
  canRead: boolean,
  main?: { fields: number; updatedAt: string }
) {
  const { metadata, repository_profile } = projectMetadataFields(
    project,
    'public/explore/projects'
  );
  return {
    projectId: project.projectId,
    name: project.name,
    namespace: address?.namespace ?? null,
    description:
      typeof metadata?.description === 'string'
        ? Array.from(metadata.description).slice(0, descriptionLimit).join('')
        : '',
    tags: repository_profile.tags,
    icon: repository_profile.icon,
    createdAt: project.createdAt.toISOString(),
    repositoryPath: canRead ? `/project/${encodeURIComponent(project.projectId)}` : null,
    path: address?.canonical_path ?? null,
    fields: main?.fields ?? null,
    updatedAt: main?.updatedAt ?? null,
  };
}
