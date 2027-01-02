/** Sends the changes of a person's own copy to the public project that it came from. */
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { branchNameProblem, ProjectOriginalSchema, SentChangesSchema } from '@t3x-dev/api-client';
import { createYOpsState, validateTree } from '@t3x-dev/core';
import {
  type AnyDB,
  addPullRequestActivity,
  findBranchByName,
  findBranchLike,
  findLastChangesFromCopy,
  findProjectOrigin,
  getVerifiedTransitionCommitGraph,
  insertBranch,
  type Project,
  resolveRepositoryProjectWithAddress,
  TransitionHeadConflictError,
} from '@t3x-dev/storage';
import type { ActorRef } from '@t3x-dev/transition';
import type { Context } from 'hono';
import { getDB } from '../lib/db';
import { errorResponse, zodErrorHook } from '../lib/errors';
import { assertProjectEditAndRead } from '../lib/project-access';
import { requireVisitor } from '../lib/public-access';
import { sharesAll } from '../lib/public-repository';
import {
  loadRepositoryCommit,
  type RepositoryCommitView,
  summarizeBranchChanges,
} from '../lib/pull-request-comparison';
import {
  commitRepositoryYOpsState,
  createRepositoryYOpsStateFromSemanticContent,
} from '../lib/repository-state-transition';
import { buildPipelineContext } from '../ops/context';
import { failureResponse, SuccessResponseSchema } from '../schemas/common';
import { recordPullRequest, runPullRequestReadiness } from './pull-requests.openapi';

export const copyPullRequestRoutes = new OpenAPIHono({ defaultHook: zodErrorHook });

const TARGET = 'main';

/** The public project a copy came from, when its owner takes changes from everyone. */
async function findOriginal(db: AnyDB, copyId: string) {
  const origin = await findProjectOrigin(db, copyId);
  if (origin?.sourceKind !== 'project' || !origin.withContent) return null;
  const [owner, name] = origin.sourceName.split('/');
  const found = owner && name ? await resolveRepositoryProjectWithAddress(db, owner, name) : null;
  if (!found || !sharesAll(found.project) || found.project.publicIssues !== 'everyone') return null;
  // Another project can have the old address by now. Only the real original knows this commit.
  const start = await loadRepositoryCommit(db, found.project.projectId, origin.sourceVersion);
  return start ? { origin, project: found.project, address: found.address, start } : null;
}

const param = z.object({ projectId: z.string().min(1) });
const branchName = z.string().min(1).default(TARGET).describe('The branch of the copy to send.');
const readRoute = createRoute({
  method: 'get',
  path: '/v1/projects/{projectId}/original',
  tags: ['Pull requests'],
  summary: 'See whether a copy has changes to send to the project it came from',
  request: {
    params: param,
    query: z.object({ branch: branchName }),
  },
  responses: {
    200: {
      description: 'The original, or null when it takes no changes',
      content: {
        'application/json': { schema: SuccessResponseSchema(ProjectOriginalSchema.nullable()) },
      },
    },
    403: failureResponse('The copy is not yours to send'),
    404: failureResponse('Project not found'),
  },
});

/** Work that was done on main of the copy still needs a branch that says what it is. */
const suggestedName = (copy: Project, branch: string) =>
  branch === TARGET
    ? `fix/${
        copy.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 60) || 'changes'
      }`
    : branch;

/**
 * What the copy has that the original does not, and where it goes. Work after a merge starts at
 * what was merged, so that only the new part is a change. A branch that someone else committed to
 * is left alone.
 */
async function planSending(
  db: AnyDB,
  copyId: string,
  copyBranch: string,
  { origin, project, start }: NonNullable<Awaited<ReturnType<typeof findOriginal>>>
) {
  const source = await findBranchByName(db, copyId, copyBranch);
  if (!source?.headCommitHash) return null;
  const last = await findLastChangesFromCopy(db, project.projectId, copyId, copyBranch);
  const status = last?.pullRequest.status;
  const active = !!status && status !== 'merged' && status !== 'closed';
  const base = status === 'merged' ? last!.copyCommit : (last?.copyBase ?? origin.checkpointCommit);
  const head = await loadRepositoryCommit(db, copyId, source.headCommitHash);
  if (!head) return null;
  const changedSince = async (digest: string) => {
    const before = await loadRepositoryCommit(db, copyId, digest);
    return before && (await summarizeBranchChanges(db, copyId, head, before, digest)).changedNodes;
  };
  const changes = await changedSince(base);
  const waiting = active && (await changedSince(last!.copyCommit)) === 0;
  const branch =
    last && (active || (status === 'merged' && copyBranch !== TARGET))
      ? await findBranchByName(db, project.projectId, last.pullRequest.sourceBranch)
      : null;
  const untouched = !!branch && branch.headCommitHash === last!.branchCommit;
  return {
    head,
    base,
    changes: changes ?? 0,
    waiting,
    start: status === 'merged' ? last!.branchCommit : start.hash,
    branch: untouched ? { name: branch.name, head: last!.branchCommit } : null,
    pullRequest: active && (untouched || waiting) ? last!.pullRequest : null,
  };
}

/** What the original holds after the change, in its own form. Null when the two do not fit. */
async function contentForOriginal(
  db: AnyDB,
  copyId: string,
  head: RepositoryCommitView,
  start: RepositoryCommitView
) {
  if (head.format !== start.format) return null;
  if (head.format === 'document') {
    const graph = await getVerifiedTransitionCommitGraph(db, copyId, head.hash);
    return graph && createYOpsState(graph.state.value as Parameters<typeof createYOpsState>[0]);
  }
  // The copy never got the relations, so leaving them out is not a change that it made.
  const content = { trees: head.content.trees, relations: start.content.relations };
  return validateTree(content).valid ? createRepositoryYOpsStateFromSemanticContent(content) : null;
}

async function freeBranchName(db: AnyDB, projectId: string, base: string) {
  for (let n = 1; ; n++) {
    const name = n === 1 ? base : `${base}-${n}`;
    if (!(await findBranchLike(db, projectId, name))) return name;
  }
}

async function openCopy(c: Context, copyId: string) {
  const db = await getDB();
  const copy = await assertProjectEditAndRead(c, db, copyId);
  if (copy instanceof Response) return copy;
  return { db, copy: copy.project, original: await findOriginal(db, copyId) };
}

copyPullRequestRoutes.openapi(readRoute, async (c) => {
  const { projectId } = c.req.valid('param');
  const access = await openCopy(c, projectId);
  if (access instanceof Response) return access as never;
  const { db, copy, original } = access;
  const author = original && requireVisitor(c, original.project);
  if (!original || !author || author instanceof Response)
    return c.json({ success: true as const, data: null }, 200);
  const { branch } = c.req.valid('query');
  const plan = await planSending(db, projectId, branch, original);
  if (!plan) return c.json({ success: true as const, data: null }, 200);
  const data = {
    name: original.address?.canonical_path?.slice(1) ?? original.origin.sourceName,
    changes: plan.changes,
    pull_request: plan.pullRequest?.number ?? null,
    up_to_date: plan.waiting,
    head: plan.head.hash,
    base: plan.base,
    branch:
      plan.branch?.name ??
      (await freeBranchName(db, original.project.projectId, suggestedName(copy, branch))),
    branch_exists: !!plan.branch,
  };
  return c.json({ success: true as const, data }, 200);
});

const sendRoute = createRoute({
  method: 'post',
  path: '/v1/projects/{projectId}/original/pull-requests',
  tags: ['Pull requests'],
  summary: 'Send the changes of a copy to the project it came from, as a pull request into main',
  description:
    'The changes arrive in the original on a branch of their own, which starts at the commit that was copied. Sending again while that pull request is open adds to it. Only values are sent, never the Schema.',
  request: {
    params: param,
    body: {
      content: {
        'application/json': {
          schema: z.strictObject({
            branch: branchName,
            expected_commit: z
              .string()
              .describe('The newest commit that the person saw. Nothing newer is sent.'),
            new_branch: z
              .string()
              .optional()
              .describe(
                'What to call the branch in the original, such as fix/opening-hours. Ignored while the changes go on a branch that is there already.'
              ),
            title: z.string().trim().min(1).max(200),
            description: z.string().trim().max(10_000).default(''),
          }),
        },
      },
    },
  },
  responses: {
    201: {
      description: 'The pull request in the original',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(SentChangesSchema),
        },
      },
    },
    400: failureResponse('The copy has nothing new to send'),
    403: failureResponse('Only a person who can edit the copy sends its changes'),
    404: failureResponse('The original takes no changes'),
    409: failureResponse('The pull request changed at the same moment'),
  },
});

copyPullRequestRoutes.openapi(sendRoute, async (c) => {
  const { projectId: copyId } = c.req.valid('param');
  const { branch, expected_commit, new_branch, title, description } = c.req.valid('json');
  const access = await openCopy(c, copyId);
  if (access instanceof Response) return access as never;
  const { db, copy, original } = access;
  if (!original)
    return errorResponse(c, 'NOT_FOUND', 'The original does not take changes from a copy.');
  const author = requireVisitor(c, original.project);
  if (author instanceof Response) return author as never;
  const plan = await planSending(db, copyId, branch, original);
  if (plan && plan.head.hash !== expected_commit)
    return errorResponse(c, 'CONFLICT', 'The branch has newer commits. Look at the changes again.');
  if (!plan?.changes)
    return errorResponse(c, 'INVALID_REQUEST', 'This copy has no changes to send yet.');
  if (plan.waiting)
    return errorResponse(c, 'INVALID_REQUEST', 'The open pull request already has these changes.');
  const { start } = original;
  const { projectId } = original.project;
  const actor: ActorRef = {
    kind: author.actorId === author.personId ? 'human' : 'agent',
    id: author.actorId,
  };
  const changed = await contentForOriginal(db, copyId, plan.head, start);
  if (!changed)
    return errorResponse(c, 'INVALID_REQUEST', 'These changes do not fit the original any more.');
  if (!plan.branch && new_branch !== undefined) {
    const taken = await findBranchLike(db, projectId, new_branch);
    const problem = branchNameProblem(new_branch, taken ? [new_branch] : []);
    if (problem) return errorResponse(c, 'INVALID_REQUEST', problem);
  }

  let number: number;
  try {
    const sent = await db.transaction(async (tx) => {
      const target = await findBranchByName(tx, projectId, TARGET);
      if (!target?.headCommitHash) return null;
      const into = plan.branch ?? {
        name: new_branch ?? (await freeBranchName(tx, projectId, suggestedName(copy, branch))),
        head: plan.start,
      };
      if (!plan.branch)
        await insertBranch(tx, {
          projectId,
          name: into.name,
          parentBranch: TARGET,
          headCommitHash: plan.start,
        });
      const { commitDigest } = await commitRepositoryYOpsState({
        db: tx,
        projectId,
        refName: into.name,
        expectedHead: into.head,
        target: changed,
        actor,
        intent: title,
      });
      let pullRequest = plan.pullRequest;
      if (!pullRequest) {
        const [fromCommit, intoCommit] = await Promise.all([
          loadRepositoryCommit(tx, projectId, commitDigest),
          loadRepositoryCommit(tx, projectId, target.headCommitHash),
        ]);
        if (!fromCommit || !intoCommit) return null;
        pullRequest = await recordPullRequest(tx, {
          projectId,
          title,
          description,
          source: { branch: into.name, commit: fromCommit },
          target: { branch: TARGET, commit: intoCommit },
          actor,
          changedNodes: plan.changes,
        });
      }
      await addPullRequestActivity(tx, pullRequest.pullRequestId, {
        actorId: actor.id,
        type: 'copy_sent',
        message: `Sent changes from a copy: ${title}`,
        details: {
          copy: copyId,
          copy_branch: branch,
          copy_base: plan.base,
          copy_commit: plan.head.hash,
          branch_commit: commitDigest,
        },
      });
      return pullRequest;
    });
    if (!sent)
      return errorResponse(c, 'NOT_FOUND', 'The original does not take changes from a copy.');
    number = sent.number;
  } catch (error) {
    if (error instanceof TransitionHeadConflictError)
      return errorResponse(
        c,
        'CONFLICT',
        'The pull request just changed. Send your changes again.'
      );
    throw error;
  }
  try {
    await runPullRequestReadiness(db, {
      projectId,
      number,
      actor,
      pipelineContext: await buildPipelineContext(c, projectId),
    });
  } catch {
    // The pull request exists either way. Its owner can run the checks again.
  }
  const name = original.address?.canonical_path?.slice(1) ?? original.origin.sourceName;
  return c.json({ success: true as const, data: { name, number } }, 201);
});
