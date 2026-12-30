import { RepositoryProfileSchema } from '@t3x-dev/api-client';
import type { ProjectLogo } from '@t3x-dev/storage';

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

export const MAX_LOGO_BYTES = 256 * 1024;

/** The type the bytes really have. An SVG can hold scripts, so it is never accepted. */
export function pictureType(bytes: Buffer): ProjectLogo['mediaType'] | null {
  const text = bytes.toString('latin1', 0, 12);
  if (text.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (text.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (text.startsWith('RIFF') && text.endsWith('WEBP')) return 'image/webp';
  return null;
}
