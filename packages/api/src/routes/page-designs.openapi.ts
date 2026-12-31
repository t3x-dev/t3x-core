/** Page designs that T3X fills from a committed version. A person approves each one once. */
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  PageDesignsSchema,
  type PageDesignView,
  ProposedPageDesignSchema,
} from '@t3x-dev/api-client';
import { PageDesignError } from '@t3x-dev/application';
import {
  approvePageDesign,
  getRepositoryAddresses,
  getVerifiedTransitionCommitGraph,
  listPageDesigns,
  type PageDesignRecord,
  proposePageDesign,
  removePageDesign,
} from '@t3x-dev/storage';
import { bodyLimit } from 'hono/body-limit';
import { getDB } from '../lib/db';
import { errorResponse, zodErrorHook } from '../lib/errors';
import {
  createInferenceRuntime,
  getInferenceRuntime,
  InferenceAdmissionDeniedError,
  InferenceExecutionError,
  resolveInferenceActor,
  resolveInferenceIngressChannel,
  resolveInferenceProjectScope,
  resolveInferenceRunId,
} from '../lib/inference';
import { GenerationModelError } from '../lib/model-runtime-contract';
import { checkedDesign, fillSavedDesign, pagesWithOrigins } from '../lib/page-design';
import {
  generatePageDesign,
  PageDesignUnavailableError,
  PageDesignUnfinishedError,
} from '../lib/page-design-generation';
import { assertProjectAccess, assertProjectReadWithEditPermission } from '../lib/project-access';
import { getGenerationProviderRuntime } from '../lib/provider-runtime';
import { requestPersonId } from '../lib/request-person';
import { getRequestPrincipal } from '../lib/request-principal';
import { sharePage } from '../lib/review-page';
import { pinoLogger } from '../middleware/logger';
import { failureResponse, SuccessResponseSchema } from '../schemas/common';

export const pageDesignRoutes = new OpenAPIHono({ defaultHook: zodErrorHook });

pageDesignRoutes.use(
  '/v1/projects/:projectId/page-designs/proposed',
  bodyLimit({
    maxSize: 1024 * 1024,
    onError: (c) =>
      c.json(
        {
          success: false,
          error: { code: 'PAYLOAD_TOO_LARGE', message: 'The design is too large' },
        },
        413
      ),
  })
);

const digest = z.string().regex(/^sha256:[0-9a-f]{64}$/);
const params = z.object({ projectId: z.string().min(1) });
const saved = z.object({ digest });

const readRoute = createRoute({
  method: 'get',
  path: '/v1/projects/{projectId}/page-designs',
  tags: ['Commits'],
  summary: 'Read the page designs of a project, filled from one exact commit',
  request: { params, query: z.object({ commit: digest }) },
  responses: {
    200: {
      description: 'The design in use and the one waiting for a person',
      content: { 'application/json': { schema: SuccessResponseSchema(PageDesignsSchema) } },
    },
    403: failureResponse('Project access denied'),
    404: failureResponse('Commit not found in project'),
  },
});

pageDesignRoutes.openapi(readRoute, async (c) => {
  const { projectId } = c.req.valid('param');
  const { commit } = c.req.valid('query');
  const db = await getDB();
  const access = await assertProjectReadWithEditPermission(c, db, projectId);
  if (access instanceof Response) return access;
  c.header('Cache-Control', 'private, no-store');
  const designs = (await listPageDesigns(db, projectId)).filter(
    ({ status }) => status === 'approved' || access.canEdit
  );
  const graph = await getVerifiedTransitionCommitGraph(db, projectId, commit);
  if (!graph) return errorResponse(c, 'COMMIT_NOT_FOUND', 'Commit not found in project');
  const address = (await getRepositoryAddresses(db, [projectId])).get(projectId);
  const repositoryPath = address?.canonical_path ?? undefined;
  const view = async (status: PageDesignRecord['status']): Promise<PageDesignView | null> => {
    const design = designs.find((item) => item.status === status);
    if (!design) return null;
    const title = access.project.name;
    const filled = fillSavedDesign(design, commit, graph, title);
    const pages =
      filled &&
      (await pagesWithOrigins(db, {
        projectId,
        source: design.source,
        commitDigest: commit,
        graph,
        title,
        filled,
        // A visitor of a public project reads it like someone with the link.
        ...(access.canEdit ? { member: { repositoryPath } } : {}),
      }));
    return {
      digest: design.digest,
      created_by: design.createdBy,
      created_at: design.createdAt.toISOString(),
      approved_at: design.approvedAt?.toISOString() ?? null,
      page: pages?.page ?? null,
      checked_page: pages?.checked ?? null,
      check: pages?.check ?? null,
      missing: filled?.missing ?? [],
      not_shown: filled?.notShown ?? [],
    };
  };
  const [approved, proposed] = await Promise.all([view('approved'), view('proposed')]);
  return c.json(
    {
      success: true as const,
      data: { approved, proposed },
    },
    200
  );
});

const proposeRoute = createRoute({
  method: 'put',
  path: '/v1/projects/{projectId}/page-designs/proposed',
  tags: ['Commits'],
  summary: 'Propose a page design for a person to approve. It replaces an earlier proposal',
  request: {
    params,
    body: {
      content: {
        'application/json': {
          schema: z
            .object({
              /** The commit whose values the design is checked against. */
              commit: digest,
              source: z.string().min(1),
            })
            .strict(),
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Waiting for a person',
      content: { 'application/json': { schema: SuccessResponseSchema(ProposedPageDesignSchema) } },
    },
    400: failureResponse('The design breaks a rule. The details list every problem found'),
    403: failureResponse('Project access denied'),
    404: failureResponse('Commit not found in project'),
    413: failureResponse('The design is too large'),
  },
});

pageDesignRoutes.openapi(proposeRoute, async (c) => {
  const { projectId } = c.req.valid('param');
  const { commit, source } = c.req.valid('json');
  const db = await getDB();
  const access = await assertProjectAccess(c, db, projectId);
  if (access instanceof Response) return access;
  const actor = getRequestPrincipal(c)?.actor;
  if (!actor) return errorResponse(c, 'FORBIDDEN', 'Sign in to propose a design');
  const graph = await getVerifiedTransitionCommitGraph(db, projectId, commit);
  if (!graph) return errorResponse(c, 'COMMIT_NOT_FOUND', 'Commit not found in project');
  try {
    const { digest: design, notShown, text } = checkedDesign(source, commit, graph, access.name);
    await proposePageDesign(db, { projectId, digest: design, source, createdBy: actor.id });
    const address = (await getRepositoryAddresses(db, [projectId])).get(projectId);
    return c.json(
      {
        success: true as const,
        data: {
          digest: design,
          not_shown: notShown,
          text: text.slice(0, 8000),
          ...sharePage(address?.canonical_path),
        },
      },
      200
    );
  } catch (error) {
    if (!(error instanceof PageDesignError)) throw error;
    return errorResponse(c, 'INVALID_REQUEST', error.message, { problems: error.problems });
  }
});

const generateRoute = createRoute({
  method: 'post',
  path: '/v1/projects/{projectId}/page-designs/generate',
  tags: ['Commits'],
  summary: 'Let the AI of this T3X propose a page design. It replaces an earlier proposal',
  request: {
    params,
    body: {
      content: {
        'application/json': {
          schema: z
            .object({
              commit: digest,
              wishes: z.string().trim().max(1000).optional(),
              model: z.string().trim().min(1).max(200).optional(),
            })
            .strict(),
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Waiting for a person',
      content: { 'application/json': { schema: SuccessResponseSchema(saved) } },
    },
    400: failureResponse('No AI is set up, or the project is too large'),
    403: failureResponse('Not a person, or no access to the project'),
    404: failureResponse('Commit not found in project'),
    409: failureResponse('A design is already being made'),
    429: failureResponse('The plan does not allow this AI request now'),
    502: failureResponse('The AI did not finish the design'),
  },
});

const defaultInferenceRuntime = createInferenceRuntime();
/** One design at a time for a project, so that two presses never pay for two. */
const designing = new Set<string>();

pageDesignRoutes.openapi(generateRoute, async (c) => {
  const { projectId } = c.req.valid('param');
  const { commit, wishes, model } = c.req.valid('json');
  const db = await getDB();
  const access = await assertProjectAccess(c, db, projectId);
  if (access instanceof Response) return access;
  const createdBy = requestPersonId(c);
  if (!createdBy) return errorResponse(c, 'FORBIDDEN', 'Only a person can start a design');
  const graph = await getVerifiedTransitionCommitGraph(db, projectId, commit);
  if (!graph) return errorResponse(c, 'COMMIT_NOT_FOUND', 'Commit not found in project');
  if (designing.has(projectId))
    return errorResponse(c, 'CONFLICT', 'T3X is already designing this page.');
  designing.add(projectId);
  try {
    const design = await generatePageDesign({
      commitDigest: commit,
      graph,
      title: access.name,
      wishes,
      requestedModel: model,
      models: getGenerationProviderRuntime(c),
      inference: {
        runtime: getInferenceRuntime(c) ?? defaultInferenceRuntime,
        runId: resolveInferenceRunId(c),
        scope: {
          actor: resolveInferenceActor(c),
          ingressChannel: resolveInferenceIngressChannel(c),
          ...resolveInferenceProjectScope(access),
        },
      },
    });
    const { source } = design;
    await proposePageDesign(db, { projectId, digest: design.digest, source, createdBy });
    return c.json({ success: true as const, data: { digest: design.digest } }, 200);
  } catch (error) {
    if (error instanceof PageDesignUnavailableError)
      return errorResponse(c, 'GENERATION_NOT_CONFIGURED', error.message);
    if (error instanceof InferenceAdmissionDeniedError)
      return errorResponse(c, 'RATE_LIMITED', error.message);
    const cause = error instanceof InferenceExecutionError ? error.cause : error;
    // A plan refuses in its own words before any work starts. A bare code says nothing to people.
    if (
      cause instanceof GenerationModelError &&
      cause.outcome === 'not_started' &&
      cause.message !== cause.code
    )
      return errorResponse(c, 'RATE_LIMITED', cause.message);
    if (!(error instanceof PageDesignUnfinishedError || error instanceof InferenceExecutionError))
      throw error;
    pinoLogger.warn({ err: cause, projectId }, 'page design did not finish');
    return errorResponse(c, 'PROVIDER_UNAVAILABLE', 'The design did not finish.');
  } finally {
    designing.delete(projectId);
  }
});

const approveRoute = createRoute({
  method: 'post',
  path: '/v1/projects/{projectId}/page-designs/approve',
  tags: ['Commits'],
  summary: 'Use the exact design this person looked at for shared pages',
  request: { params, body: { content: { 'application/json': { schema: saved.strict() } } } },
  responses: {
    200: {
      description: 'In use',
      content: { 'application/json': { schema: SuccessResponseSchema(saved) } },
    },
    403: failureResponse('Not a person, or no access to the project'),
    409: failureResponse('Another design has taken its place'),
  },
});

pageDesignRoutes.openapi(approveRoute, async (c) => {
  const { projectId } = c.req.valid('param');
  const { digest: design } = c.req.valid('json');
  const db = await getDB();
  const access = await assertProjectAccess(c, db, projectId);
  if (access instanceof Response) return access;
  const approvedBy = requestPersonId(c);
  if (!approvedBy) return errorResponse(c, 'FORBIDDEN', 'Only a person can approve a design');
  if (!(await approvePageDesign(db, { projectId, digest: design, approvedBy })))
    return errorResponse(c, 'CONFLICT', 'This design is no longer waiting. Load it again.');
  return c.json({ success: true as const, data: { digest: design } }, 200);
});

const removeRoute = createRoute({
  method: 'delete',
  path: '/v1/projects/{projectId}/page-designs/{status}',
  tags: ['Commits'],
  summary: 'Discard a waiting design, or go back to the simple page',
  request: {
    params: params.extend({ status: z.enum(['proposed', 'approved']) }),
    query: saved,
  },
  responses: {
    200: {
      description: 'Removed',
      content: { 'application/json': { schema: SuccessResponseSchema(saved) } },
    },
    403: failureResponse('Not a person, or no access to the project'),
    409: failureResponse('Another design has taken its place'),
  },
});

pageDesignRoutes.openapi(removeRoute, async (c) => {
  const { projectId, status } = c.req.valid('param');
  const { digest: design } = c.req.valid('query');
  const db = await getDB();
  const access = await assertProjectAccess(c, db, projectId);
  if (access instanceof Response) return access;
  if (!requestPersonId(c))
    return errorResponse(c, 'FORBIDDEN', 'Only a person can remove a design');
  if (!(await removePageDesign(db, { projectId, status, digest: design })))
    return errorResponse(c, 'CONFLICT', 'This design was already replaced. Load it again.');
  return c.json({ success: true as const, data: { digest: design } }, 200);
});
