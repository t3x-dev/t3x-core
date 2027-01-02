/**
 * YOps Validate Route with OpenAPI
 *
 * Stateless dry-run endpoint for validating YOps operations.
 * Applies the given YOps to the provided trees/relations in-memory
 * without persisting anything to the database.
 *
 * Endpoints:
 * - POST /v1/yops/validate - Validate YOps (dry-run)
 */

/** biome-ignore-all lint/suspicious/noExplicitAny: validation route adapts permissive request payloads pending stricter tree DTOs */

import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  applyNativeYOps,
  isYOpsStep,
  type NativeYOp,
  NativeYOpSchema,
  type NativeYValue,
  type TreeNode,
  tidyYOpsStep,
  treesToYValue,
  yvalueToTrees,
} from '@t3x-dev/core';
import { zodErrorHook } from '../lib/errors';

// ============================================================
// Schemas
// ============================================================

const TreeNodeSchema = z.object({
  key: z.string(),
  slots: z.record(z.string(), z.any()).default({}),
  children: z.array(z.any()).default([]),
  source: z.record(z.string(), z.any()).optional(),
});

const ValidateRequestSchema = z.strictObject({
  trees: z.array(TreeNodeSchema).min(1).max(500),
  relations: z
    .array(
      z.object({
        from: z.string(),
        to: z.string(),
        type: z.string(),
      })
    )
    .default([])
    .pipe(z.array(z.any()).max(2000)),
  yops: z.array(z.record(z.string(), z.any())).min(1).max(5000),
});

const ValidateResponseSchema = z.object({
  success: z.literal(true),
  data: z.object({
    ok: z.boolean(),
    applied: z.number(),
    preview: z
      .object({
        trees: z.array(z.any()),
        relations: z.array(z.any()),
      })
      .optional(),
    error: z
      .object({
        op_index: z.number(),
        code: z.string(),
        message: z.string(),
      })
      .optional(),
  }),
});

// ============================================================
// Route Definition
// ============================================================

const validateRoute = createRoute({
  method: 'post',
  path: '/v1/yops/validate',
  tags: ['YOps'],
  operationId: 'validateYOps',
  summary: 'Validate YOps (dry-run)',
  description:
    'Applies YOps to the provided trees/relations in-memory without persisting. ' +
    'Returns a preview of the result or the first error encountered.\n\n' +
    'Use this to test YOps before proposing a structured_yops Transition. ' +
    'YOps has five words: set, add, remove, rename and move. ' +
    'Send the current repository trees and the YOps you want to propose. ' +
    'If `ok: true`, the preview shows the resulting trees. ' +
    'If `ok: false`, `error.op_index` tells you which operation failed and `error.code` tells you why ' +
    '(NOT_FOUND, ALREADY_EXISTS, INVALID_PLACE, etc.).',
  request: {
    body: {
      content: {
        'application/json': {
          schema: ValidateRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Validation result',
      content: {
        'application/json': {
          schema: ValidateResponseSchema,
        },
      },
    },
  },
});

// ============================================================
// Router + Handler
// ============================================================

export const yopsValidateRoutes = new OpenAPIHono({
  defaultHook: zodErrorHook,
});

type Failure = { code: string; message: string };

const isMapping = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** The value at a path of names, or nothing when it is not there. */
function valueAt(document: NativeYValue, path: string): unknown {
  return path
    .split('/')
    .filter(Boolean)
    .reduce<unknown>(
      (value, name) => (isMapping(value) && Object.hasOwn(value, name) ? value[name] : undefined),
      document
    );
}

/** An older `set` made the sections on the way by itself, which hides a mistake in the path. */
function missingParent(document: NativeYValue, operation: NativeYOp): Failure | null {
  if (isYOpsStep(operation) || !('set' in operation)) return null;
  const parent = operation.set.path.split('/').filter(Boolean).slice(0, -1).join('/');
  return !parent || valueAt(document, parent) !== undefined
    ? null
    : { code: 'PATH_NOT_FOUND', message: `Parent path "${parent}" does not exist` };
}

// @ts-expect-error - OpenAPI handler return type
yopsValidateRoutes.openapi(validateRoute, async (c) => {
  const { trees, relations, yops } = c.req.valid('json');
  const before = treesToYValue(trees as TreeNode[]);
  let document = before;

  for (const [index, given] of yops.entries()) {
    const parsed = NativeYOpSchema.safeParse(isYOpsStep(given) ? tidyYOpsStep(given) : given);
    const operation = parsed.success ? parsed.data : null;
    const done = operation && applyNativeYOps(document, [operation]);
    const failure: Failure | null = !operation
      ? { code: 'INVALID_OP', message: parsed.error?.issues[0]?.message ?? 'Invalid operation' }
      : (missingParent(document, operation) ??
        (done?.ok
          ? null
          : {
              code: done?.error?.code ?? 'UNKNOWN',
              message: done?.error?.message ?? 'Unknown error',
            }));
    if (failure || !done)
      return c.json({
        success: true as const,
        data: { ok: false, applied: index, error: { op_index: index, ...failure! } },
      });
    document = done.doc;
  }

  // A relation goes with the entry that it connects.
  const gone = (path: string) =>
    valueAt(before, path) !== undefined && valueAt(document, path) === undefined;
  return c.json({
    success: true as const,
    data: {
      ok: true,
      applied: yops.length,
      preview: {
        trees: yvalueToTrees(document),
        relations: relations.filter(({ from, to }) => !gone(from) && !gone(to)),
      },
    },
  });
});
