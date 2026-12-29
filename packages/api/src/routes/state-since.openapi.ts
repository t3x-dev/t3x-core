/** What changed on a branch since the person last looked at it. */
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { type StateSince, StateSinceSchema } from '@t3x-dev/api-client';
import {
  type AnyDB,
  findTransitionCommitReceipt,
  getCommitHistoryEntry,
  getLastSeenVersion,
  getRepositoryDecisionAuditByDigest,
  getTransitionRefHead,
  getVerifiedTransitionCommitGraph,
  setLastSeenVersion,
} from '@t3x-dev/storage';
import type { Context } from 'hono';
import { getDB } from '../lib/db';
import { errorResponse, zodErrorHook } from '../lib/errors';
import { assertProjectAccess, assertRepositoryCommitAccess } from '../lib/project-access';
import { movesSince, writtenMovePath } from '../lib/recorded-moves';
import { getRequestPrincipal } from '../lib/request-principal';
import { ErrorResponseSchema, SuccessResponseSchema } from '../schemas/common';

export const stateSinceRoutes = new OpenAPIHono({ defaultHook: zodErrorHook });

/** Older changes still show in the comparison. Only the list of who made them stops here. */
const COMMITS_LISTED = 50;

const params = z.object({ projectId: z.string().min(1) });
const refName = z.string().min(1).max(255);

/** Only a person has a place where they left off. An app must not move it. */
function personId(c: Context): string | null {
  const principal = getRequestPrincipal(c);
  return principal?.subject.kind === 'human' ? principal.actor.id : null;
}

async function commitsAfter(db: AnyDB, projectId: string, head: string, seen: string) {
  const commits: StateSince['commits'] = [];
  let digest: string | undefined = head;
  while (digest && digest !== seen && commits.length < COMMITS_LISTED) {
    const current: string = digest;
    const [entry, graph, receipt] = await Promise.all([
      getCommitHistoryEntry(db, projectId, current),
      getVerifiedTransitionCommitGraph(db, projectId, current),
      findTransitionCommitReceipt(db, projectId, current),
    ]);
    if (!entry || !graph) break;
    const audit = await getRepositoryDecisionAuditByDigest(
      db,
      projectId,
      graph.commit.decision.digest
    );
    commits.push({
      digest: current,
      committed_at: entry.recordedAt,
      committed_by: receipt?.actor ?? null,
      decided_by: audit?.actor ?? null,
    });
    digest = entry.parents[0];
  }
  return { commits, complete: digest === seen };
}

const readRoute = createRoute({
  method: 'get',
  path: '/v1/projects/{projectId}/since',
  tags: ['Commits'],
  summary: 'Read what was committed to a branch since this person last saw it',
  request: { params, query: z.object({ branch: refName.default('main') }) },
  responses: {
    200: {
      description: 'The version last seen, and the commits after it, newest first',
      content: { 'application/json': { schema: SuccessResponseSchema(StateSinceSchema) } },
    },
    403: {
      description: 'Not a person, or no access to the project',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

stateSinceRoutes.openapi(readRoute, async (c) => {
  const { projectId } = c.req.valid('param');
  const { branch } = c.req.valid('query');
  const db = await getDB();
  const access = await assertProjectAccess(c, db, projectId);
  if (access instanceof Response) return access;
  const person = personId(c);
  if (!person) return errorResponse(c, 'FORBIDDEN', 'Only a person has a last seen version');
  c.header('Cache-Control', 'private, no-store');
  const [seen, ref] = await Promise.all([
    getLastSeenVersion(db, { projectId, personId: person, refName: branch }),
    getTransitionRefHead(db, { projectId, refName: branch }),
  ]);
  const head = ref.format === 'empty' ? null : ref.head;
  const base = { person_id: person, branch, head };
  if (!seen || !head) {
    return c.json(
      {
        success: true as const,
        data: { ...base, last_seen: null, commits: [], complete: true, moves: [] },
      },
      200
    );
  }
  const { commits, complete } = await commitsAfter(db, projectId, head, seen.commitDigest);
  // Moves only describe a straight line from the version last seen.
  const moves = complete ? await movesSince(db, projectId, head, seen.commitDigest) : [];
  return c.json(
    {
      success: true as const,
      data: {
        ...base,
        last_seen: { digest: seen.commitDigest, at: seen.seenAt.toISOString() },
        commits,
        complete,
        moves: moves.map(({ from, to }) => ({
          from: writtenMovePath(from),
          to: writtenMovePath(to),
        })),
      },
    },
    200
  );
});

const markRoute = createRoute({
  method: 'put',
  path: '/v1/projects/{projectId}/since',
  tags: ['Commits'],
  summary: 'Record the version of a branch this person has now seen',
  request: {
    params,
    body: {
      content: {
        'application/json': {
          schema: z.object({
            branch: refName.default('main'),
            digest: z.string().regex(/^sha256:[0-9a-f]{64}$/),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Recorded',
      content: {
        'application/json': { schema: SuccessResponseSchema(z.object({ digest: z.string() })) },
      },
    },
    403: {
      description: 'Not a person, or no access to the project',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Commit not found in project',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

stateSinceRoutes.openapi(markRoute, async (c) => {
  const { projectId } = c.req.valid('param');
  const { branch, digest } = c.req.valid('json');
  const db = await getDB();
  const access = await assertProjectAccess(c, db, projectId);
  if (access instanceof Response) return access;
  const person = personId(c);
  if (!person) return errorResponse(c, 'FORBIDDEN', 'Only a person has a last seen version');
  const commitProject = await assertRepositoryCommitAccess(c, db, digest, projectId);
  if (commitProject instanceof Response) return commitProject;
  await setLastSeenVersion(db, { projectId, personId: person, refName: branch }, digest);
  return c.json({ success: true as const, data: { digest } }, 200);
});
