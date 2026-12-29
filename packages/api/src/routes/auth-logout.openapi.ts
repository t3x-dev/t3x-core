/**
 * Sign out of the current browser Session. Every deployment uses this, however people sign in.
 *
 * - POST /v1/auth/logout — Revoke the current browser Session
 */

import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { revokeSession } from '@t3x-dev/storage';
import { getDB } from '../lib/db';
import { createError, errorResponse, zodErrorHook } from '../lib/errors';
import { getRequestPrincipal } from '../lib/request-principal';
import { roomManager } from '../lib/room-manager';
import { pinoLogger } from '../middleware/logger';
import { ErrorResponseSchema, SuccessResponseSchema } from '../schemas/common';
import type { AppEnv } from '../types';

export const authLogoutRoutes = new OpenAPIHono<AppEnv>({
  defaultHook: zodErrorHook,
});

const logoutRoute = createRoute({
  method: 'post',
  path: '/v1/auth/logout',
  tags: ['Auth'],
  summary: 'Log out the current browser session',
  responses: {
    200: {
      description: 'Session revoked',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(z.object({ logged_out: z.literal(true) })),
        },
      },
    },
    400: {
      description: 'The current credential is not a browser Session',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    401: {
      description: 'The Session is missing, expired, or revoked',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    500: {
      description: 'Logout failed',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

authLogoutRoutes.openapi(logoutRoute, async (c) => {
  const principal = getRequestPrincipal(c);
  if (
    principal?.credential.kind !== 'session' ||
    principal.sessionId === null ||
    principal.userId === null
  ) {
    return c.json(createError('INVALID_REQUEST', 'A browser Session is required'), 400);
  }

  try {
    const db = await getDB();
    await revokeSession(db, principal.sessionId, principal.userId);
    roomManager.disconnectSession(principal.sessionId);
    return c.json({ success: true as const, data: { logged_out: true as const } });
  } catch (err) {
    pinoLogger.error({ err }, 'error in logout');
    return errorResponse(c, 'INTERNAL_ERROR', 'Logout failed');
  }
});
