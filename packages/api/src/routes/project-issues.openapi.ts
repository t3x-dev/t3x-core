/** Issues of a project. They point at a value and never change content. */
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { ProjectIssueDetailSchema, ProjectIssuePageSchema } from '@t3x-dev/api-client';
import type { Context } from 'hono';
import { getDB } from '../lib/db';
import { errorResponse, zodErrorHook } from '../lib/errors';
import { assertProjectReadWithEditPermission, evaluateProjectAccess } from '../lib/project-access';
import {
  changeIssue,
  type IssueEventResult,
  raiseIssue,
  readIssue,
  readIssuePage,
} from '../lib/project-issues';
import { requestAuthor } from '../lib/request-person';
import { failureResponse, SuccessResponseSchema } from '../schemas/common';

export const projectIssueRoutes = new OpenAPIHono({ defaultHook: zodErrorHook });

export const issueProjectParam = z.object({ projectId: z.string().min(1) });
export const issueParam = issueProjectParam.extend({
  number: z.coerce.number().int().positive().max(2_147_483_647),
});
const words = z.string().trim().max(10_000);
const detail = {
  description: 'The issue with its answers',
  content: { 'application/json': { schema: SuccessResponseSchema(ProjectIssueDetailSchema) } },
};
const denied = failureResponse('Project access denied');
const missing = failureResponse('Issue not found in project');

/** The body of a new issue, and of an answer. Visitors send the same. */
export const NewIssueSchema = z.strictObject({
  title: z.string().trim().min(1).max(200),
  body: words.default(''),
  /** Leave it out for the whole project. */
  about: z
    .strictObject({
      path: z.string().trim().min(1).max(4096),
      branch: z.string().trim().min(1).default('main'),
    })
    .optional(),
});
export const IssueEventSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('answer'), body: words.min(1) }),
  /** The reason a person gives for closing it without a pull request. */
  z.strictObject({ kind: z.literal('closed'), body: words.min(1) }),
  z.strictObject({ kind: z.literal('reopened'), body: words.default('') }),
]);
export const IssueListQuerySchema = z.object({
  status: z.enum(['open', 'closed']).default('open'),
  before: z.coerce.number().int().positive().max(2_147_483_647).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

async function reader(c: Context, projectId: string) {
  const db = await getDB();
  const access = await assertProjectReadWithEditPermission(c, db, projectId);
  if (access instanceof Response) return access;
  const author = requestAuthor(c);
  // The key of an app can edit. What counts is what its person may do here today.
  const canEdit =
    !!access.canEdit &&
    (author === null ||
      author.actorId === author.personId ||
      (
        await evaluateProjectAccess(
          db,
          projectId,
          {
            userId: author.personId.slice('user:'.length),
            projectId: null,
            principalKind: 'human',
          },
          'project:edit'
        )
      ).allowed);
  return { db, person: { personId: null, ...author, canEdit } };
}

/** Everyone in the project can take part, as on GitHub, and the app of a person too. */
async function writer(c: Context, projectId: string) {
  const access = await reader(c, projectId);
  if (access instanceof Response) return access;
  const { db, person } = access;
  return person.personId
    ? { db, person: { ...person, personId: person.personId } }
    : errorResponse(
        c,
        'FORBIDDEN',
        'Only a person, or an app that a person connected, can write in an issue.'
      );
}

/** Why an answer, a close or a reopen was not saved. */
export function issueEventError(
  c: Context,
  number: number,
  kind: 'answer' | 'closed' | 'reopened',
  result: Extract<IssueEventResult, string>
) {
  if (result === 'missing') return errorResponse(c, 'NOT_FOUND', `Issue #${number} was not found.`);
  if (result === 'denied')
    return errorResponse(
      c,
      'FORBIDDEN',
      `Only its author or someone who can edit the project can ${kind === 'closed' ? 'close' : 'reopen'} this issue.`
    );
  return errorResponse(
    c,
    'CONFLICT',
    `Someone else has already ${kind === 'closed' ? 'closed' : 'reopened'} this issue.`
  );
}

const listRoute = createRoute({
  method: 'get',
  path: '/v1/projects/{projectId}/issues',
  tags: ['Issues'],
  summary: 'List the issues of a project, newest first',
  request: {
    params: issueProjectParam,
    query: IssueListQuerySchema,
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
  const access = await reader(c, projectId);
  if (access instanceof Response) return access;
  const data = await readIssuePage(access.db, projectId, c.req.valid('query'));
  c.header('Cache-Control', 'private, no-store');
  return c.json({ success: true as const, data }, 200);
});

const createIssueRoute = createRoute({
  method: 'post',
  path: '/v1/projects/{projectId}/issues',
  tags: ['Issues'],
  summary: 'Raise an issue about a value, a section or the whole project',
  request: {
    params: issueProjectParam,
    body: { content: { 'application/json': { schema: NewIssueSchema } } },
  },
  responses: {
    201: detail,
    403: denied,
    404: failureResponse('Project, branch or entry not found'),
  },
});

projectIssueRoutes.openapi(createIssueRoute, async (c) => {
  const { projectId } = c.req.valid('param');
  const access = await writer(c, projectId);
  if (access instanceof Response) return access;
  const { db, person } = access;
  const created = await raiseIssue(
    db,
    projectId,
    person.actorId ?? person.personId,
    c.req.valid('json')
  );
  if ('missing' in created) return errorResponse(c, 'NOT_FOUND', created.missing);
  const data = (await readIssue(db, projectId, created.number, person))!;
  return c.json({ success: true as const, data }, 201);
});

const readRoute = createRoute({
  method: 'get',
  path: '/v1/projects/{projectId}/issues/{number}',
  tags: ['Issues'],
  summary: 'Read one issue, its answers and the value it is about',
  request: { params: issueParam },
  responses: { 200: detail, 403: denied, 404: missing },
});

projectIssueRoutes.openapi(readRoute, async (c) => {
  const { projectId, number } = c.req.valid('param');
  const access = await reader(c, projectId);
  if (access instanceof Response) return access;
  const data = await readIssue(access.db, projectId, number, access.person);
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
    params: issueParam,
    body: { content: { 'application/json': { schema: IssueEventSchema } } },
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
  const event = c.req.valid('json');
  const access = await writer(c, projectId);
  if (access instanceof Response) return access;
  const data = await changeIssue(access.db, projectId, number, access.person, event);
  if (typeof data === 'string') return issueEventError(c, number, event.kind, data);
  return c.json({ success: true as const, data }, 200);
});
