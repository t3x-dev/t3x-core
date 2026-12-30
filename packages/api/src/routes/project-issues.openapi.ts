/** Issues of a project. They point at a value and never change content. */
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  type ProjectIssue as ApiIssue,
  type ProjectIssueDetail,
  ProjectIssueDetailSchema,
  ProjectIssuePageSchema,
} from '@t3x-dev/api-client';
import {
  type AnyDB,
  addProjectIssueEvent,
  countProjectIssues,
  createProjectIssue,
  findProjectIssue,
  getTransitionRefHead,
  listFixingPullRequests,
  listProjectIssueEvents,
  listProjectIssues,
  type ProjectIssue,
  TransitionRefNotFoundError,
} from '@t3x-dev/storage';
import type { Context } from 'hono';
import { getDB } from '../lib/db';
import { errorResponse, zodErrorHook } from '../lib/errors';
import {
  assertProjectEditAndRead,
  assertProjectReadWithEditPermission,
} from '../lib/project-access';
import { locateEntry } from '../lib/recorded-moves';
import { requestPersonId } from '../lib/request-person';
import { failureResponse, SuccessResponseSchema } from '../schemas/common';

export const projectIssueRoutes = new OpenAPIHono({ defaultHook: zodErrorHook });

const project = z.object({ projectId: z.string().min(1) });
const issue = project.extend({ number: z.coerce.number().int().positive().max(2_147_483_647) });
const words = z.string().trim().max(10_000);
const detail = {
  description: 'The issue with its answers',
  content: { 'application/json': { schema: SuccessResponseSchema(ProjectIssueDetailSchema) } },
};
const denied = failureResponse('Project access denied');
const missing = failureResponse('Issue not found in project');

const toApi = (row: ProjectIssue): ApiIssue => ({
  number: row.number,
  title: row.title,
  body: row.body,
  status: row.status,
  about: row.about,
  author_id: row.authorId,
  created_at: row.createdAt.toISOString(),
  updated_at: row.updatedAt.toISOString(),
});

/** A section can be large. Only a single value is kept with the issue. */
const singleValue = (value: unknown) =>
  value === null || ['string', 'number', 'boolean'].includes(typeof value)
    ? { value: value as string | number | boolean | null }
    : {};

/** Undefined when the branch is gone or has no commit yet. */
async function headOf(db: AnyDB, projectId: string, refName: string) {
  try {
    return (await getTransitionRefHead(db, { projectId, refName }))?.head;
  } catch (error) {
    if (error instanceof TransitionRefNotFoundError) return undefined;
    throw error;
  }
}

/** Where the entry is today. Null when the issue is about the project, or its branch is gone. */
async function aboutNow(db: AnyDB, { projectId, about }: ProjectIssue) {
  const refHead = about && (await headOf(db, projectId, about.branch));
  if (!about || !refHead) return null;
  const entry = await locateEntry(db, {
    projectId,
    refHead,
    path: about.path,
    commit: about.commit,
  });
  return {
    path: entry?.path ?? null,
    commit: refHead,
    ...(entry?.path && singleValue(entry.value)),
  };
}

async function readDetail(
  db: AnyDB,
  projectId: string,
  number: number,
  canEdit: boolean
): Promise<ProjectIssueDetail | null> {
  const row = await findProjectIssue(db, projectId, number);
  if (!row) return null;
  const [now, events, fixedBy] = await Promise.all([
    aboutNow(db, row),
    listProjectIssueEvents(db, projectId, number),
    listFixingPullRequests(db, projectId, number),
  ]);
  return {
    ...toApi(row),
    now,
    events: events.map((event) => ({
      id: event.eventId,
      kind: event.kind,
      body: event.body,
      pull_request_number: event.pullRequestNumber,
      actor_id: event.actorId,
      created_at: event.createdAt.toISOString(),
    })),
    fixed_by: fixedBy,
    can_edit: canEdit,
  };
}

/** An app cannot raise, answer or close an issue yet. */
async function requirePerson(c: Context, projectId: string) {
  const db = await getDB();
  const access = await assertProjectEditAndRead(c, db, projectId);
  if (access instanceof Response) return access;
  const personId = requestPersonId(c);
  return personId
    ? { db, personId }
    : errorResponse(c, 'FORBIDDEN', 'Only a person can write in an issue.');
}

const listRoute = createRoute({
  method: 'get',
  path: '/v1/projects/{projectId}/issues',
  tags: ['Issues'],
  summary: 'List the issues of a project, newest first',
  request: {
    params: project,
    query: z.object({
      status: z.enum(['open', 'closed']).default('open'),
      before: z.coerce.number().int().positive().max(2_147_483_647).optional(),
      limit: z.coerce.number().int().min(1).max(100).default(50),
    }),
  },
  responses: {
    200: {
      description: 'One page of issues',
      content: { 'application/json': { schema: SuccessResponseSchema(ProjectIssuePageSchema) } },
    },
    403: denied,
    404: failureResponse('Project not found'),
  },
});

projectIssueRoutes.openapi(listRoute, async (c) => {
  const { projectId } = c.req.valid('param');
  const { limit, ...query } = c.req.valid('query');
  const db = await getDB();
  const access = await assertProjectReadWithEditPermission(c, db, projectId);
  if (access instanceof Response) return access;
  const [rows, counts] = await Promise.all([
    listProjectIssues(db, { projectId, ...query, limit: limit + 1 }),
    countProjectIssues(db, projectId),
  ]);
  const issues = rows.slice(0, limit).map(toApi);
  const next_before = rows.length > limit ? issues.at(-1)!.number : null;
  c.header('Cache-Control', 'private, no-store');
  return c.json({ success: true as const, data: { issues, counts, next_before } }, 200);
});

const createIssueRoute = createRoute({
  method: 'post',
  path: '/v1/projects/{projectId}/issues',
  tags: ['Issues'],
  summary: 'Raise an issue about a value, a section or the whole project',
  request: {
    params: project,
    body: {
      content: {
        'application/json': {
          schema: z.strictObject({
            title: z.string().trim().min(1).max(200),
            body: words.default(''),
            /** Leave it out for the whole project. */
            about: z
              .strictObject({
                path: z.string().trim().min(1).max(4096),
                branch: z.string().trim().min(1).default('main'),
              })
              .optional(),
          }),
        },
      },
    },
  },
  responses: {
    201: detail,
    403: denied,
    404: failureResponse('Project, branch or entry not found'),
  },
});

projectIssueRoutes.openapi(createIssueRoute, async (c) => {
  const { projectId } = c.req.valid('param');
  const { title, body, about } = c.req.valid('json');
  const access = await requirePerson(c, projectId);
  if (access instanceof Response) return access;
  const { db, personId } = access;
  const commit = about && (await headOf(db, projectId, about.branch));
  if (about && !commit)
    return errorResponse(c, 'NOT_FOUND', `Branch "${about.branch}" has no Commit.`);
  // Without a commit the entry may be found under a new name, which is the one to keep.
  const entry =
    about && commit
      ? await locateEntry(db, { projectId, refHead: commit, path: about.path })
      : null;
  if (about && !entry?.path)
    return errorResponse(c, 'NOT_FOUND', `"${about.path}" is not on ${about.branch}.`);
  const created = await createProjectIssue(db, {
    projectId,
    title,
    body,
    about:
      about && commit && entry?.path
        ? { path: entry.path, branch: about.branch, commit, ...singleValue(entry.value) }
        : null,
    authorId: personId,
  });
  const data = (await readDetail(db, projectId, created.number, true))!;
  return c.json({ success: true as const, data }, 201);
});

const readRoute = createRoute({
  method: 'get',
  path: '/v1/projects/{projectId}/issues/{number}',
  tags: ['Issues'],
  summary: 'Read one issue, its answers and the value it is about',
  request: { params: issue },
  responses: { 200: detail, 403: denied, 404: missing },
});

projectIssueRoutes.openapi(readRoute, async (c) => {
  const { projectId, number } = c.req.valid('param');
  const db = await getDB();
  const access = await assertProjectReadWithEditPermission(c, db, projectId);
  if (access instanceof Response) return access;
  const data = await readDetail(db, projectId, number, !!access.canEdit);
  if (!data) return errorResponse(c, 'NOT_FOUND', `Issue #${number} was not found.`);
  c.header('Cache-Control', 'private, no-store');
  return c.json({ success: true as const, data }, 200);
});

const eventRoute = createRoute({
  method: 'post',
  path: '/v1/projects/{projectId}/issues/{number}/events',
  tags: ['Issues'],
  summary: 'Answer, close or reopen an issue',
  request: {
    params: issue,
    body: {
      content: {
        'application/json': {
          schema: z.discriminatedUnion('kind', [
            z.strictObject({ kind: z.literal('answer'), body: words.min(1) }),
            /** The reason a person gives for closing it without a pull request. */
            z.strictObject({ kind: z.literal('closed'), body: words.min(1) }),
            z.strictObject({ kind: z.literal('reopened'), body: words.default('') }),
          ]),
        },
      },
    },
  },
  responses: {
    200: detail,
    403: denied,
    404: missing,
    409: failureResponse('The issue already has that state'),
  },
});

projectIssueRoutes.openapi(eventRoute, async (c) => {
  const { projectId, number } = c.req.valid('param');
  const { kind, body } = c.req.valid('json');
  const access = await requirePerson(c, projectId);
  if (access instanceof Response) return access;
  const { db, personId: actorId } = access;
  const added = await addProjectIssueEvent(db, { projectId, number, kind, body, actorId });
  const data = await readDetail(db, projectId, number, true);
  if (!data) return errorResponse(c, 'NOT_FOUND', `Issue #${number} was not found.`);
  if (!added)
    return errorResponse(
      c,
      'CONFLICT',
      `Someone else has already ${kind === 'closed' ? 'closed' : 'reopened'} this issue.`
    );
  return c.json({ success: true as const, data }, 200);
});
