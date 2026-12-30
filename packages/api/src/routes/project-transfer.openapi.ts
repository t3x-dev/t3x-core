/**
 * Move a project between two T3X installations.
 *
 * GET  /v1/export/project - One project as one file
 * POST /v1/import/project - A new private project from such a file
 * POST /v1/projects/{projectId}/import - What such a file has and a project does not have yet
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
  findWrittenFieldOrder,
  getRepositoryAddress,
  getTransitionPolicyBinding,
  insertProject,
  POSTGRES_SCHEMA_VERSION,
  recordEvent,
  repositoryPathError,
  saveProjectLogo,
  saveWrittenFieldOrder,
  TransitionHistoryReader,
  updateProject,
} from '@t3x-dev/storage';
import {
  addProjectRecords,
  collectProjectRecords,
  insertProjectRecords,
  type ProjectRecords,
  ProjectRecordsError,
} from '@t3x-dev/storage/backup';
import type { Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { getDB } from '../lib/db';
import { errorResponse, zodErrorHook } from '../lib/errors';
import { commitFieldOrder } from '../lib/field-order';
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
import { requireTransitionAuthority, transitionApiKey } from '../lib/transition-authority';
import {
  synchronizeCleanBranchWorkspaces,
  WorkspaceReconciliationValidationError,
} from '../lib/workspace-reconciliation';
import { conversationReader } from '../middleware/conversation-access';
import { workspaceOwnerFromContext } from '../middleware/workspace-access';
import { failureResponse, SuccessResponseSchema } from '../schemas/common';

export const projectTransferRoutes = new OpenAPIHono({ defaultHook: zodErrorHook });
const fileLimit = bodyLimit({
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
});
projectTransferRoutes.use('/v1/import/project', fileLimit);
projectTransferRoutes.use('/v1/projects/:projectId/import', fileLimit);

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
    400: failureResponse('The project is too large for one file'),
    403: failureResponse('Project access denied'),
    404: failureResponse('Project not found'),
  },
});

projectTransferRoutes.openapi(exportProjectRoute, async (c) => {
  const { project_id: projectId } = c.req.valid('query');
  const db = await getDB();
  const project = await assertProjectAccess(c, db, projectId, 'project:read');
  if (project instanceof Response) return project as never;
  // One moment in time, whatever other people save meanwhile.
  const { records, logo, fieldOrder } = await (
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
        fieldOrder: await findWrittenFieldOrder(tx, projectId),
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
        fieldOrder,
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
    400: failureResponse('Not a project file, or a damaged one'),
    403: failureResponse('This account cannot create a project here'),
    404: failureResponse('Namespace not found'),
    409: failureResponse('The name is taken, or there is no room for another project'),
    413: failureResponse('The file is too large'),
    429: failureResponse('Too many new projects'),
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
          if (about.fieldOrder) await saveWrittenFieldOrder(tx, projectId, about.fieldOrder);
          await insertProjectRecords(
            tx,
            {
              projectId,
              owner: workspaceOwnerFromContext(c),
              sourceProjectId: manifest.source.projectId,
            },
            records
          );
          await readBack(tx, projectId, records);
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

const AddedToProjectSchema = z.object({
  versions: z.number(),
  conversations: z.number(),
  files: z.number(),
  conversations_left_out: z.number(),
  branches: z.array(
    z.object({
      name: z.string(),
      outcome: z.enum(['added', 'moved', 'unchanged', 'apart']),
      /** Where the versions are now. Another branch when the outcome is `apart`. */
      kept_as: z.string(),
      head: z.string().nullable(),
    })
  ),
});

const addToProjectRoute = createRoute({
  method: 'post',
  path: '/v1/projects/{projectId}/import',
  tags: ['Import'],
  summary: 'Bring newer versions from a project file into this project',
  description:
    'For a copy of the same project. Nothing that is already here changes. A branch moves forward when this person may do that alone; otherwise the versions wait on a branch of their own, for a pull request.',
  request: {
    params: z.object({ projectId: z.string().min(1) }),
    body: {
      required: true,
      content: {
        'multipart/form-data': {
          schema: z.object({ file: z.any().openapi({ type: 'string', format: 'binary' }) }),
        },
      },
    },
  },
  responses: {
    200: {
      description: 'What came in',
      content: { 'application/json': { schema: SuccessResponseSchema(AddedToProjectSchema) } },
    },
    400: failureResponse('Not a project file, a damaged one, or one of another project'),
    403: failureResponse('Project access denied'),
    404: failureResponse('Project not found'),
    413: failureResponse('The file is too large'),
  },
});

projectTransferRoutes.openapi(addToProjectRoute, async (c) => {
  const { projectId } = c.req.valid('param');
  const db = await getDB();
  const access = await assertProjectAccess(c, db, projectId, 'project:edit');
  if (access instanceof Response) return access as never;
  const form = await c.req.parseBody();
  if (!(form.file instanceof File))
    return errorResponse(c, 'INVALID_REQUEST', 'Choose a .t3x file.') as never;
  try {
    const { manifest, about, records } = await readProjectFile(
      new Uint8Array(await form.file.arrayBuffer())
    );
    const actor = personWhoCommits(c, projectId);
    const added = await db.transaction(async (transaction) => {
      const tx = transaction as AnyDB;
      const result = await addProjectRecords(
        tx,
        {
          projectId,
          owner: workspaceOwnerFromContext(c),
          sourceProjectId: manifest.source.projectId,
        },
        records,
        // An approval in the file is not an approval here. So a branch with a rule never moves,
        // and any other moves only for a person who could commit to it alone.
        async (branch) =>
          actor !== null && (await getTransitionPolicyBinding(tx, projectId, branch)) === null
      );
      // What is written here keeps its place. Names that came with the file follow.
      if (about.fieldOrder)
        await commitFieldOrder(tx, projectId, about.fieldOrder, { keepKnown: true });
      await readBack(tx, projectId, records);
      for (const { name, outcome, head, previousHead } of result.branches) {
        if (outcome !== 'moved' || !head || !actor) continue;
        await recordEvent(tx, {
          type: 'branch.advanced',
          projectId,
          payload: { ref_name: name, previous_head: previousHead, head, imported_by: actor.id },
        });
        // Open work follows the branch where it can. Otherwise it stays, and its owner updates it.
        await tx
          .transaction((sync) =>
            synchronizeCleanBranchWorkspaces(sync as AnyDB, {
              projectId,
              refName: name,
              refHead: head,
              actor,
            })
          )
          .catch((error: unknown) => {
            if (!(error instanceof WorkspaceReconciliationValidationError)) throw error;
          });
      }
      return result;
    });
    return c.json(
      {
        success: true as const,
        data: {
          versions: added.versions,
          conversations: added.conversations,
          files: added.files,
          conversations_left_out: about.conversationsLeftOut,
          branches: added.branches.map(({ name, outcome, keptAs, head }) => ({
            name,
            outcome,
            kept_as: keptAs,
            head,
          })),
        },
      },
      200
    );
  } catch (error) {
    if (error instanceof ProjectFileError || error instanceof ProjectRecordsError)
      return errorResponse(c, 'INVALID_REQUEST', error.message) as never;
    throw error;
  }
});

/** The person asking, when they may approve and commit here themselves. Never an app. */
function personWhoCommits(c: Context, projectId: string) {
  try {
    const apiKey = transitionApiKey(c);
    const { actor } = requireTransitionAuthority({
      apiKey,
      projectId,
      scope: 'transition:decide:accept',
    });
    requireTransitionAuthority({ apiKey, projectId, scope: 'transition:commit:create' });
    requireTransitionAuthority({ apiKey, projectId, scope: 'transition:ref:advance' });
    return actor.kind === 'human' ? actor : null;
  } catch {
    return null;
  }
}

/** Read the history back: a version that does not fit its own approval undoes everything. */
async function readBack(tx: AnyDB, projectId: string, { versions }: ProjectRecords) {
  await new TransitionHistoryReader(tx, projectId)
    .rows(
      versions.map(({ digest }) => digest),
      true
    )
    .catch(() => {
      throw new ProjectFileError('This file is damaged, or someone changed it.');
    });
}
