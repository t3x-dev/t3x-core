/**
 * Move a project between two T3X installations.
 *
 * GET  /v1/export/project - One project as one file
 * POST /v1/import/project - A new private project from such a file
 */

import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { RepositoryProfilePatchSchema } from '@t3x-dev/api-client';
import { inspectRepositoryName } from '@t3x-dev/application';
import { generateProjectId } from '@t3x-dev/core';
import {
  type AnyDB,
  DEFAULT_ORGANIZATION_NAMESPACE_SLUG,
  ensureMainBranch,
  findNamespaceBySlug,
  findPersonalNamespaceByOwner,
  findProjectLogo,
  getRepositoryAddress,
  insertProject,
  POSTGRES_SCHEMA_VERSION,
  repositoryPathError,
  saveProjectLogo,
  TransitionHistoryReader,
  updateProject,
} from '@t3x-dev/storage';
import {
  collectProjectRecords,
  insertProjectRecords,
  ProjectRecordsError,
} from '@t3x-dev/storage/backup';
import { bodyLimit } from 'hono/body-limit';
import { getDB } from '../lib/db';
import { errorResponse, zodErrorHook } from '../lib/errors';
import { assertNamespaceAccess } from '../lib/namespace-access';
import { assertProjectAccess, assertProjectCreationAccess, getUserId } from '../lib/project-access';
import {
  MAX_PROJECT_FILE_BYTES,
  PROJECT_FILE_MEDIA_TYPE,
  ProjectFileError,
  readProjectFile,
  writeProjectFile,
} from '../lib/project-file';
import {
  getProjectLifecyclePolicy,
  PROJECT_LIFECYCLE_POLICY_VERSION,
  ProjectLifecyclePolicyDeniedError,
  resolveProjectLifecycleActor,
} from '../lib/project-lifecycle-policy';
import { pictureType, projectMetadataFields } from '../lib/repository-profile';
import { conversationReader } from '../middleware/conversation-access';
import { workspaceOwnerFromContext } from '../middleware/workspace-access';
import { ErrorResponseSchema, SuccessResponseSchema } from '../schemas/common';

export const projectTransferRoutes = new OpenAPIHono({ defaultHook: zodErrorHook });
projectTransferRoutes.use(
  '/v1/import/project',
  bodyLimit({
    // The form around the file needs a little room.
    maxSize: MAX_PROJECT_FILE_BYTES + 64 * 1024,
    onError: (c) =>
      c.json(
        {
          success: false,
          error: { code: 'PAYLOAD_TOO_LARGE', message: 'A project file can be at most 100 MB.' },
        },
        413
      ),
  })
);

const failure = (description: string) => ({
  description,
  content: { 'application/json': { schema: ErrorResponseSchema } },
});

const exportProjectRoute = createRoute({
  method: 'get',
  path: '/v1/export/project',
  tags: ['Export'],
  summary: 'Export a project as one file',
  description:
    'One .t3x file with every version and its approvals, the branches, schemas, sources and files of a project, and the conversations of the person who asks. Members, keys, settings, drafts and conversations of other people stay behind.',
  request: { query: z.object({ project_id: z.string().min(1) }) },
  responses: {
    200: {
      description: 'The project file',
      content: {
        [PROJECT_FILE_MEDIA_TYPE]: {
          schema: z.any().openapi({ type: 'string', format: 'binary' }),
        },
      },
    },
    400: failure('The project is too large for one file'),
    403: failure('Project access denied'),
    404: failure('Project not found'),
  },
});

projectTransferRoutes.openapi(exportProjectRoute, async (c) => {
  const { project_id: projectId } = c.req.valid('query');
  const db = await getDB();
  const project = await assertProjectAccess(c, db, projectId, 'project:read');
  if (project instanceof Response) return project as never;
  // One moment in time, whatever other people save meanwhile.
  const { records, logo } = await (
    db as unknown as {
      transaction: <T>(
        run: (tx: AnyDB) => Promise<T>,
        options: { isolationLevel: 'repeatable read'; accessMode: 'read only' }
      ) => Promise<T>;
    }
  ).transaction(
    async (tx) => {
      const image = project.metadataJson
        ? JSON.parse(project.metadataJson).repository_profile?.icon?.image
        : null;
      return {
        records: await collectProjectRecords(tx, projectId, conversationReader(c)),
        logo: image ? await findProjectLogo(tx, projectId, image) : null,
      };
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' }
  );
  const { metadata, repository_profile: profile } = projectMetadataFields(project);
  try {
    const file = await writeProjectFile({
      projectId,
      coreSchemaVersion: POSTGRES_SCHEMA_VERSION,
      about: {
        name: project.name,
        description: typeof metadata?.description === 'string' ? metadata.description : null,
        readme: profile.readme,
        tags: profile.tags,
        icon: profile.icon && !logo ? { key: profile.icon.key, color: profile.icon.color } : null,
        logo: logo?.bytes ?? null,
        conversationsLeftOut: records.conversationsLeftOut,
      },
      records,
    });
    return c.body(new Uint8Array(file), 200, {
      'Content-Type': PROJECT_FILE_MEDIA_TYPE,
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(project.name)}.t3x`,
      'Cache-Control': 'private, no-store',
    }) as never;
  } catch (error) {
    if (error instanceof ProjectFileError)
      return errorResponse(c, 'INVALID_REQUEST', error.message) as never;
    throw error;
  }
});

const ImportedProjectSchema = z.object({
  project_id: z.string(),
  name: z.string(),
  canonical_path: z.string().nullable(),
  versions: z.number(),
  branches: z.number(),
  conversations: z.number(),
  files: z.number(),
  /** Conversations of other people that the exporter could not take along. */
  conversations_left_out: z.number(),
});

const importProjectRoute = createRoute({
  method: 'post',
  path: '/v1/import/project',
  tags: ['Import'],
  summary: 'Create a private project from a project file',
  description:
    'The whole file is checked first, and nothing is saved when a part is missing or changed. The new project belongs to the person who imports it. Earlier approvals stay visible as history and give nobody access.',
  request: {
    body: {
      required: true,
      content: {
        'multipart/form-data': {
          schema: z.object({
            file: z.any().openapi({ type: 'string', format: 'binary' }),
            name: z.string().optional().describe('Leave it out to keep the name in the file.'),
            namespace: z.string().optional(),
          }),
        },
      },
    },
  },
  responses: {
    201: {
      description: 'The new project',
      content: { 'application/json': { schema: SuccessResponseSchema(ImportedProjectSchema) } },
    },
    400: failure('Not a project file, or a damaged one'),
    403: failure('This account cannot create a project here'),
    404: failure('Namespace not found'),
    409: failure('The name is taken, or there is no room for another project'),
    413: failure('The file is too large'),
    429: failure('Too many new projects'),
  },
});

projectTransferRoutes.openapi(importProjectRoute, async (c) => {
  const denied = assertProjectCreationAccess(c);
  if (denied) return denied as never;
  const form = await c.req.parseBody();
  if (!(form.file instanceof File))
    return errorResponse(c, 'INVALID_REQUEST', 'Choose a .t3x file.') as never;
  try {
    const db = await getDB();
    const userId = getUserId(c);
    const namespace =
      typeof form.namespace === 'string' && form.namespace
        ? await findNamespaceBySlug(db, form.namespace)
        : userId
          ? await findPersonalNamespaceByOwner(db, userId)
          : await findNamespaceBySlug(db, DEFAULT_ORGANIZATION_NAMESPACE_SLUG);
    if (!namespace) return errorResponse(c, 'NOT_FOUND', 'Namespace not found') as never;
    const namespaceDenied = await assertNamespaceAccess(c, db, namespace, 'project:create');
    if (namespaceDenied) return namespaceDenied as never;
    const actor = resolveProjectLifecycleActor(c);
    if (!actor) return errorResponse(c, 'FORBIDDEN', 'A canonical actor is required') as never;

    const { manifest, about, records } = await readProjectFile(
      new Uint8Array(await form.file.arrayBuffer())
    );
    const naming = inspectRepositoryName(
      typeof form.name === 'string' && form.name ? form.name : about.name
    );
    if (!naming.valid) return errorResponse(c, 'INVALID_REQUEST', naming.message!) as never;
    const profile = RepositoryProfilePatchSchema.safeParse({
      readme: about.readme,
      tags: about.tags,
      ...(about.icon ? { icon: about.icon } : {}),
    });
    if (!profile.success)
      throw new ProjectFileError('This file is damaged, or someone changed it.');

    const projectId = generateProjectId();
    const project = await getProjectLifecyclePolicy(c).execute(
      {
        contractVersion: PROJECT_LIFECYCLE_POLICY_VERSION,
        operation: 'import',
        namespaceId: namespace.namespaceId,
        projects: [
          { projectId, fromNamespaceId: null, fromVisibility: null, toVisibility: 'private' },
        ],
        actor,
      },
      () =>
        db.transaction(async (transaction) => {
          const tx = transaction as AnyDB;
          const created = await insertProject(tx, {
            projectId,
            name: naming.name,
            ...(about.description ? { metadata: { description: about.description } } : {}),
            ownerId: userId,
            namespaceId: namespace.namespaceId,
          });
          await ensureMainBranch(tx, projectId);
          await updateProject(tx, projectId, { repositoryProfile: profile.data });
          if (about.logo) {
            const bytes = Buffer.from(about.logo);
            await saveProjectLogo(tx, projectId, { mediaType: pictureType(bytes)!, bytes });
          }
          await insertProjectRecords(
            tx,
            {
              projectId,
              owner: workspaceOwnerFromContext(c),
              sourceProjectId: manifest.source.projectId,
            },
            records
          );
          // Read the history back: a version that does not fit its own approval undoes everything.
          await new TransitionHistoryReader(tx, projectId)
            .rows(
              records.versions.map(({ digest }) => digest),
              true
            )
            .catch(() => {
              throw new ProjectFileError('This file is damaged, or someone changed it.');
            });
          return created;
        })
    );
    return c.json(
      {
        success: true as const,
        data: {
          project_id: projectId,
          name: project.name,
          canonical_path: (await getRepositoryAddress(db, project)).canonical_path,
          versions: records.versions.length,
          branches: records.graph.filter(({ record }) => record === 'ref').length,
          conversations: records.conversations.length,
          files: records.materials.length,
          conversations_left_out: about.conversationsLeftOut,
        },
      },
      201
    );
  } catch (error) {
    if (error instanceof ProjectFileError || error instanceof ProjectRecordsError)
      return errorResponse(c, 'INVALID_REQUEST', error.message) as never;
    if (error instanceof ProjectLifecyclePolicyDeniedError)
      return c.json(
        { success: false as const, error: { code: error.code, message: error.message } },
        error.status
      );
    const pathError = repositoryPathError(error);
    if (pathError) return errorResponse(c, pathError.code, pathError.message) as never;
    throw error;
  }
});
