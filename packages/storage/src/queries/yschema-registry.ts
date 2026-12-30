import { normalizeCatalogTags } from '@t3x-dev/application';
import { and, desc, eq, exists, ilike, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import {
  yschemaArtifactCapabilities,
  yschemaArtifacts,
  yschemaArtifactVersions,
  yschemaCompositionSnapshots,
} from '../schema';
import { projectImportIds } from '../schema-transition-commits';
import { type CursorPage, decodeCursor, toCursorPage } from './pagination';

export type YSchemaArtifactVisibility = 'community' | 'official' | 'private' | 'team';

export interface UpsertYSchemaArtifactVersionInput {
  artifact_id: string;
  artifact_version_id: string;
  canonical_name: string;
  family: string;
  kind: 'core' | 'module' | 'schema';
  display_name?: string;
  description?: string;
  tags?: string[];
  owner_project_id?: string;
  publisher_namespace_id?: string;
  visibility: YSchemaArtifactVisibility;
  version: string;
  status: 'active' | 'published' | 'deprecated' | 'draft';
  manifest_json: Record<string, unknown>;
  artifact_hash: string;
  path_count: number;
  created_by?: string;
  provides: string[];
  requires: string[];
}

export interface YSchemaArtifactVersionView {
  artifactId: string;
  artifactVersionId: string;
  canonicalName: string;
  family: string;
  kind: string;
  displayName: string | null;
  description: string | null;
  tags: string[];
  lifecycleStatus: string;
  archivedAt: Date | null;
  metadataRevision: number;
  ownerProjectId: string | null;
  publisherNamespaceId: string | null;
  visibility: string;
  version: string;
  status: string;
  manifest: Record<string, unknown>;
  artifactHash: string;
  pathCount: number;
  createdAt: Date;
  updatedAt: Date;
  versions: Array<{ version: string; status: string; createdAt: Date }>;
}

export interface ListYSchemaArtifactsOptions {
  project_id?: string;
  family?: string;
  kind?: 'core' | 'module' | 'schema';
  visibility?: YSchemaArtifactVisibility;
  search?: string;
  cursor?: string;
  limit?: number;
}

export interface FindYSchemaArtifactVersionInput {
  canonical_name: string;
  version: string;
  project_id?: string;
}

export interface ListProjectYSchemaVersionHistoryOptions {
  project_id: string;
  family?: string;
  kind?: 'core' | 'module' | 'schema';
}

export type PublishYSchemaArtifactVersionInput = UpsertYSchemaArtifactVersionInput & {
  status: 'active' | 'published';
} & (
    | { owner_project_id: string; publisher_namespace_id?: never; visibility: 'private' | 'team' }
    | { owner_project_id?: never; publisher_namespace_id: string; visibility: 'community' }
  );

export type UpdateYSchemaArtifactIdentityInput = {
  artifact_id: string;
  if_revision: number;
  display_name?: string;
  description?: string;
  tags?: string[];
  lifecycle_status?: 'active' | 'archived';
} & (
  | { project_id: string; publisher_namespace_id?: never }
  | { project_id?: never; publisher_namespace_id: string }
);

export async function upsertYSchemaArtifactVersion(
  db: AnyDB,
  input: UpsertYSchemaArtifactVersionInput
): Promise<YSchemaArtifactVersionView> {
  const now = new Date();
  await db
    .insert(yschemaArtifacts)
    .values({
      artifactId: input.artifact_id,
      canonicalName: input.canonical_name,
      family: input.family,
      kind: input.kind,
      displayName: input.display_name ?? null,
      description: input.description ?? null,
      tags: normalizeCatalogTags(input.tags ?? []),
      ownerProjectId: input.owner_project_id ?? null,
      publisherNamespaceId: input.publisher_namespace_id ?? null,
      visibility: input.visibility,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();

  const [artifact] = await db
    .select()
    .from(yschemaArtifacts)
    .where(eq(yschemaArtifacts.canonicalName, input.canonical_name))
    .limit(1);
  if (!artifact || artifact.artifactId !== input.artifact_id) {
    throw new Error(`YSchema Artifact identity conflict for ${input.canonical_name}`);
  }

  await db
    .insert(yschemaArtifactVersions)
    .values({
      artifactVersionId: input.artifact_version_id,
      artifactId: artifact.artifactId,
      version: input.version,
      status: input.status,
      manifestJson: input.manifest_json,
      artifactHash: input.artifact_hash,
      pathCount: input.path_count,
      createdBy: input.created_by ?? null,
      createdAt: now,
    })
    .onConflictDoNothing();

  const [version] = await db
    .select()
    .from(yschemaArtifactVersions)
    .where(
      and(
        eq(yschemaArtifactVersions.artifactId, artifact.artifactId),
        eq(yschemaArtifactVersions.version, input.version)
      )
    )
    .limit(1);
  if (!version || version.artifactHash !== input.artifact_hash) {
    throw new Error(
      `Published YSchema Artifact ${input.canonical_name}@${input.version} is immutable`
    );
  }

  const capabilities = [
    ...input.provides.map((capability) => ({ direction: 'provides', capability })),
    ...input.requires.map((capability) => ({ direction: 'requires', capability })),
  ];
  if (capabilities.length > 0) {
    await db
      .insert(yschemaArtifactCapabilities)
      .values(
        capabilities.map((capability) => ({
          artifactVersionId: version.artifactVersionId,
          ...capability,
        }))
      )
      .onConflictDoNothing();
  }

  return joinedArtifactView(artifact, version);
}

/** Update mutable catalog metadata without touching any immutable version payload. */
export async function updateYSchemaArtifactIdentity(
  db: AnyDB,
  input: UpdateYSchemaArtifactIdentityInput
): Promise<YSchemaArtifactVersionView | null> {
  const [artifact] = await db
    .select()
    .from(yschemaArtifacts)
    .where(
      and(
        eq(yschemaArtifacts.artifactId, input.artifact_id),
        input.project_id !== undefined
          ? and(
              eq(yschemaArtifacts.ownerProjectId, input.project_id),
              inArray(yschemaArtifacts.kind, ['schema', 'core'])
            )
          : and(
              isNull(yschemaArtifacts.ownerProjectId),
              eq(yschemaArtifacts.publisherNamespaceId, input.publisher_namespace_id),
              eq(yschemaArtifacts.visibility, 'community'),
              eq(yschemaArtifacts.kind, 'schema')
            ),
        eq(yschemaArtifacts.metadataRevision, input.if_revision)
      )
    )
    .limit(1);
  if (!artifact) return null;

  const lifecycleStatus = input.lifecycle_status ?? artifact.lifecycleStatus;
  const [updated] = await db
    .update(yschemaArtifacts)
    .set({
      ...(input.display_name !== undefined ? { displayName: input.display_name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.tags !== undefined
        ? { tags: normalizeCatalogTags(input.tags, artifact.tags) }
        : {}),
      lifecycleStatus,
      archivedAt:
        lifecycleStatus === 'archived'
          ? (artifact.archivedAt ?? new Date())
          : input.lifecycle_status === 'active'
            ? null
            : artifact.archivedAt,
      metadataRevision: artifact.metadataRevision + 1,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(yschemaArtifacts.artifactId, artifact.artifactId),
        eq(yschemaArtifacts.metadataRevision, input.if_revision)
      )
    )
    .returning();
  if (!updated) return null;

  const [version] = await db
    .select()
    .from(yschemaArtifactVersions)
    .where(eq(yschemaArtifactVersions.artifactId, artifact.artifactId))
    .orderBy(desc(yschemaArtifactVersions.createdAt))
    .limit(1);
  return version ? joinedArtifactView(updated, version) : null;
}

/** Read the mutable identity of a namespace-owned public Schema before adding a version. */
export async function findPublicYSchemaIdentity(db: AnyDB, canonicalName: string) {
  const [artifact] = await db
    .select()
    .from(yschemaArtifacts)
    .where(
      and(
        eq(yschemaArtifacts.canonicalName, canonicalName),
        isNull(yschemaArtifacts.ownerProjectId),
        eq(yschemaArtifacts.visibility, 'community'),
        eq(yschemaArtifacts.kind, 'schema')
      )
    )
    .limit(1);
  return artifact ?? null;
}

export async function listYSchemaArtifactVersions(
  db: AnyDB,
  options: ListYSchemaArtifactsOptions = {}
): Promise<CursorPage<YSchemaArtifactVersionView>> {
  const limit = Math.min(Math.max(options.limit ?? 24, 1), 100);
  const conditions = [];
  if (options.family) conditions.push(eq(yschemaArtifacts.family, options.family));
  if (options.kind) conditions.push(eq(yschemaArtifacts.kind, options.kind));
  if (options.visibility) conditions.push(eq(yschemaArtifacts.visibility, options.visibility));
  if (options.search) {
    const escaped = options.search.replace(/[%_\\]/g, '\\$&');
    conditions.push(ilike(yschemaArtifacts.canonicalName, `%${escaped}%`));
  }

  const visible = options.project_id
    ? or(
        eq(yschemaArtifacts.visibility, 'official'),
        eq(yschemaArtifacts.visibility, 'community'),
        eq(yschemaArtifacts.ownerProjectId, options.project_id)
      )
    : or(eq(yschemaArtifacts.visibility, 'official'), eq(yschemaArtifacts.visibility, 'community'));
  conditions.push(visible!);

  if (options.cursor) {
    const { t, k } = decodeCursor(options.cursor);
    const cursorDate = new Date(t);
    conditions.push(
      or(
        lt(yschemaArtifacts.updatedAt, cursorDate),
        and(eq(yschemaArtifacts.updatedAt, cursorDate), lt(yschemaArtifacts.canonicalName, k))
      )!
    );
  }

  const rows = await db
    .select({ artifact: yschemaArtifacts, version: yschemaArtifactVersions })
    .from(yschemaArtifacts)
    .innerJoin(
      yschemaArtifactVersions,
      eq(yschemaArtifactVersions.artifactId, yschemaArtifacts.artifactId)
    )
    .where(and(eq(yschemaArtifactVersions.status, 'active'), ...conditions))
    .orderBy(desc(yschemaArtifacts.updatedAt), desc(yschemaArtifacts.canonicalName))
    .limit(limit + 1);

  const pageRows = rows.slice(0, limit);
  const artifactIds = pageRows.map(({ artifact }) => artifact.artifactId);
  const versionRows =
    artifactIds.length > 0
      ? await db
          .select()
          .from(yschemaArtifactVersions)
          .where(inArray(yschemaArtifactVersions.artifactId, artifactIds))
          .orderBy(desc(yschemaArtifactVersions.createdAt))
      : [];
  const versionsByArtifact = new Map<
    string,
    Array<{ version: string; status: string; createdAt: Date }>
  >();
  for (const version of versionRows) {
    const versions = versionsByArtifact.get(version.artifactId) ?? [];
    versions.push({
      version: version.version,
      status: version.status,
      createdAt: version.createdAt,
    });
    versionsByArtifact.set(version.artifactId, versions);
  }

  return toCursorPage(
    rows.map(({ artifact, version }) =>
      joinedArtifactView(artifact, version, versionsByArtifact.get(artifact.artifactId))
    ),
    limit,
    (item) => ({ t: item.updatedAt.toISOString(), k: item.canonicalName })
  );
}

/**
 * Publish an immutable private/project or public/namespace Artifact version.
 * Public release ownership survives deletion of the originating repository.
 */
export async function publishYSchemaArtifactVersion(
  db: AnyDB,
  input: PublishYSchemaArtifactVersionInput
): Promise<YSchemaArtifactVersionView> {
  // biome-ignore lint/suspicious/noExplicitAny: AnyDB intentionally abstracts the supported drivers.
  return (db as any).transaction(async (tx: AnyDB) => {
    // Canonical identity can be absent. Serialize first publication too, across owners/versions.
    // A row lock alone cannot protect that absent-row case.
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(${0x5953}::int, hashtext(${input.canonical_name})::int)`
    );
    const [existingArtifact] = await tx
      .select()
      .from(yschemaArtifacts)
      .where(eq(yschemaArtifacts.canonicalName, input.canonical_name))
      .limit(1);
    if (
      existingArtifact &&
      (existingArtifact.artifactId !== input.artifact_id ||
        existingArtifact.ownerProjectId !== (input.owner_project_id ?? null) ||
        existingArtifact.publisherNamespaceId !== (input.publisher_namespace_id ?? null) ||
        existingArtifact.visibility !== input.visibility ||
        existingArtifact.kind !== input.kind ||
        existingArtifact.family !== input.family)
    ) {
      throw new Error(`YSchema Artifact identity conflict for ${input.canonical_name}`);
    }

    if (existingArtifact) {
      const [existingVersion] = await tx
        .select()
        .from(yschemaArtifactVersions)
        .where(
          and(
            eq(yschemaArtifactVersions.artifactId, input.artifact_id),
            eq(yschemaArtifactVersions.version, input.version)
          )
        )
        .limit(1);
      if (existingVersion) {
        if (
          existingVersion.artifactHash === input.artifact_hash &&
          existingVersion.status === input.status
        ) {
          return joinedArtifactView(existingArtifact, existingVersion);
        }
        throw new Error(
          `Published YSchema Artifact ${input.canonical_name}@${input.version} is immutable`
        );
      }
    }

    // Published Schema versions do not have an implicit "current" pointer. Only
    // registry Artifacts using the explicit active status rotate their active version.
    if (input.status === 'active') {
      await tx
        .update(yschemaArtifactVersions)
        .set({ status: 'deprecated' })
        .where(
          and(
            eq(yschemaArtifactVersions.artifactId, input.artifact_id),
            eq(yschemaArtifactVersions.status, 'active')
          )
        );
    }

    const published = await upsertYSchemaArtifactVersion(tx, input);
    await tx
      .update(yschemaArtifacts)
      .set({ updatedAt: new Date() })
      .where(eq(yschemaArtifacts.artifactId, input.artifact_id));
    return published;
  });
}

/** Private owned versions plus public releases explicitly originating in this project. */
export async function listProjectYSchemaVersionHistory(
  db: AnyDB,
  options: ListProjectYSchemaVersionHistoryOptions
): Promise<YSchemaArtifactVersionView[]> {
  const conditions = [
    or(
      eq(yschemaArtifacts.ownerProjectId, options.project_id),
      and(
        eq(yschemaArtifacts.visibility, 'community'),
        or(
          eq(yschemaArtifactVersions.createdBy, `project:${options.project_id}`),
          sql`${yschemaArtifactVersions.manifestJson}->'registry'->>'sourceProjectId' = ${options.project_id}`
        )
      )
    ),
  ];
  if (options.family) conditions.push(eq(yschemaArtifacts.family, options.family));
  if (options.kind) conditions.push(eq(yschemaArtifacts.kind, options.kind));
  const rows = await db
    .select({ artifact: yschemaArtifacts, version: yschemaArtifactVersions })
    .from(yschemaArtifacts)
    .innerJoin(
      yschemaArtifactVersions,
      eq(yschemaArtifactVersions.artifactId, yschemaArtifacts.artifactId)
    )
    .where(and(...conditions))
    .orderBy(desc(yschemaArtifactVersions.createdAt), desc(yschemaArtifactVersions.version));

  const versionsByArtifact = new Map<
    string,
    Array<{ version: string; status: string; createdAt: Date }>
  >();
  for (const { artifact, version } of rows) {
    const versions = versionsByArtifact.get(artifact.artifactId) ?? [];
    versions.push({
      version: version.version,
      status: version.status,
      createdAt: version.createdAt,
    });
    versionsByArtifact.set(artifact.artifactId, versions);
  }
  return rows.map(({ artifact, version }) =>
    joinedArtifactView(artifact, version, versionsByArtifact.get(artifact.artifactId))
  );
}

/** Read registered public versions of the built-in names in one query. */
export async function listPublicYSchemaArtifactVersionRefs(db: AnyDB, canonicalNames: string[]) {
  return db
    .select({
      canonicalName: yschemaArtifacts.canonicalName,
      version: yschemaArtifactVersions.version,
    })
    .from(yschemaArtifacts)
    .innerJoin(
      yschemaArtifactVersions,
      eq(yschemaArtifactVersions.artifactId, yschemaArtifacts.artifactId)
    )
    .where(
      and(
        inArray(yschemaArtifacts.canonicalName, canonicalNames),
        inArray(yschemaArtifacts.visibility, ['official', 'community'])
      )
    );
}

/** Resolve one exact immutable version visible to the requesting project. */
export async function findYSchemaArtifactVersion(
  db: AnyDB,
  input: FindYSchemaArtifactVersionInput
): Promise<YSchemaArtifactVersionView | null> {
  const visible = input.project_id
    ? or(
        eq(yschemaArtifacts.visibility, 'official'),
        eq(yschemaArtifacts.visibility, 'community'),
        eq(yschemaArtifacts.ownerProjectId, input.project_id)
      )
    : or(eq(yschemaArtifacts.visibility, 'official'), eq(yschemaArtifacts.visibility, 'community'));
  const [row] = await db
    .select({ artifact: yschemaArtifacts, version: yschemaArtifactVersions })
    .from(yschemaArtifacts)
    .innerJoin(
      yschemaArtifactVersions,
      eq(yschemaArtifactVersions.artifactId, yschemaArtifacts.artifactId)
    )
    .where(
      and(
        eq(yschemaArtifacts.canonicalName, input.canonical_name),
        eq(yschemaArtifactVersions.version, input.version),
        visible!
      )
    )
    .limit(1);
  return row ? joinedArtifactView(row.artifact, row.version) : null;
}

export interface SaveYSchemaCompositionSnapshotInput {
  snapshot_id: string;
  project_id: string;
  composition_id: string;
  composition_revision: number;
  composition_hash: string;
  compiled_schema_hash: string;
  compiler_version: string;
  manifest_json: Record<string, unknown>;
  schema_json: Record<string, unknown>;
  render_plan_json: unknown[];
  origins_json: Record<string, unknown>;
}

export async function saveYSchemaCompositionSnapshot(
  db: AnyDB,
  input: SaveYSchemaCompositionSnapshotInput
) {
  await db
    .insert(yschemaCompositionSnapshots)
    .values({
      snapshotId: input.snapshot_id,
      projectId: input.project_id,
      compositionId: input.composition_id,
      compositionRevision: input.composition_revision,
      compositionHash: input.composition_hash,
      compiledSchemaHash: input.compiled_schema_hash,
      compilerVersion: input.compiler_version,
      manifestJson: input.manifest_json,
      schemaJson: input.schema_json,
      renderPlanJson: input.render_plan_json,
      originsJson: input.origins_json,
    })
    .onConflictDoNothing();

  const snapshot = await findYSchemaCompositionSnapshot(db, {
    project_id: input.project_id,
    composition_id: input.composition_id,
    composition_revision: input.composition_revision,
    compiled_schema_hash: input.compiled_schema_hash,
  });
  if (!snapshot || snapshot.compositionHash !== input.composition_hash) {
    throw new Error(
      `YSchema Composition ${input.composition_id}@r${input.composition_revision} is immutable`
    );
  }
  return snapshot;
}

/** Marks a schema that was in the library of the T3X a project was imported from. */
export const IMPORTED_LIBRARY_SCHEMA = 'library-schema@1';

export async function findImportedLibrarySchema(
  db: AnyDB,
  projectId: string,
  canonicalName: string,
  schemaHash: string
) {
  const [row] = await db
    .select()
    .from(yschemaCompositionSnapshots)
    .where(
      and(
        eq(yschemaCompositionSnapshots.projectId, projectId),
        eq(yschemaCompositionSnapshots.compositionId, canonicalName),
        eq(yschemaCompositionSnapshots.compiledSchemaHash, schemaHash),
        eq(yschemaCompositionSnapshots.compilerVersion, IMPORTED_LIBRARY_SCHEMA)
      )
    )
    .limit(1);
  return row ?? null;
}

/**
 * One saved Schema, by its revision and hash. A Schema that came in with a project file may have
 * another revision here, because its own was already taken, so the hash alone finds that one.
 */
export async function findYSchemaCompositionSnapshot(
  db: AnyDB,
  input: {
    project_id: string;
    composition_id: string;
    composition_revision: number;
    composition_hash?: string;
    compiled_schema_hash?: string;
  }
) {
  const table = yschemaCompositionSnapshots;
  const sameRevision = eq(table.compositionRevision, input.composition_revision);
  const rows = await db
    .select()
    .from(table)
    .where(
      and(
        eq(table.projectId, input.project_id),
        eq(table.compositionId, input.composition_id),
        input.compiled_schema_hash
          ? and(
              eq(table.compiledSchemaHash, input.compiled_schema_hash),
              or(
                sameRevision,
                exists(
                  db
                    .select({ id: projectImportIds.sourceId })
                    .from(projectImportIds)
                    .where(
                      and(
                        eq(projectImportIds.projectId, input.project_id),
                        eq(projectImportIds.kind, 'schema'),
                        eq(projectImportIds.sourceId, table.compositionHash)
                      )
                    )
                )
              )
            )
          : sameRevision
      )
    )
    .orderBy(
      ...(input.composition_hash
        ? [desc(sql`${table.compositionHash} = ${input.composition_hash}`)]
        : []),
      desc(sql`${sameRevision}`),
      desc(table.compositionRevision)
    )
    .limit(1);
  return rows[0] ?? null;
}

/** The newest order of field names kept with a Schema of this project, if any. */
export async function findProjectFieldOrder(db: AnyDB, projectId: string): Promise<unknown> {
  const order = sql<unknown>`${yschemaCompositionSnapshots.manifestJson}->'fieldOrder'`;
  const [row] = await db
    .select({ order })
    .from(yschemaCompositionSnapshots)
    .where(and(eq(yschemaCompositionSnapshots.projectId, projectId), sql`${order} is not null`))
    .orderBy(desc(yschemaCompositionSnapshots.createdAt))
    .limit(1);
  return row?.order ?? null;
}

function joinedArtifactView(
  artifact: typeof yschemaArtifacts.$inferSelect,
  version: typeof yschemaArtifactVersions.$inferSelect,
  versions = [{ version: version.version, status: version.status, createdAt: version.createdAt }]
): YSchemaArtifactVersionView {
  return {
    artifactId: artifact.artifactId,
    artifactVersionId: version.artifactVersionId,
    canonicalName: artifact.canonicalName,
    family: artifact.family,
    kind: artifact.kind,
    displayName: artifact.displayName,
    description: artifact.description,
    tags: normalizeCatalogTags(artifact.tags),
    lifecycleStatus: artifact.lifecycleStatus,
    archivedAt: artifact.archivedAt,
    metadataRevision: artifact.metadataRevision,
    ownerProjectId: artifact.ownerProjectId,
    publisherNamespaceId: artifact.publisherNamespaceId,
    visibility: artifact.visibility,
    version: version.version,
    status: version.status,
    manifest: version.manifestJson,
    artifactHash: version.artifactHash,
    pathCount: version.pathCount,
    createdAt: version.createdAt,
    updatedAt: artifact.updatedAt,
    versions,
  };
}
