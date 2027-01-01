import { type PublicRepository, PublicRepositorySchema } from '@t3x-dev/api-client';
import { yvalueToTrees } from '@t3x-dev/core';
import { type AnyDB, listYSchemaCatalogReleases } from '@t3x-dev/storage';
import type { Context } from 'hono';
import { fieldOrderOfTemplate, orderSchema } from './field-order';
import { templateRootKey } from './project-copy';
import { countContent } from './public-repository';
import { visitorManifest } from './public-schema-projection';
import { shippedStarter } from './schema-ecosystem-starters';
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
  const shipped = await shippedStarter(canonicalName, version, view.artifactHash);
  if (!shipped) return { view, manifest: manifest.data };
  // The registry sorts names. Only the shipped file still has the order they were written in.
  const order = fieldOrderOfTemplate(shipped);
  const { schema, contribution } = manifest.data;
  return {
    view,
    manifest: {
      ...manifest.data,
      ...(schema && { schema: orderSchema(schema, order) }),
      ...(contribution && { contribution: orderSchema(contribution, order) }),
    },
    example: shipped.starter,
  };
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
    branch: 'main',
    branches: null,
    issues: 'off' as const,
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
