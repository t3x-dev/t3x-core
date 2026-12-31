import type { AppEnv } from '../types';
/**
 * Branches Routes
 *
 * GET  /v1/branches         - List branches (requires project_id query)
 * POST /v1/branches         - Create branch
 * GET  /v1/branches/current - Get current branch
 * POST /v1/branches/switch  - Switch current branch
 * PUT  /v1/branches/rules   - Update a branch's rules
 * DELETE /v1/branches       - Delete a branch
 */

import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  type AnyDB,
  bindTransitionPolicy,
  DraftAuthoringConflictError,
  ensureMainBranch,
  findBranchByName,
  findBranchesByProject,
  findCurrentBranch,
  getTransitionPolicyBinding,
  listTransitionPolicyBindings,
  NotFoundError,
  switchBranch,
  type TransitionPolicyBinding,
  unbindTransitionPolicy,
} from '@t3x-dev/storage';
import { BranchNameError, createBranchWorkspace } from '../lib/branch-workspace';
import { getDB } from '../lib/db';
import { BranchStaysError, deleteBranchSafely } from '../lib/delete-branch';
import { errorResponse, zodErrorHook } from '../lib/errors';
import { assertProjectAccess } from '../lib/project-access';
import { getRequestPrincipal } from '../lib/request-principal';
import { deriveTrustedTransitionPrincipal } from '../lib/transition-authority';
import {
  branchRulesFromBinding,
  planBranchRuleChange,
} from '../lib/transition-control-plane/applicable-policy';
import { workspaceOwnerFromContext } from '../middleware/workspace-access';
import {
  CursorPageResponseSchema,
  ErrorResponseSchema,
  SuccessResponseSchema,
} from '../schemas/common';

export const branchRoutes = new OpenAPIHono<AppEnv>({ defaultHook: zodErrorHook });

// ============================================================
// Shared schema
// ============================================================

const BranchRulesResponse = z
  .object({
    commit: z.object({
      require_pull_request: z.boolean(),
      require_independent_review: z.boolean(),
      source: z.enum(['default', 'preset', 'custom']),
    }),
  })
  .openapi('BranchRules');

const BranchResponse = z.object({
  branch_id: z.string(),
  project_id: z.string(),
  name: z.string(),
  parent_branch: z.string().nullable(),
  head_commit_hash: z.string().nullable(),
  description: z.string().nullable(),
  is_current: z.boolean(),
  rules: BranchRulesResponse,
  created_at: z.string(),
  updated_at: z.string(),
});

type BranchRow = {
  branchId: string;
  projectId: string;
  name: string;
  parentBranch: string | null;
  headCommitHash: string | null;
  description: string | null;
  isCurrent: number;
  createdAt: Date;
  updatedAt: Date;
};

const toApiBranch = (b: BranchRow, binding: TransitionPolicyBinding | null) => {
  const rules = branchRulesFromBinding(binding);
  return {
    branch_id: b.branchId,
    project_id: b.projectId,
    name: b.name,
    parent_branch: b.parentBranch,
    head_commit_hash: b.headCommitHash,
    description: b.description,
    is_current: b.isCurrent === 1,
    rules: {
      commit: {
        require_pull_request: rules.commit.requirePullRequest,
        require_independent_review: rules.commit.requireIndependentReview,
        source: rules.commit.source,
      },
    },
    created_at: b.createdAt.toISOString(),
    updated_at: b.updatedAt.toISOString(),
  };
};

async function withRules(db: AnyDB, branch: BranchRow) {
  return toApiBranch(branch, await getTransitionPolicyBinding(db, branch.projectId, branch.name));
}

async function listWithRules(db: AnyDB, projectId: string, branchList: BranchRow[]) {
  const bindings = new Map(
    (await listTransitionPolicyBindings(db, projectId)).map((binding) => [binding.refName, binding])
  );
  return branchList.map((branch) => toApiBranch(branch, bindings.get(branch.name) ?? null));
}

// ============================================================
// Route Definitions
// ============================================================

// GET /v1/branches - List branches
const listBranchesRoute = createRoute({
  method: 'get',
  path: '/v1/branches',
  tags: ['Branches'],
  summary: 'List branches',
  description:
    'Lists branches for a project. Supports cursor-based pagination via optional `cursor` query parameter, or legacy offset/limit mode.',
  request: {
    query: z.object({
      project_id: z.string().min(1),
      limit: z.coerce.number().int().min(1).max(1000).default(100),
      offset: z.coerce.number().int().min(0).default(0),
      cursor: z.string().optional(),
      initialize_main: z.literal('0').optional(),
    }),
  },
  responses: {
    200: {
      description: 'List of branches',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(
            z.union([
              CursorPageResponseSchema(BranchResponse),
              z.object({
                branches: z.array(BranchResponse),
                project_id: z.string(),
                limit: z.number(),
                offset: z.number(),
              }),
            ])
          ),
        },
      },
    },
    400: {
      description: 'Invalid request',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    500: {
      description: 'Server error',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

// POST /v1/branches - Create branch
const createBranchRoute = createRoute({
  method: 'post',
  path: '/v1/branches',
  tags: ['Branches'],
  summary: 'Create branch',
  description: 'Creates a new branch for a project.',
  request: {
    body: {
      content: {
        'application/json': {
          schema: z.strictObject({
            project_id: z.string().min(1),
            name: z.string().min(1),
            head_commit_hash: z.string().min(1).optional(),
            parent_branch: z.string().optional(),
            description: z.string().optional(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Matching branch already exists',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(BranchResponse),
        },
      },
    },
    201: {
      description: 'Branch created successfully',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(BranchResponse),
        },
      },
    },
    400: {
      description: 'Invalid request',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Project not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    409: {
      description: 'Existing branch does not match the requested parent',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    500: {
      description: 'Server error',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

// GET /v1/branches/current - Get current branch
const getCurrentBranchRoute = createRoute({
  method: 'get',
  path: '/v1/branches/current',
  tags: ['Branches'],
  summary: 'Get current branch',
  description: 'Returns the currently active branch for a project.',
  request: {
    query: z.object({
      project_id: z.string().min(1),
    }),
  },
  responses: {
    200: {
      description: 'Current branch',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(BranchResponse),
        },
      },
    },
    400: {
      description: 'Invalid request',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'No current branch set',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    500: {
      description: 'Server error',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

// POST /v1/branches/switch - Switch current branch
const switchBranchRoute = createRoute({
  method: 'post',
  path: '/v1/branches/switch',
  tags: ['Branches'],
  summary: 'Switch branch',
  description:
    'Switches the active branch for a project. Optionally creates the branch if it does not exist.',
  request: {
    body: {
      content: {
        'application/json': {
          schema: z.strictObject({
            project_id: z.string().min(1),
            branch_name: z.string().min(1),
            create_if_missing: z.boolean().optional(),
            parent_branch: z.string().min(1).optional(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Switched to branch successfully',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(BranchResponse),
        },
      },
    },
    400: {
      description: 'Invalid request',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Branch not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    500: {
      description: 'Server error',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

// ============================================================
// Route Handlers
// ============================================================

// GET /v1/branches - List branches
branchRoutes.openapi(listBranchesRoute, async (c) => {
  const { project_id: projectId, limit, offset, cursor, initialize_main } = c.req.valid('query');

  try {
    const db = await getDB();

    const accessResult = await assertProjectAccess(c, db, projectId);
    if (accessResult instanceof Response) return accessResult;

    if (initialize_main !== '0' && !c.get('managedRepositoryDelegation'))
      await ensureMainBranch(db, projectId);

    // Cursor-based pagination mode
    if (cursor !== undefined) {
      const result = await findBranchesByProject(db, { projectId, cursor, limit });
      return c.json(
        {
          success: true as const,
          data: {
            items: await listWithRules(db, projectId, result.items),
            next_cursor: result.next_cursor,
            has_more: result.has_more,
          },
        },
        200
      );
    }

    // Legacy offset/limit mode
    const branchList = await findBranchesByProject(db, { projectId, limit, offset });
    return c.json(
      {
        success: true as const,
        data: {
          branches: await listWithRules(db, projectId, branchList),
          project_id: projectId,
          limit,
          offset,
        },
      },
      200
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return errorResponse(c, 'LIST_FAILED', message);
  }
});

// POST /v1/branches - Create branch
branchRoutes.openapi(createBranchRoute, async (c) => {
  const body = c.req.valid('json');

  try {
    const db = await getDB();

    const accessResult = await assertProjectAccess(c, db, body.project_id);
    if (accessResult instanceof Response) return accessResult;

    const existing = await findBranchByName(db, body.project_id, body.name);
    if (existing) {
      if (branchMatchesCreateIntent(existing, body.parent_branch ?? null, body.head_commit_hash)) {
        return c.json({ success: true as const, data: await withRules(db, existing) }, 200);
      }
      return errorResponse(
        c,
        'CONFLICT',
        `Branch ${body.name} already exists with a different parent`
      );
    }

    try {
      const branch = await createBranchWorkspace(db, {
        projectId: body.project_id,
        name: body.name,
        actor: deriveTrustedTransitionPrincipal(getRequestPrincipal(c)).actor,
        owner: workspaceOwnerFromContext(c) ?? undefined,
        headCommitHash: body.head_commit_hash,
        parentBranch: body.parent_branch,
        description: body.description,
      });

      return c.json({ success: true as const, data: await withRules(db, branch) }, 201);
    } catch (err) {
      const concurrent = await findBranchByName(db, body.project_id, body.name);
      if (concurrent) {
        if (
          branchMatchesCreateIntent(concurrent, body.parent_branch ?? null, body.head_commit_hash)
        ) {
          return c.json({ success: true as const, data: await withRules(db, concurrent) }, 200);
        }
        return errorResponse(
          c,
          'CONFLICT',
          `Branch ${body.name} already exists with a different parent`
        );
      }
      throw err;
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    if (err instanceof NotFoundError) return errorResponse(c, 'NOT_FOUND', message);
    if (err instanceof BranchNameError) return errorResponse(c, 'INVALID_REQUEST', message);
    if (err instanceof DraftAuthoringConflictError) return errorResponse(c, 'CONFLICT', message);
    return errorResponse(c, 'CREATE_FAILED', message);
  }
});

function branchMatchesCreateIntent(
  branch: { headCommitHash: string | null; parentBranch: string | null },
  parentBranch: string | null,
  headCommitHash?: string
): boolean {
  return (
    branch.parentBranch === parentBranch &&
    (headCommitHash === undefined || branch.headCommitHash === headCommitHash)
  );
}

// GET /v1/branches/current - Get current branch
branchRoutes.openapi(getCurrentBranchRoute, async (c) => {
  const { project_id: projectId } = c.req.valid('query');

  try {
    const db = await getDB();

    const accessResult = await assertProjectAccess(c, db, projectId);
    if (accessResult instanceof Response) return accessResult;

    let branch = await findCurrentBranch(db, projectId);

    if (!branch && !c.get('managedRepositoryDelegation')) {
      await ensureMainBranch(db, projectId);
      branch = await switchBranch(db, projectId, 'main');
    }

    if (!branch) {
      return errorResponse(c, 'NOT_FOUND', 'No current branch set');
    }

    return c.json({ success: true as const, data: await withRules(db, branch) }, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return errorResponse(c, 'GET_FAILED', message);
  }
});

// POST /v1/branches/switch - Switch current branch
branchRoutes.openapi(switchBranchRoute, async (c) => {
  const body = c.req.valid('json');

  try {
    const db = await getDB();

    const accessResult = await assertProjectAccess(c, db, body.project_id);
    if (accessResult instanceof Response) return accessResult;

    // Check if branch exists
    let branch = await findBranchByName(db, body.project_id, body.branch_name);

    if (!branch && body.branch_name === 'main') {
      branch = await ensureMainBranch(db, body.project_id);
    }

    if (!branch) {
      if (body.create_if_missing) {
        branch = await createBranchWorkspace(db, {
          projectId: body.project_id,
          name: body.branch_name,
          actor: deriveTrustedTransitionPrincipal(getRequestPrincipal(c)).actor,
          owner: workspaceOwnerFromContext(c) ?? undefined,
          parentBranch: body.parent_branch,
        });
      } else {
        return errorResponse(c, 'NOT_FOUND', `Branch ${body.branch_name} not found`);
      }
    }

    const switched = await switchBranch(db, body.project_id, body.branch_name);
    if (!switched) {
      return errorResponse(c, 'UPDATE_FAILED', 'Failed to switch branch');
    }

    return c.json({ success: true as const, data: await withRules(db, switched) }, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    if (err instanceof NotFoundError) return errorResponse(c, 'NOT_FOUND', message);
    if (err instanceof DraftAuthoringConflictError) return errorResponse(c, 'CONFLICT', message);
    return errorResponse(c, 'UPDATE_FAILED', message);
  }
});

// DELETE /v1/branches - Delete a branch
const deleteBranchRoute = createRoute({
  method: 'delete',
  path: '/v1/branches',
  tags: ['Branches'],
  summary: 'Delete branch',
  description:
    'Deletes a branch and keeps its commits. Stops for main, an open pull request, uncommitted changes in a draft, and commits that are on no other branch unless `unmerged` is true. Creating a branch with the same name and commit brings it back.',
  request: {
    body: {
      content: {
        'application/json': {
          schema: z.strictObject({
            project_id: z.string().min(1),
            name: z.string().min(1),
            /** The newest commit that the person saw, or null for an empty branch. */
            expected_head: z.string().min(1).nullable(),
            unmerged: z.boolean().optional(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description: 'What was deleted, which is enough to bring it back',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(
            z.object({
              name: z.string(),
              head_commit_hash: z.string().nullable(),
              parent_branch: z.string().nullable(),
            })
          ),
        },
      },
    },
    400: {
      description: 'Invalid request',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Branch not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    409: {
      description: 'The branch is still needed',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    500: {
      description: 'Server error',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

branchRoutes.openapi(deleteBranchRoute, async (c) => {
  const body = c.req.valid('json');
  try {
    const db = await getDB();
    const accessResult = await assertProjectAccess(c, db, body.project_id);
    if (accessResult instanceof Response) return accessResult;
    const branch = await deleteBranchSafely(db, {
      projectId: body.project_id,
      name: body.name,
      expectedHead: body.expected_head,
      unmerged: body.unmerged === true,
      owner: workspaceOwnerFromContext(c),
    });
    return c.json(
      {
        success: true as const,
        data: {
          name: branch.name,
          head_commit_hash: branch.headCommitHash,
          parent_branch: branch.parentBranch,
        },
      },
      200
    );
  } catch (err) {
    if (err instanceof BranchStaysError)
      return err.code === 'NOT_FOUND'
        ? errorResponse(c, 'NOT_FOUND', err.message)
        : c.json({ success: false as const, error: { code: err.code, message: err.message } }, 409);
    const message = err instanceof Error ? err.message : 'Unknown error';
    return errorResponse(c, 'DELETE_FAILED', message);
  }
});

// PUT /v1/branches/rules - Update a branch's rules
const updateBranchRulesRoute = createRoute({
  method: 'put',
  path: '/v1/branches/rules',
  tags: ['Branches'],
  summary: 'Update branch rules',
  description:
    'Updates the rules of an existing branch. Omitted rule kinds are left unchanged. Requires a human owner or admin of the project.',
  request: {
    body: {
      content: {
        'application/json': {
          schema: z
            .object({
              project_id: z.string().min(1),
              branch_name: z.string().min(1),
              rules: z
                .object({
                  commit: z
                    .object({
                      require_pull_request: z.boolean().optional(),
                      require_independent_review: z.boolean().optional(),
                    })
                    .strict()
                    .optional(),
                })
                .strict(),
            })
            .strict(),
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Branch with updated rules',
      content: { 'application/json': { schema: SuccessResponseSchema(BranchResponse) } },
    },
    400: {
      description: 'Invalid request',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    403: {
      description: 'Forbidden',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Branch not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    500: {
      description: 'Server error',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

// The route policy asks for the right to manage people: an editor cannot lift the rule they work under.
branchRoutes.openapi(updateBranchRulesRoute, async (c) => {
  const requestPrincipal = getRequestPrincipal(c);
  if (requestPrincipal !== undefined && requestPrincipal.subject.kind !== 'human') {
    return errorResponse(c, 'FORBIDDEN', 'Branch rules require a human principal');
  }
  const body = c.req.valid('json');

  try {
    const db = await getDB();

    const accessResult = await assertProjectAccess(c, db, body.project_id);
    if (accessResult instanceof Response) return accessResult;

    const branch = await findBranchByName(db, body.project_id, body.branch_name);
    if (!branch) {
      return errorResponse(c, 'NOT_FOUND', `Branch ${body.branch_name} not found`);
    }

    let binding = await getTransitionPolicyBinding(db, body.project_id, body.branch_name);
    if (body.rules.commit !== undefined) {
      const change = planBranchRuleChange({
        refName: body.branch_name,
        binding,
        requirePullRequest: body.rules.commit.require_pull_request,
        requireIndependentReview: body.rules.commit.require_independent_review,
      });
      if (change.action === 'refuse')
        return errorResponse(
          c,
          'INVALID_REQUEST',
          'These rules do not go together. Another reviewer needs a pull request, and a custom rule cannot ask for one.'
        );
      if (change.action === 'unbind') {
        await unbindTransitionPolicy(db, body.project_id, body.branch_name);
        binding = null;
      } else if (change.action === 'bind') {
        await bindTransitionPolicy(db, {
          projectId: body.project_id,
          refName: body.branch_name,
          uri: change.uri,
          policy: change.policy,
          actor: deriveTrustedTransitionPrincipal(requestPrincipal).actor,
        });
        // T3X's own rule for a shared main rests while only one person can edit.
        binding = await getTransitionPolicyBinding(db, body.project_id, body.branch_name);
      }
    }

    return c.json({ success: true as const, data: toApiBranch(branch, binding) }, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return errorResponse(c, 'UPDATE_FAILED', message);
  }
});
