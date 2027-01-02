import type { AnyDB, YSchemaArtifactVersionView } from '@t3x-dev/storage';
import {
  findYSchemaArtifactVersion,
  listPublicYSchemaArtifactVersionRefs,
  type UpsertYSchemaArtifactVersionInput,
  upsertYSchemaArtifactVersion,
} from '@t3x-dev/storage';
import {
  builtInYSchemaCores,
  builtInYSchemaModules,
  type NodeSchema,
  sha256CompositionValue,
  type YSchemaCompositionDraft,
  type YSchemaCompositionDraftV2,
  type YSchemaCoreArtifact,
  type YSchemaModuleArtifactV2,
  type YSchemaModuleManifest,
} from '@t3x-dev/yschema';
import type { Context } from 'hono';
import { schemaEcosystemStarters } from './schema-ecosystem-starters';
import { SchemaSourceUnavailableError, schemaSourceAdoptionReason } from './schema-studio';
import { FILES_SCHEMA_NAME, STARTER_SCHEMA_NAME } from './workspace-starter-schema';
import { resolveBuiltInYSchema } from './yschema-registry';

export async function ensureBuiltInYSchemaArtifacts(db: AnyDB): Promise<number> {
  const entries: Omit<UpsertYSchemaArtifactVersionInput, 'artifact_hash'>[] = [];
  // The legacy default bindings are exact versioned contracts too, not aliases
  // to the current Core or Starter. Persist their own immutable source releases.
  for (const canonicalName of [
    't3x/prd',
    't3x/skill',
    't3x/prompt',
    STARTER_SCHEMA_NAME,
    FILES_SCHEMA_NAME,
  ]) {
    const schema = resolveBuiltInYSchema(canonicalName)!;
    const version = String(schema.version);
    const manifest = {
      apiVersion: 't3x.dev/yschema-blueprint/v1',
      canonicalName,
      version,
      title: schema.name,
      source: 'official',
      license: 'Apache-2.0',
      schema,
    };
    entries.push({
      artifact_id: artifactId(canonicalName),
      artifact_version_id: artifactVersionId(canonicalName, version),
      canonical_name: canonicalName,
      family: canonicalName.split('/')[1],
      kind: 'schema',
      visibility: 'official',
      version,
      status: 'active',
      manifest_json: manifest,
      path_count: countNodePaths(schema.nodes),
      created_by: 't3x:built-in-seed',
      provides: [],
      requires: [],
    });
  }
  const artifacts: Array<YSchemaCoreArtifact | YSchemaModuleManifest> = [
    ...builtInYSchemaCores,
    ...builtInYSchemaModules,
  ];
  for (const artifact of artifacts) {
    const nodes =
      artifact.apiVersion === 't3x.dev/yschema-core/v1'
        ? artifact.schema.nodes
        : (artifact.contribution.nodes ?? {});
    entries.push({
      artifact_id: artifactId(artifact.canonicalName),
      artifact_version_id: artifactVersionId(artifact.canonicalName, artifact.version),
      canonical_name: artifact.canonicalName,
      family: artifact.family,
      kind: artifact.apiVersion === 't3x.dev/yschema-core/v1' ? 'core' : 'module',
      visibility: artifact.source === 'official' ? 'official' : 'community',
      version: artifact.version,
      status: artifact.status,
      manifest_json: artifact as unknown as Record<string, unknown>,
      path_count: countNodePaths(nodes),
      created_by: 't3x:built-in-seed',
      provides: artifact.provides,
      requires: artifact.apiVersion === 't3x.dev/yschema-module/v1' ? artifact.requires : [],
    });
  }
  for (const artifact of schemaEcosystemStarters) {
    entries.push({
      artifact_id: artifactId(artifact.canonicalName),
      artifact_version_id: artifactVersionId(artifact.canonicalName, artifact.version),
      canonical_name: artifact.canonicalName,
      family: 'general',
      kind: 'module',
      display_name: artifact.title,
      description: artifact.description,
      tags: artifact.tags,
      visibility: 'official',
      version: artifact.version,
      status: artifact.status,
      manifest_json: artifact as unknown as Record<string, unknown>,
      path_count: countNodePaths(artifact.contribution.nodes ?? {}),
      created_by: 't3x:built-in-seed',
      provides: artifact.provides.map((item) => item.capability),
      requires: [],
    });
  }
  const names = [...new Set(entries.map((entry) => entry.canonical_name))];
  const existing = await listPublicYSchemaArtifactVersionRefs(db, names);
  const existingRefs = new Set(
    existing.map(({ canonicalName, version }) => JSON.stringify([canonicalName, version]))
  );
  const missing = entries.filter(
    ({ canonical_name, version }) => !existingRefs.has(JSON.stringify([canonical_name, version]))
  );
  if (missing.length) {
    await db.transaction(async (tx) => {
      for (const entry of missing) {
        await upsertYSchemaArtifactVersion(tx, {
          ...entry,
          artifact_hash: await sha256CompositionValue(entry.manifest_json),
        });
      }
    });
  }
  return missing.length;
}

export async function resolveCompositionArtifacts(
  db: AnyDB,
  composition: YSchemaCompositionDraft,
  projectId?: string,
  c?: Context
): Promise<{ core: YSchemaCoreArtifact; modules: YSchemaModuleManifest[] }> {
  const [coreView, ...moduleViews] = await Promise.all([
    findYSchemaArtifactVersion(db, {
      canonical_name: composition.core.canonicalName,
      version: composition.core.version,
      project_id: projectId,
    }),
    ...composition.modules.map((module) =>
      findYSchemaArtifactVersion(db, {
        canonical_name: module.canonicalName,
        version: module.version,
        project_id: projectId,
      })
    ),
  ]);
  const fallbackCore =
    builtInYSchemaCores.find((artifact) => artifact.family === composition.family) ??
    builtInYSchemaCores[0];
  if (!fallbackCore) throw new Error('No built-in YSchema Core artifacts are registered.');
  for (const view of [coreView, ...moduleViews]) {
    if (!view) continue;
    const reason = await schemaSourceAdoptionReason(c, db, projectId ?? '', view);
    if (reason) throw new SchemaSourceUnavailableError(reason);
  }
  return {
    core: (coreView?.manifest ?? fallbackCore) as unknown as YSchemaCoreArtifact,
    modules: moduleViews.flatMap((item) =>
      item?.kind === 'module' ? [item.manifest as unknown as YSchemaModuleManifest] : []
    ),
  };
}

export async function resolveCompositionArtifactsV2(
  db: AnyDB,
  composition: YSchemaCompositionDraftV2,
  projectId?: string,
  c?: Context
): Promise<YSchemaModuleArtifactV2[]> {
  const views = await Promise.all(
    composition.modules.map((module) =>
      findYSchemaArtifactVersion(db, {
        canonical_name: module.canonicalName,
        version: module.version,
        project_id: projectId,
      })
    )
  );
  for (const view of views) {
    if (!view) continue;
    const reason = await schemaSourceAdoptionReason(c, db, projectId ?? '', view);
    if (reason) throw new SchemaSourceUnavailableError(reason);
  }
  return views.flatMap((view) =>
    view && view.kind !== 'schema' ? [artifactViewToOpenModule(view)] : []
  );
}

export function artifactViewToOpenModule(
  view: YSchemaArtifactVersionView
): YSchemaModuleArtifactV2 {
  const manifest = view.manifest as Record<string, unknown>;
  if (manifest.apiVersion === 't3x.dev/yschema-module/v2') {
    return manifest as unknown as YSchemaModuleArtifactV2;
  }
  const module = manifest.apiVersion === 't3x.dev/yschema-module/v1';
  const contribution = asRecord(manifest.contribution);
  const schema = asRecord(manifest.schema);
  const family = typeof manifest.family === 'string' ? manifest.family : 'general';
  const domain = typeof manifest.domain === 'string' ? manifest.domain.toLowerCase() : 'foundation';
  const provides = Array.isArray(manifest.provides)
    ? manifest.provides.flatMap((capability) =>
        typeof capability === 'string' ? [{ capability, version: 1 }] : []
      )
    : [];
  const requires =
    module && Array.isArray(manifest.requires)
      ? manifest.requires.filter((value): value is string => typeof value === 'string')
      : [];
  return {
    apiVersion: 't3x.dev/yschema-module/v2',
    canonicalName: view.canonicalName,
    version: view.version,
    title: String(manifest.title ?? view.canonicalName),
    description: String(manifest.description ?? ''),
    status: view.status === 'draft' || view.status === 'deprecated' ? view.status : 'active',
    source:
      manifest.source === 'team' || manifest.source === 'community' ? manifest.source : 'official',
    tags: [
      ...(module ? [] : ['role:core']),
      `type:${family}`,
      `domain:${domain.replace(/\s+/g, '-')}`,
      `source:${manifest.source === 'team' || manifest.source === 'community' ? manifest.source : 'official'}`,
    ],
    compatibility: { yschema: ['0.1'] },
    provides,
    imports: [],
    suggests: requires.map((capability) => ({ capability, version: 1 })),
    contribution: {
      nodes: (module
        ? contribution.nodes
        : schema.nodes) as YSchemaModuleArtifactV2['contribution']['nodes'],
      relationTypes: (module
        ? contribution.relationTypes
        : schema.relationTypes) as YSchemaModuleArtifactV2['contribution']['relationTypes'],
      rules: (module
        ? contribution.rules
        : schema.rules) as YSchemaModuleArtifactV2['contribution']['rules'],
      ...((module ? contribution : schema).functions
        ? {
            functions: (module ? contribution : schema)
              .functions as YSchemaModuleArtifactV2['contribution']['functions'],
          }
        : {}),
    },
    registry: {
      ...asRecord(manifest.registry),
      legacyApiVersion: manifest.apiVersion,
      artifactHash: view.artifactHash,
    },
  };
}

export function artifactViewToManifest(view: YSchemaArtifactVersionView): Record<string, unknown> {
  const manifest = view.manifest as Record<string, unknown>;
  const module =
    manifest.apiVersion === 't3x.dev/yschema-module/v1' ||
    manifest.apiVersion === 't3x.dev/yschema-module/v2';
  const schema = manifest.apiVersion === 't3x.dev/yschema-blueprint/v1' || view.kind === 'schema';
  const family = typeof manifest.family === 'string' ? manifest.family : 'general';
  const domain =
    typeof manifest.domain === 'string'
      ? manifest.domain.toLowerCase().replace(/[^a-z0-9]+/g, '-')
      : 'foundation';
  const declaredTags = Array.isArray(manifest.tags)
    ? manifest.tags.filter((tag): tag is string => typeof tag === 'string')
    : [];
  const derivedTags = [
    ...(module || schema ? [] : ['role:core']),
    `type:${family}`,
    `domain:${domain}`,
    `version:${view.version}`,
    `source:${manifest.source === 'team' || manifest.source === 'community' ? manifest.source : 'official'}`,
    `status:${view.status}`,
    schema ? 'artifact:schema' : module ? 'contribution:structure' : 'contribution:foundation',
  ];
  return {
    ...manifest,
    artifactId: view.artifactId,
    artifactVersionId: view.artifactVersionId,
    canonicalName: view.canonicalName,
    version: view.version,
    status: view.status,
    artifactHash: view.artifactHash,
    updatedAt: view.createdAt.toISOString(),
    visibility: view.visibility,
    ownerProjectId: view.ownerProjectId,
    publisherNamespaceId: view.publisherNamespaceId,
    displayName: view.displayName ?? manifest.title ?? view.canonicalName,
    catalogDescription: view.description ?? manifest.description ?? '',
    catalogTags: view.tags,
    lifecycleStatus: view.lifecycleStatus,
    archivedAt: view.archivedAt?.toISOString() ?? null,
    metadataRevision: view.metadataRevision,
    declaredTags,
    derivedTags,
    tags: Array.from(new Set([...declaredTags, ...derivedTags])).sort(),
    versions: view.versions.map((version) => ({
      version: version.version,
      status: version.status,
      updatedAt: version.createdAt.toISOString(),
    })),
  };
}

function artifactId(canonicalName: string): string {
  return `ysa_${canonicalName.replace(/[^a-zA-Z0-9]+/g, '_')}`;
}

function artifactVersionId(canonicalName: string, version: string): string {
  return `${artifactId(canonicalName)}_${version.replace(/[^a-zA-Z0-9]+/g, '_')}`;
}

function countNodePaths(nodes: Record<string, NodeSchema>): number {
  let count = 0;
  for (const node of Object.values(nodes)) {
    count += 1 + Object.keys(node.slots ?? {}).length;
    if (node.children && node.children !== 'any') count += countNodePaths(node.children);
  }
  return count;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
