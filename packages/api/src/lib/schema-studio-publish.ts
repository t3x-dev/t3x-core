import type {
  StudioPublishInput,
  StudioPublishPreview,
  StudioPublishResult,
} from '@t3x-dev/api-client';
import { normalizeCatalogTags, parseWorkspaceSchemaEditCandidate } from '@t3x-dev/application';
import {
  type AnyDB,
  findNamespaceById,
  findProjectById,
  findPublicYSchemaIdentity,
  findWorkspaceDraft,
  listPublicSchemaContentCases,
  publishYSchemaArtifactVersion,
  transactWorkspaceAuthoring,
} from '@t3x-dev/storage';
import { type NodeSchema, normalizeYSchemaObject, sha256CompositionValue } from '@t3x-dev/yschema';
import type { Context } from 'hono';
import { assertProjectAccess } from './project-access';
import { visitorManifest } from './public-schema-projection';
import {
  emptyNodeProvenance,
  inheritWorkspaceCommitSources,
  publicNodeProvenance,
  publicSchemaOrigins,
  publicSchemaRenderPlan,
  publicSchemaSources,
  schemaOriginSources,
} from './schema-node-provenance';
import { resolveSchemaPublisher } from './schema-publisher';
import { resolveStudioSource } from './schema-studio';
import { previewStudio } from './schema-studio-preview';
import { StudioError } from './studio-error';

/** Publish the verified candidate bytes, not an editable upstream artifact or client-supplied schema. */
export async function previewStudioSchemaPublication(
  c: Context,
  db: AnyDB,
  projectId: string,
  workspaceId: string,
  input: StudioPublishInput
): Promise<StudioPublishPreview> {
  return (await preparePublication(
    c,
    db,
    projectId,
    workspaceId,
    input,
    'preview'
  )) as StudioPublishPreview;
}

export async function publishStudioSchema(
  c: Context,
  db: AnyDB,
  projectId: string,
  workspaceId: string,
  input: StudioPublishInput
): Promise<StudioPublishResult> {
  return (await preparePublication(
    c,
    db,
    projectId,
    workspaceId,
    input,
    'publish'
  )) as StudioPublishResult;
}

async function preparePublication(
  c: Context,
  db: AnyDB,
  projectId: string,
  workspaceId: string,
  input: StudioPublishInput,
  mode: 'preview' | 'publish'
): Promise<StudioPublishResult | StudioPublishPreview> {
  const initial = await findWorkspaceDraft(db, projectId, workspaceId);
  if (!initial?.workspace_state) throw new StudioError('NOT_FOUND', 'Workspace not found.');
  const refName = initial.target_branch ?? String(initial.workspace_state.targetBranch ?? 'main');
  // Reuse the authoring lock order without adding an action or advancing the Workspace revision.
  const result = await transactWorkspaceAuthoring<StudioPublishResult | StudioPublishPreview>(
    db,
    { projectId, workspaceId, refName },
    async (tx, draft) => {
      if ((await assertProjectAccess(c, tx, projectId, 'project:edit')) instanceof Response)
        throw new StudioError('FORBIDDEN', 'Workspace edit authority changed.');
      const publisherNamespaceId = await resolveSchemaPublisher(c, tx, projectId);
      if (
        draft.revision !== input.ifRevision ||
        (draft.target_branch ?? String(draft.workspace_state?.targetBranch ?? 'main')) !== refName
      )
        throw new StudioError(
          'CONFLICT',
          'Workspace changed; check the candidate again before publishing.'
        );
      const preview = await previewStudio(c, tx, projectId, {
        candidateIds: input.candidateIds,
        workspaceId,
        schemaEditCandidate: input.schemaEditCandidate,
      });
      if (
        preview.reviewHash !== input.reviewHash ||
        preview.workspace?.revision !== input.ifRevision
      )
        throw new StudioError('CONFLICT', 'Review is stale; check the saved candidate again.');
      if (!preview.adoption.allowed)
        throw new StudioError(
          'FORBIDDEN',
          preview.adoption.reason ?? 'Source redistribution is not authorized.'
        );
      if (!preview.report.valid || !preview.impact?.canPublish)
        throw new StudioError(
          'REVIEW_REQUIRED',
          'Resolve definition and content impact checks before publishing.'
        );
      const candidate = parseWorkspaceSchemaEditCandidate(
        draft.workspace_state?.schemaEditCandidate
      );
      const schema = normalizeYSchemaObject({
        ...preview.schema,
        name: input.canonicalName,
        version: input.version,
        description: input.description || preview.schema.description,
      });
      const schemaHash = await sha256CompositionValue(schema);
      const compositionHash = await sha256CompositionValue({
        sources: preview.sources,
        localContribution: candidate.localContribution,
        authoringDraft: candidate.authoringDraft ?? null,
        candidateId: candidate.candidateId,
        revision: candidate.revision,
      });
      const tags = normalizeCatalogTags(input.tags).sort();
      const inheritedIdentity = await findPublicYSchemaIdentity(tx, input.canonicalName);
      if (inheritedIdentity && inheritedIdentity.publisherNamespaceId !== publisherNamespaceId)
        throw new StudioError('CONFLICT', 'This Schema name belongs to another publishing space.');
      if (inheritedIdentity?.lifecycleStatus === 'archived')
        throw new StudioError('CONFLICT', 'Restore this Schema before publishing a new version.');
      const publicTitle = inheritedIdentity?.displayName ?? input.title;
      const publicDescription = inheritedIdentity?.description ?? input.description;
      const publicTags = inheritedIdentity?.tags ?? tags;
      const sourceViews = await Promise.all(
        preview.sources.map((source) =>
          resolveStudioSource(c, tx, {
            sourceProjectId: source.projectId,
            canonicalName: source.canonicalName,
            version: source.version,
            artifactHash: source.hash,
          })
        )
      );
      if (sourceViews.some((source) => !source))
        throw new StudioError('NOT_FOUND', 'A pinned source is no longer available.');
      const publicSources = await publicSchemaSources(tx, [
        ...preview.sources,
        ...schemaOriginSources(preview.origins),
      ]);
      const publicProject = (await findProjectById(tx, projectId))?.visibility === 'public';
      const nodeProvenance = await publicNodeProvenance(
        c,
        tx,
        await inheritWorkspaceCommitSources(
          tx,
          projectId,
          draft.workspace_state ?? undefined,
          normalizeYSchemaObject(preview.schema),
          preview.sources,
          preview.nodeProvenance ?? emptyNodeProvenance()
        )
      );
      const manifest = {
        apiVersion: 't3x.dev/yschema-blueprint/v1',
        canonicalName: input.canonicalName,
        version: input.version,
        title: publicTitle,
        description: publicDescription,
        status: 'published',
        source: 'community',
        license: input.license ?? 'Apache-2.0',
        tags: publicTags,
        blueprint: {
          compositionApiVersion: 't3x.dev/yschema-composition/v2',
          compositionId: `studio:${preview.selectionHash}`,
          compositionRevision: candidate.revision,
          modules: preview.sources
            .filter(
              (source, index) =>
                sourceViews[index]?.kind !== 'schema' && publicSources.includes(source)
            )
            .map((source, index) => ({
              canonicalName: source.canonicalName,
              version: source.version,
              hash: source.hash,
              presentationOrder: index * 10,
            })),
          // A whole-Schema base is not relabelled as a Module; keep all exact original source references.
          baseSources: publicSources,
          // Publish the checked result, not guarded edit preimages, chat intent or raw
          // local inputs: those may retain private/removed definitions from the Workspace.
          ...(publicProject
            ? {
                authoring: {
                  workspaceId,
                  candidateId: candidate.candidateId,
                  revision: candidate.revision,
                  requestDigest: candidate.requestDigest,
                },
              }
            : {}),
        },
        schema,
        registry: {
          origin: 'composition',
          publisherNamespaceId,
          // Historical provenance only; it must not confer access or cascade ownership.
          ...(publicProject ? { sourceProjectId: projectId } : {}),
          studio: true,
          compilerVersion: 'yschema-v2',
          compositionHash,
          compiledSchemaHash: preview.schemaHash,
          schemaHash,
          reportHash: await sha256CompositionValue(preview.report),
          renderPlan: publicSchemaRenderPlan(preview.renderPlan, publicSources),
          originsByPath: publicSchemaOrigins(preview.origins, publicSources),
          nodeProvenance,
          releaseNotes: input.releaseNotes,
        },
      };
      const hash = await sha256CompositionValue(manifest);
      if (input.expectedArtifactHash && input.expectedArtifactHash !== hash)
        throw new StudioError('CONFLICT', 'Publication changed; preview the public version again.');
      if (mode === 'preview') {
        const publisher = await findNamespaceById(tx, publisherNamespaceId);
        if (!publisher) throw new StudioError('NOT_FOUND', 'Publishing namespace unavailable.');
        const publicManifest = visitorManifest.parse(manifest);
        return {
          workspace: null,
          value: {
            canonicalName: input.canonicalName,
            version: input.version,
            artifactHash: hash,
            schemaHash,
            title: publicTitle,
            description: publicDescription,
            publisher: publisher.slug,
            tags: publicTags,
            license: manifest.license,
            releaseNotes: input.releaseNotes,
            definition: publicManifest.schema ?? {},
            contentCases: await listPublicSchemaContentCases(tx, {
              canonicalName: input.canonicalName,
              version: input.version,
              artifactHash: hash,
            }),
          },
        };
      }
      const artifactId = `ysa_${input.canonicalName.replace(/[^a-zA-Z0-9]+/g, '_')}`;
      const published = await publishYSchemaArtifactVersion(tx, {
        artifact_id: artifactId,
        artifact_version_id: `${artifactId}_${input.version.replace(/[^a-zA-Z0-9]+/g, '_')}`,
        canonical_name: input.canonicalName,
        family: 'open',
        kind: 'schema',
        publisher_namespace_id: publisherNamespaceId,
        visibility: 'community',
        version: input.version,
        status: 'published',
        manifest_json: manifest,
        artifact_hash: hash,
        display_name: publicTitle,
        description: publicDescription,
        tags: publicTags,
        path_count: countPaths(schema.nodes),
        provides: [],
        requires: [],
        created_by: `project:${projectId}`,
      });
      return {
        workspace: null,
        value: {
          source: {
            projectId: null,
            canonicalName: published.canonicalName,
            version: published.version,
            artifactVersionId: published.artifactVersionId,
            hash: published.artifactHash,
          },
          schemaHash,
          kind: 'schema' as const,
          visibility: 'community' as const,
        },
      };
    }
  );
  return result.value;
}

function countPaths(nodes: Record<string, NodeSchema>): number {
  return Object.values(nodes).reduce(
    (count, node) =>
      count +
      1 +
      Object.keys(node.slots ?? {}).length +
      (node.children && node.children !== 'any' ? countPaths(node.children) : 0),
    0
  );
}
