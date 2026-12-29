import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import type { Project } from '../schema';
import { projectLogos } from '../schema-trees';
import { updateProject } from './projects';

export type ProjectLogo = Pick<typeof projectLogos.$inferSelect, 'mediaType' | 'bytes'>;

/** Show this picture as the project's icon, in place of any earlier one. */
export async function saveProjectLogo(
  db: AnyDB,
  projectId: string,
  { mediaType, bytes }: ProjectLogo
): Promise<Project | null> {
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  return db.transaction(async (tx) => {
    // Changing the icon locks the project and removes its earlier logo.
    const project = await updateProject(tx, projectId, {
      repositoryProfile: { icon: { key: 'image', color: 'slate', image: sha256 } },
    });
    if (project)
      await tx
        .insert(projectLogos)
        .values({ projectId, sha256, mediaType, byteLength: bytes.length, bytes });
    return project;
  });
}

export async function findProjectLogo(
  db: AnyDB,
  projectId: string,
  sha256: string
): Promise<ProjectLogo | null> {
  const [logo] = await db
    .select({ mediaType: projectLogos.mediaType, bytes: projectLogos.bytes })
    .from(projectLogos)
    .where(and(eq(projectLogos.projectId, projectId), eq(projectLogos.sha256, sha256)));
  return logo ? { ...logo, bytes: Buffer.from(logo.bytes) } : null;
}
