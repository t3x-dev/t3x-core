import type {
  ContentSnapshotPreview,
  ContentSnapshotPreviewInput,
  WorkspaceSchemaDefinitionSnapshot,
} from '@t3x-dev/api-client';
import {
  normalizeCatalogTags,
  prepareContentSnapshotBody,
  StateExportIntegrityError,
  UnsupportedContentSnapshotError,
} from '@t3x-dev/application';
import {
  type AnyDB,
  findNamespaceById,
  getVerifiedTransitionCommitGraph,
  listYSchemaCatalogReleases,
} from '@t3x-dev/storage';
import { normalizeYSchemaObject, sha256CompositionValue } from '@t3x-dev/yschema';
import type { Context } from 'hono';
import { errorResponse } from './errors';
import { assertNamespaceAccess } from './namespace-access';
import { assertProjectAccess } from './project-access';
import { resolveStudioSource } from './schema-studio';
import { readCommittedSchemaBinding } from './workspace-schema-review';

type PublicRelease = ContentSnapshotPreview['publication']['schemaRelease'];

/** A binding is a lookup hint. Only the complete normalized release definition proves a match. */
export async function findPublicContentSchema(
  c: Context,
  db: AnyDB,
  binding: WorkspaceSchemaDefinitionSnapshot
): Promise<PublicRelease> {
  if (binding.status !== 'bound') return null;
  const candidates = [...binding.bindings, binding.definition];
  for (const candidate of candidates) {
    const name = candidate?.canonicalName ?? candidate?.name;
    const version = candidate?.version;
    if (typeof name !== 'string' || (typeof version !== 'string' && typeof version !== 'number'))
      continue;
    const page = await listYSchemaCatalogReleases(db, {
      registry_only: true,
      canonical_name: name,
      exact_version: String(version),
      limit: 1,
    });
    const release = page.items[0];
    if (!release || release.release.kind === 'module') continue;
    const ref = {
      canonicalName: name,
      version: String(version),
      artifactHash: release.release.hash,
    };
    const view = await resolveStudioSource(c, db, { sourceProjectId: null, ...ref });
    if (!view?.manifest.schema) continue;
    let definition: ReturnType<typeof normalizeYSchemaObject>;
    try {
      definition = normalizeYSchemaObject(view.manifest.schema);
    } catch {
      continue;
    }
    if ((await sha256CompositionValue(definition)) === binding.schemaHash) return ref;
  }
  return null;
}

interface PreparedContentSnapshot {
  sourceProjectId: string;
  namespaceId: string;
  commitDigest: string;
  stateDigest: string;
  schemaHash: string | null;
  preview: ContentSnapshotPreview;
}

/** Confirmation calls this again inside its transaction with the current request principal. */
export async function prepareContentSnapshot(
  c: Context,
  db: AnyDB,
  projectId: string,
  input: ContentSnapshotPreviewInput
): Promise<PreparedContentSnapshot | Response> {
  const project = await assertProjectAccess(c, db, projectId, 'project:read');
  if (project instanceof Response) return project;
  const namespace = project.namespaceId ? await findNamespaceById(db, project.namespaceId) : null;
  if (!namespace) return errorResponse(c, 'FORBIDDEN', 'A publishing namespace is required.');
  const denied = await assertNamespaceAccess(c, db, namespace, 'content:manage');
  if (denied) return denied;
  const graph = await getVerifiedTransitionCommitGraph(db, projectId, input.commitDigest);
  if (!graph) return errorResponse(c, 'NOT_FOUND', 'Commit unavailable in the source repository.');
  let projected: ReturnType<typeof prepareContentSnapshotBody>;
  try {
    projected = prepareContentSnapshotBody({
      commitDigest: input.commitDigest,
      commit: graph.commit,
      state: graph.state,
    });
  } catch (error) {
    if (error instanceof UnsupportedContentSnapshotError)
      return errorResponse(c, 'VALIDATION_INPUT_NOT_SUPPORTED', error.message);
    if (error instanceof StateExportIntegrityError)
      return errorResponse(c, 'CONFLICT', error.message);
    throw error;
  }
  const binding = await readCommittedSchemaBinding(db, projectId, input.commitDigest);
  if (!binding)
    return errorResponse(c, 'NOT_FOUND', 'Commit unavailable in the source repository.');
  const { stateDigest, ...body } = projected;
  const publication = {
    title: input.title,
    summary: input.summary,
    tags: normalizeCatalogTags(input.tags),
    publisher: { namespaceId: namespace.namespaceId, slug: namespace.slug },
    ...body,
    schemaStatus: binding.status,
    schemaRelease: await findPublicContentSchema(c, db, binding),
    sourceProject: project.visibility === 'public' ? { projectId, name: project.name } : null,
  };
  const evidence = {
    sourceProjectId: projectId,
    namespaceId: namespace.namespaceId,
    commitDigest: input.commitDigest,
    stateDigest,
    schemaHash: binding.schemaHash,
  };
  const previewDigest = await sha256CompositionValue({
    format: 't3x.content-publication-preview/v1',
    evidence,
    publication,
  });
  return { ...evidence, preview: { previewDigest, publication } };
}
