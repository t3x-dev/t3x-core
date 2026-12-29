import { RepositoryProfileSchema } from '@t3x-dev/api-client';

/** Where people read a logo: with access to the project, or as a visitor of a public one. */
type LogoSource = 'projects' | 'public/explore/projects';

/** The storage key is reserved; HTTP clients use repository_profile directly. */
export function projectMetadataFields(
  { projectId, metadataJson }: { projectId: string; metadataJson: string | null },
  source: LogoSource = 'projects'
) {
  const metadata = metadataJson ? JSON.parse(metadataJson) : null;
  const profile = metadata?.repository_profile;
  if (metadata) delete metadata.repository_profile;
  const icon = profile?.icon;
  return {
    metadata,
    repository_profile: RepositoryProfileSchema.parse({
      readme: profile?.readme ?? '',
      tags: profile?.tags ?? [],
      icon: icon?.image
        ? { ...icon, image: `${source}/${encodeURIComponent(projectId)}/logo/${icon.image}` }
        : icon,
    }),
  };
}
