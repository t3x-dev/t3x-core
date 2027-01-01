/**
 * Issues of a public project, for people without access to it. They see and write what anyone can
 * on GitHub: names instead of account ids, and nothing of another branch.
 */
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import {
  type ProjectIssue,
  type ProjectIssueDetail,
  ProjectIssueDetailSchema,
  ProjectIssuePageSchema,
} from '@t3x-dev/api-client';
import type { AnyDB, Project } from '@t3x-dev/storage';
import type { Context } from 'hono';
import { errorResponse, zodErrorHook } from '../lib/errors';
import { changeIssue, raiseIssue, readIssue, readIssuePage } from '../lib/project-issues';
import { openPublicProject, publicNames, requireVisitor } from '../lib/public-access';
import { sharesAll, sharesValues } from '../lib/public-repository';
import { requestPersonId } from '../lib/request-person';
import { failureResponse, SuccessResponseSchema } from '../schemas/common';
import {
  IssueEventSchema,
  IssueListQuerySchema,
  issueEventError,
  issueParam,
  issueProjectParam,
  NewIssueSchema,
} from './project-issues.openapi';

export const publicIssueRoutes = new OpenAPIHono({ defaultHook: zodErrorHook });

const detail = {
  description: 'The issue with its answers',
  content: { 'application/json': { schema: SuccessResponseSchema(ProjectIssueDetailSchema) } },
};
const missing = failureResponse('No public project or issue here');
const denied = failureResponse('Only collaborators can write issues in this project');

const open = (c: Context, projectId: string) =>
  openPublicProject(
    c,
    projectId,
    (project) => sharesValues(project) && project.publicIssues !== 'off'
  );

async function named<T extends ProjectIssue>(db: AnyDB, issues: T[], others: string[] = []) {
  const ids = [...issues.map(({ author_id }) => author_id), ...others];
  const name = await publicNames(db, ids);
  return {
    name,
    issues: issues.map((issue) => ({
      ...issue,
      author_id: name(issue.author_id),
      // Another branch stays with the team, and so does its name.
      about: issue.about?.branch === 'main' ? issue.about : null,
    })),
  };
}

async function toVisitor(db: AnyDB, issue: ProjectIssueDetail, project: Project) {
  const writes = project.publicIssues === 'everyone';
  const { name, issues } = await named(
    db,
    [issue],
    issue.events.map(({ actor_id }) => actor_id)
  );
  return {
    ...issues[0]!,
    now: issue.about?.branch === 'main' ? issue.now : null,
    events: issue.events.map((event) => ({ ...event, actor_id: name(event.actor_id) })),
    fixed_by: sharesAll(project) ? issue.fixed_by : [],
    can_answer: writes && issue.can_answer,
    can_change_status: writes && issue.can_change_status,
  };
}

const publicListRoute = createRoute({
  method: 'get',
  path: '/v1/public/explore/projects/{projectId}/issues',
  tags: ['Issues'],
  summary: 'List the issues of a public project, newest first',
  request: { params: issueProjectParam, query: IssueListQuerySchema },
  responses: {
    200: {
      description: 'One page of issues',
      content: { 'application/json': { schema: SuccessResponseSchema(ProjectIssuePageSchema) } },
    },
    404: missing,
  },
});

publicIssueRoutes.openapi(publicListRoute, async (c) => {
  const { projectId } = c.req.valid('param');
  const access = await open(c, projectId);
  if (access instanceof Response) return access as never;
  const page = await readIssuePage(access.db, projectId, c.req.valid('query'));
  const { issues } = await named(access.db, page.issues);
  return c.json({ success: true as const, data: { ...page, issues } }, 200);
});

async function readPublic(c: Context, projectId: string, number: number) {
  const access = await open(c, projectId);
  if (access instanceof Response) return access;
  const person = { personId: requestPersonId(c), canEdit: false };
  const issue = await readIssue(access.db, projectId, number, person);
  if (!issue) return errorResponse(c, 'NOT_FOUND', `Issue #${number} was not found.`);
  const data = await toVisitor(access.db, issue, access.project);
  return c.json({ success: true as const, data }, 200);
}

const publicReadRoute = createRoute({
  method: 'get',
  path: '/v1/public/explore/projects/{projectId}/issues/{number}',
  tags: ['Issues'],
  summary: 'Read one issue of a public project',
  request: { params: issueParam },
  responses: { 200: detail, 404: missing },
});

publicIssueRoutes.openapi(publicReadRoute, (c) => {
  const { projectId, number } = c.req.valid('param');
  return readPublic(c, projectId, number);
});

const visitorReadRoute = createRoute({
  method: 'get',
  path: '/v1/explore/projects/{projectId}/issues/{number}',
  tags: ['Issues'],
  summary: 'Read one issue of a public project, with what you may do in it',
  request: { params: issueParam },
  responses: { 200: detail, 404: missing },
});

publicIssueRoutes.openapi(visitorReadRoute, (c) => {
  const { projectId, number } = c.req.valid('param');
  return readPublic(c, projectId, number);
});

async function visitor(c: Context, projectId: string) {
  const access = await open(c, projectId);
  if (access instanceof Response) return access;
  const personId = requireVisitor(c, access.project);
  return personId instanceof Response
    ? personId
    : { ...access, person: { personId, canEdit: false } };
}

const visitorRaiseRoute = createRoute({
  method: 'post',
  path: '/v1/explore/projects/{projectId}/issues',
  tags: ['Issues'],
  summary: 'Raise an issue in a public project',
  request: {
    params: issueProjectParam,
    body: { content: { 'application/json': { schema: NewIssueSchema } } },
  },
  responses: { 201: detail, 403: denied, 404: missing },
});

publicIssueRoutes.openapi(visitorRaiseRoute, async (c) => {
  const { projectId } = c.req.valid('param');
  const input = c.req.valid('json');
  const access = await visitor(c, projectId);
  if (access instanceof Response) return access;
  const { db, project, person } = access;
  // The answer must not tell whether another branch or a value on it exists.
  if (input.about && input.about.branch !== 'main')
    return errorResponse(c, 'NOT_FOUND', 'Only values on main can be chosen.');
  const created = await raiseIssue(db, projectId, person.personId, input);
  if ('missing' in created) return errorResponse(c, 'NOT_FOUND', created.missing);
  const issue = (await readIssue(db, projectId, created.number, person))!;
  return c.json({ success: true as const, data: await toVisitor(db, issue, project) }, 201);
});

const visitorEventRoute = createRoute({
  method: 'post',
  path: '/v1/explore/projects/{projectId}/issues/{number}/events',
  tags: ['Issues'],
  summary: 'Answer an issue of a public project, or close and reopen your own',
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

publicIssueRoutes.openapi(visitorEventRoute, async (c) => {
  const { projectId, number } = c.req.valid('param');
  const event = c.req.valid('json');
  const access = await visitor(c, projectId);
  if (access instanceof Response) return access;
  const { db, project, person } = access;
  const issue = await changeIssue(db, projectId, number, person, event);
  if (typeof issue === 'string') return issueEventError(c, number, event.kind, issue);
  return c.json({ success: true as const, data: await toVisitor(db, issue, project) }, 200);
});
