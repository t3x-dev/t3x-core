import { type PublicRepository, PublicRepositorySchema } from '@t3x-dev/api-client';
import { yvalueToTrees } from '@t3x-dev/core';
import { type AnyDB, listYSchemaCatalogReleases } from '@t3x-dev/storage';
import { sha256CompositionValue } from '@t3x-dev/yschema';
import type { Context } from 'hono';
import { templateRootKey } from './project-copy';
import { countContent } from './public-repository';
import { visitorManifest } from './public-schema-projection';
import { schemaEcosystemStarters } from './schema-ecosystem-starters';
import { resolveStudioSource } from './schema-studio';

const VERSIONS_SHOWN = 30;

/** One exact public release, without the private records that its manifest can hold. */
export async function readVisitorRelease(
  c: Context,
  db: AnyDB,
  release: { canonicalName: string; version: string; hash: string }
) {
  const { canonicalName, version, hash } = release;
  const view = await resolveStudioSource(c, db, {
    sourceProjectId: null,
    canonicalName,
    version,
    artifactHash: hash,
  });
  if (!view) return null;
  const manifest = visitorManifest.safeParse(view.manifest);
  if (!manifest.success) return null;
  // These examples are shipped by T3X. Match the complete release before displaying a sample.
  const shipped = schemaEcosystemStarters.find(
    (item) => item.canonicalName === canonicalName && item.version === version
  );
  const example =
    shipped && (await sha256CompositionValue(shipped)) === view.artifactHash
      ? shipped.starter
      : undefined;
  return { view, manifest: manifest.data, example };
}

/** An official template answers at `/owner/name` the way any public project does. */
export async function readPublicTemplate(
  c: Context,
  db: AnyDB,
  owner: string,
  name: string,
  introductionOnly: boolean
): Promise<PublicRepository | null> {
  const page = await listYSchemaCatalogReleases(db, {
    registry_only: true,
    canonical_name: `${owner}/${name}`.toLowerCase(),
    limit: VERSIONS_SHOWN,
  });
  const latest = page.items[0];
  // Only T3X publishes official releases, so nobody can take a name under another owner.
  if (latest?.identity.visibility !== 'official') return null;
  const { identity, release } = latest;
  const read = await readVisitorRelease(c, db, {
    canonicalName: identity.canonicalName,
    version: release.version,
    hash: release.hash,
  });
  if (!read) return null;
  const { manifest, example } = read;
  const [namespace, slug] = identity.canonicalName.split('/');
  const trees = example
    ? yvalueToTrees({ [templateRootKey(identity.canonicalName)]: example } as never)
    : [];
  const definition = manifest.schema ?? manifest.contribution;
  return PublicRepositorySchema.parse({
    project: {
      projectId: `template:${identity.canonicalName}`,
      name: slug,
      namespace,
      description: identity.description ?? '',
      tags: identity.tags.filter((tag) => !tag.startsWith('ecosystem:')),
      icon: null,
      createdAt: page.items.at(-1)!.release.publishedAt,
      repositoryPath: null,
      path: `/${identity.canonicalName}`,
      fields: example ? countContent({ trees, relations: [] }) : null,
      updatedAt: release.publishedAt,
    },
    readme: manifest.readme ?? '',
    values: introductionOnly
      ? null
      : {
          content: { trees },
          schema: definition
            ? {
                name: identity.displayName ?? identity.canonicalName,
                version: release.version,
                definition,
              }
            : null,
          commits: page.items.map((item) => ({
            hash: item.release.hash,
            message: `Version ${item.release.version}`,
            operations: item.definition.pathCount,
            who: identity.publisher,
            at: item.release.publishedAt,
          })),
          moreCommits: page.has_more,
        },
    use: introductionOnly
      ? null
      : {
          kind: 'template',
          name: identity.canonicalName,
          version: release.version,
          hash: release.hash,
          title: identity.displayName ?? identity.canonicalName,
          content: !!example,
          structure: !!definition,
        },
  });
}
