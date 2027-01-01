/**
 * Auth Me Routes
 *
 * Endpoints for the currently authenticated user's profile.
 *
 * - GET  /v1/auth/me — Return current user info + linked accounts
 * - PATCH /v1/auth/me — Update profile (name, avatar_url)
 */

import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { CredentialContextSchema } from '@t3x-dev/api-client';
import {
  DEFAULT_OPENAI_MODEL,
  getAllModels,
  getCanonicalModelId,
  getModelInfo,
} from '@t3x-dev/core';
import {
  findAccountsByUser,
  findUserById,
  getGlobalSetting,
  listActiveSessions,
  readAgentDelegation,
  revokeSession,
  revokeUserSessions,
  setGlobalSetting,
  unlinkAccount,
  updateUser,
} from '@t3x-dev/storage';
import type { Context } from 'hono';
import { getDB } from '../lib/db';
import { createError, zodErrorHook } from '../lib/errors';
import { hasOperatorAccess } from '../lib/operator-access';
import { getRequestPrincipal } from '../lib/request-principal';
import { roomManager } from '../lib/room-manager';
import { ErrorResponseSchema, SuccessResponseSchema } from '../schemas/common';
import { ExtractionStyleSchema } from '../schemas/contracts';
import type { AppEnv } from '../types';

export const authMeRoutes = new OpenAPIHono<AppEnv>({
  defaultHook: zodErrorHook,
});

// Request identity is deliberately separate from publicly cacheable deployment capabilities.
const capabilitiesRoute = createRoute({
  method: 'get',
  path: '/v1/auth/me/capabilities',
  tags: ['Auth'],
  summary: 'Get current request administration permissions',
  responses: {
    200: {
      description: 'Current identity permissions',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(z.object({ operator: z.boolean() })),
        },
      },
    },
  },
});

authMeRoutes.openapi(capabilitiesRoute, (c) => {
  c.header('Cache-Control', 'private, no-store');
  return c.json({ success: true as const, data: { operator: hasOperatorAccess(c) } });
});

const credentialContextRoute = createRoute({
  method: 'get',
  path: '/v1/auth/me/credential',
  tags: ['Auth'],
  summary: 'Read the authenticated credential type, binding, and Transition scopes',
  responses: {
    200: {
      description: 'Credential context for the current request',
      content: { 'application/json': { schema: SuccessResponseSchema(CredentialContextSchema) } },
    },
    401: {
      description: 'Authentication required',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

authMeRoutes.openapi(credentialContextRoute, async (c) => {
  c.header('Cache-Control', 'private, no-store');
  const principal = getRequestPrincipal(c);
  const local = principal?.credential.kind === 'local_dev';
  if (!principal || (principal.ingress !== 'http' && !local)) {
    return c.json(createError('UNAUTHORIZED', 'An authenticated credential is required'), 401);
  }
  // What a connected app may do depends on the project that the request names.
  const { id, projectId } = principal.credential;
  const grant = id && projectId ? await readAgentDelegation(await getDB(), id) : null;
  return c.json(
    {
      success: true as const,
      data: {
        actor_kind: principal.actor.kind,
        credential_kind: principal.credential.kind,
        project_id: principal.credential.projectId,
        namespace_id: principal.credential.namespaceId,
        transition_scopes: [...principal.scopes],
        ...(grant && {
          commits_on_branches: grant.branchWork && !grant.branchOnly && grant.mode === 'commit',
        }),
        // On a T3X without sign-in, an app works for the one person who uses it.
        ...(local && { commits_on_branches: true }),
      },
    },
    200
  );
});

// ============================================================
// Schemas
// ============================================================

const LinkedAccountSchema = z.object({
  id: z.string(),
  provider: z.string(),
  provider_account_id: z.string(),
  created_at: z.string(),
});

const AuthMeResponse = z.object({
  id: z.string(),
  name: z.string().nullable(),
  username: z.string().nullable(),
  email: z.string().nullable(),
  avatar_url: z.string().nullable(),
  default_provider: z.string().nullable().optional(),
  default_model: z.string().nullable().optional(),
  default_extraction_style: ExtractionStyleSchema.nullable().optional(),
  linked_accounts: z.array(LinkedAccountSchema),
});

/** A web address, a small PNG, JPEG or WebP inside the text, or '' to show initials. */
const PictureSchema = z
  .string()
  .max(350_000, 'A picture can be at most 256 KB.')
  .refine(
    (value) =>
      !value || /^(https?:\/\/|data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$)/.test(value),
    'Use a PNG, JPEG or WebP picture.'
  );

const UpdateMeBody = z
  .strictObject({
    name: z.string().optional(),
    avatar_url: PictureSchema.optional(),
    default_provider: z.string().nullable().optional(),
    default_model: z.string().nullable().optional(),
    default_extraction_style: ExtractionStyleSchema.nullable().optional(),
  })
  .refine(
    (d) =>
      d.name !== undefined ||
      d.avatar_url !== undefined ||
      d.default_provider !== undefined ||
      d.default_model !== undefined ||
      d.default_extraction_style !== undefined,
    { message: 'At least one field must be provided' }
  );

const UpdateMeResponse = z.object({
  id: z.string(),
  name: z.string().nullable(),
  username: z.string().nullable(),
  email: z.string().nullable(),
  avatar_url: z.string().nullable(),
  default_provider: z.string().nullable().optional(),
  default_model: z.string().nullable().optional(),
  default_extraction_style: ExtractionStyleSchema.nullable().optional(),
});

const QuickSwitcherModelSchema = z.object({
  model: z.string(),
  visible: z.boolean(),
  available: z.boolean(),
});

const PersonalModelPreferencesSchema = z.object({
  compose_default: z.string(),
  fallback_model: z.string().nullable(),
  quick_switcher: z.array(QuickSwitcherModelSchema),
});

const UpdatePersonalModelPreferencesSchema = z.strictObject({
  compose_default: z.string(),
  fallback_model: z.string().nullable(),
  quick_switcher: z.array(z.object({ model: z.string(), visible: z.boolean() })),
});

const ProfileSettingsSchema = z.object({
  name: z.string().nullable(),
  email: z.string().nullable(),
  avatar_url: z.string().nullable(),
  timezone: z.string(),
  sessions: z.array(
    z.object({
      id: z.string(),
      auth_method: z.string(),
      user_agent: z.string().nullable(),
      current: z.boolean(),
      created_at: z.string(),
      last_seen_at: z.string(),
      expires_at: z.string(),
    })
  ),
  linked_accounts: z.array(LinkedAccountSchema),
});

const UpdateProfileSettingsSchema = z.strictObject({
  name: z.string().trim().min(1).max(200),
  avatar_url: PictureSchema.nullable().optional(),
  timezone: z.string().min(1).max(100),
});

type StoredPersonalModelPreferences = z.infer<typeof UpdatePersonalModelPreferencesSchema>;

const ORGANIZATION_MODEL_ACCESS_KEY = 'organization_model_access_v1';

function personalModelPreferencesKey(userId: string): string {
  return `personal_model_preferences_v1_${userId}`;
}

function profileTimezoneKey(userId: string): string {
  return `profile_timezone_v1_${userId}`;
}

function validTimezone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format();
    return true;
  } catch {
    return false;
  }
}

async function availableModelIds(db: Awaited<ReturnType<typeof getDB>>): Promise<Set<string>> {
  const organization = await getGlobalSetting<{ enabled_models?: string[] }>(
    db,
    ORGANIZATION_MODEL_ACCESS_KEY
  );
  return new Set(organization?.enabled_models ?? getAllModels().map((model) => model.id));
}

function defaultPersonalModelPreferences(): StoredPersonalModelPreferences {
  const models = getAllModels().map((model) => model.id);
  return {
    compose_default: DEFAULT_OPENAI_MODEL,
    fallback_model: models.find((model) => model !== DEFAULT_OPENAI_MODEL) ?? null,
    quick_switcher: models.slice(0, 4).map((model) => ({ model, visible: true })),
  };
}

function validatePersonalModelPreferences(input: StoredPersonalModelPreferences): string | null {
  const modelIds = [
    input.compose_default,
    ...(input.fallback_model ? [input.fallback_model] : []),
    ...input.quick_switcher.map((item) => item.model),
  ];
  if (
    new Set(input.quick_switcher.map((item) => item.model)).size !== input.quick_switcher.length
  ) {
    return 'Quick switcher models must be unique';
  }
  return modelIds.find((model) => !getModelInfo(model)) ? 'Unknown model in preferences' : null;
}

// ============================================================
// Helpers
// ============================================================

/** Extract the authenticated human user from the server-derived principal. */
// biome-ignore lint/suspicious/noExplicitAny: generic error handler
function getUserId(c: any): string | null {
  return getRequestPrincipal(c)?.userId ?? null;
}

// biome-ignore lint/suspicious/noExplicitAny: generic Hono context
function getCurrentSessionId(c: any): string | null {
  return getRequestPrincipal(c)?.sessionId ?? null;
}

function normalizeDefaultProvider(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = value.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeDefaultModel(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  return getCanonicalModelId(trimmed) ?? trimmed;
}

// ============================================================
// GET /v1/auth/me — Return current user + linked accounts
// ============================================================

const meRoute = createRoute({
  method: 'get',
  path: '/v1/auth/me',
  tags: ['Auth'],
  summary: 'Get current user',
  description:
    'Return the profile of the currently authenticated user, including linked OAuth accounts.',
  responses: {
    200: {
      description: 'Current user info',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(AuthMeResponse),
        },
      },
    },
    401: {
      description: 'Not authenticated',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

// @ts-expect-error - OpenAPI handler return type
authMeRoutes.openapi(meRoute, async (c) => {
  const userId = getUserId(c);
  if (!userId) {
    return c.json(createError('UNAUTHORIZED', 'Not authenticated'), 401);
  }

  const db = await getDB();
  const user = await findUserById(db, userId);
  if (!user) {
    return c.json(createError('UNAUTHORIZED', 'User not found'), 401);
  }

  const accountRows = await findAccountsByUser(db, userId);
  const linked_accounts = accountRows.map((a) => ({
    id: a.id,
    provider: a.provider,
    provider_account_id: a.provider_account_id,
    created_at: a.created_at,
  }));

  return c.json({
    success: true as const,
    data: {
      id: user.id,
      name: user.name,
      username: user.username,
      email: user.email,
      avatar_url: user.avatar_url,
      default_provider: user.default_provider ?? null,
      default_model: user.default_model ?? null,
      default_extraction_style: user.default_extraction_style ?? null,
      linked_accounts,
    },
  });
});

const unlinkAccountRoute = createRoute({
  method: 'delete',
  path: '/v1/auth/me/accounts/{id}',
  tags: ['Auth'],
  summary: 'Unlink an OAuth account',
  request: { params: z.object({ id: z.string().min(1) }) },
  responses: {
    200: {
      description: 'Account unlinked',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(z.object({ unlinked: z.literal(true) })),
        },
      },
    },
    401: {
      description: 'Not authenticated',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Account not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    409: {
      description: 'The last sign-in method cannot be unlinked',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

authMeRoutes.openapi(unlinkAccountRoute, async (c) => {
  const userId = getUserId(c);
  if (!userId) return c.json(createError('UNAUTHORIZED', 'Not authenticated'), 401);
  const result = await unlinkAccount(await getDB(), userId, c.req.valid('param').id);
  if (result === 'not_found') return c.json(createError('NOT_FOUND', 'Account not found'), 404);
  if (result === 'last_sign_in_method') {
    return c.json(createError('CONFLICT', 'The last sign-in method cannot be unlinked'), 409);
  }
  return c.json({ success: true as const, data: { unlinked: true as const } }, 200);
});

// ============================================================
// PATCH /v1/auth/me — Update profile
// ============================================================

const updateMeRoute = createRoute({
  method: 'patch',
  path: '/v1/auth/me',
  tags: ['Auth'],
  summary: 'Update current user profile',
  description: 'Update the name and/or avatar_url of the currently authenticated user.',
  request: {
    body: {
      content: {
        'application/json': {
          schema: UpdateMeBody,
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Updated user info',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(UpdateMeResponse),
        },
      },
    },
    401: {
      description: 'Not authenticated',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

// @ts-expect-error - OpenAPI handler return type
authMeRoutes.openapi(updateMeRoute, async (c) => {
  const userId = getUserId(c);
  if (!userId) {
    return c.json(createError('UNAUTHORIZED', 'Not authenticated'), 401);
  }

  const body = c.req.valid('json');
  const defaultProvider = normalizeDefaultProvider(body.default_provider);
  const defaultModel = normalizeDefaultModel(body.default_model);

  if (
    defaultProvider !== undefined &&
    defaultProvider !== null &&
    !['anthropic', 'openai', 'google'].includes(defaultProvider)
  ) {
    return c.json(
      {
        success: false as const,
        error: {
          code: 'INVALID_PROVIDER',
          message: `Unknown provider: ${body.default_provider}`,
        },
      },
      400
    );
  }

  if (defaultModel !== undefined && defaultModel !== null && !getModelInfo(defaultModel)) {
    return c.json(
      {
        success: false as const,
        error: {
          code: 'INVALID_MODEL',
          message: `Unknown model: ${body.default_model}`,
        },
      },
      400
    );
  }

  if (defaultProvider && defaultModel && getModelInfo(defaultModel)?.provider !== defaultProvider) {
    return c.json(
      {
        success: false as const,
        error: {
          code: 'MODEL_PROVIDER_MISMATCH',
          message: `Model ${defaultModel} does not match provider: ${defaultProvider}`,
        },
      },
      400
    );
  }

  const db = await getDB();
  const updated = await updateUser(db, userId, {
    name: body.name,
    avatar_url: body.avatar_url,
    default_provider: defaultProvider,
    default_model: defaultModel,
    default_extraction_style: body.default_extraction_style,
  });

  if (!updated) {
    return c.json(createError('UNAUTHORIZED', 'User not found'), 401);
  }

  return c.json({
    success: true as const,
    data: {
      id: updated.id,
      name: updated.name,
      username: updated.username,
      email: updated.email,
      avatar_url: updated.avatar_url,
      default_provider: updated.default_provider ?? null,
      default_model: updated.default_model ?? null,
      default_extraction_style: updated.default_extraction_style ?? null,
    },
  });
});

const personalModelPreferencesRoute = createRoute({
  method: 'get',
  path: '/v1/auth/me/model-preferences',
  tags: ['Auth'],
  summary: 'Get personal model preferences',
  responses: {
    200: {
      description: 'Personal model preferences',
      content: {
        'application/json': { schema: SuccessResponseSchema(PersonalModelPreferencesSchema) },
      },
    },
    401: {
      description: 'Not authenticated',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

function personalModelIdentityRequired(c: Context<AppEnv>) {
  const local = getRequestPrincipal(c)?.credential.kind === 'local_dev';
  return createError(
    'UNAUTHORIZED',
    'Personal model preferences require a signed-in account',
    local ? { reason: 'local_auth_disabled' } : undefined
  );
}

// @ts-expect-error - OpenAPI handler return type
authMeRoutes.openapi(personalModelPreferencesRoute, async (c) => {
  const userId = getUserId(c);
  if (!userId) return c.json(personalModelIdentityRequired(c), 401);
  const db = await getDB();
  const stored =
    (await getGlobalSetting<StoredPersonalModelPreferences>(
      db,
      personalModelPreferencesKey(userId)
    )) ?? defaultPersonalModelPreferences();
  const available = await availableModelIds(db);
  return c.json({
    success: true as const,
    data: {
      ...stored,
      quick_switcher: stored.quick_switcher.map((item) => ({
        ...item,
        available: available.has(item.model),
      })),
    },
  });
});

const updatePersonalModelPreferencesRoute = createRoute({
  method: 'put',
  path: '/v1/auth/me/model-preferences',
  tags: ['Auth'],
  summary: 'Update personal model preferences',
  request: {
    body: {
      content: { 'application/json': { schema: UpdatePersonalModelPreferencesSchema } },
    },
  },
  responses: {
    200: {
      description: 'Updated personal model preferences',
      content: {
        'application/json': { schema: SuccessResponseSchema(PersonalModelPreferencesSchema) },
      },
    },
    400: {
      description: 'Invalid model preferences',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    401: {
      description: 'Not authenticated',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

// @ts-expect-error - OpenAPI handler return type
authMeRoutes.openapi(updatePersonalModelPreferencesRoute, async (c) => {
  const userId = getUserId(c);
  if (!userId) return c.json(personalModelIdentityRequired(c), 401);
  const body = c.req.valid('json');
  const validationError = validatePersonalModelPreferences(body);
  if (validationError) {
    return c.json(
      {
        success: false as const,
        error: { code: 'INVALID_MODEL_PREFERENCES', message: validationError },
      },
      400
    );
  }
  const db = await getDB();
  const available = await availableModelIds(db);
  if (
    !available.has(body.compose_default) ||
    (body.fallback_model && !available.has(body.fallback_model))
  ) {
    return c.json(
      {
        success: false as const,
        error: {
          code: 'MODEL_UNAVAILABLE',
          message: 'Default and fallback models must be available',
        },
      },
      400
    );
  }
  const composeProvider = getModelInfo(body.compose_default)?.provider ?? null;
  const updatedUser = await updateUser(db, userId, {
    default_provider: composeProvider,
    default_model: body.compose_default,
  });
  if (!updatedUser) return c.json(createError('UNAUTHORIZED', 'User not found'), 401);
  await setGlobalSetting(db, personalModelPreferencesKey(userId), body);
  return c.json({
    success: true as const,
    data: {
      ...body,
      quick_switcher: body.quick_switcher.map((item) => ({
        ...item,
        available: available.has(item.model),
      })),
    },
  });
});

const profileSettingsRoute = createRoute({
  method: 'get',
  path: '/v1/auth/me/profile-settings',
  tags: ['Auth'],
  summary: 'Get personal profile settings and active sessions',
  responses: {
    200: {
      description: 'Personal profile settings',
      content: { 'application/json': { schema: SuccessResponseSchema(ProfileSettingsSchema) } },
    },
    401: {
      description: 'Not authenticated',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

// @ts-expect-error - OpenAPI handler return type
authMeRoutes.openapi(profileSettingsRoute, async (c) => {
  const userId = getUserId(c);
  if (!userId) return c.json(createError('UNAUTHORIZED', 'Not authenticated'), 401);
  const db = await getDB();
  const user = await findUserById(db, userId);
  if (!user) return c.json(createError('UNAUTHORIZED', 'User not found'), 401);
  const storedProfile = await getGlobalSetting<{ timezone?: string }>(
    db,
    profileTimezoneKey(userId)
  );
  const timezone =
    storedProfile?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC';
  const currentSessionId = getCurrentSessionId(c);
  const sessions = (await listActiveSessions(db, userId)).map((session) => ({
    id: session.id,
    auth_method: session.auth_method,
    user_agent: session.user_agent,
    current: session.id === currentSessionId,
    created_at: session.created_at,
    last_seen_at: session.last_seen_at,
    expires_at: session.expires_at,
  }));
  const linkedAccounts = await findAccountsByUser(db, userId);
  return c.json({
    success: true as const,
    data: {
      name: user.name,
      email: user.email,
      avatar_url: user.avatar_url,
      timezone,
      sessions,
      linked_accounts: linkedAccounts.map((account) => ({
        id: account.id,
        provider: account.provider,
        provider_account_id: account.provider_account_id,
        created_at: account.created_at,
      })),
    },
  });
});

const updateProfileSettingsRoute = createRoute({
  method: 'patch',
  path: '/v1/auth/me/profile-settings',
  tags: ['Auth'],
  summary: 'Update personal profile settings',
  request: {
    body: { content: { 'application/json': { schema: UpdateProfileSettingsSchema } } },
  },
  responses: {
    200: {
      description: 'Updated profile settings',
      content: { 'application/json': { schema: SuccessResponseSchema(ProfileSettingsSchema) } },
    },
    400: {
      description: 'Invalid profile settings',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    401: {
      description: 'Not authenticated',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

// @ts-expect-error - OpenAPI handler return type
authMeRoutes.openapi(updateProfileSettingsRoute, async (c) => {
  const userId = getUserId(c);
  if (!userId) return c.json(createError('UNAUTHORIZED', 'Not authenticated'), 401);
  const body = c.req.valid('json');
  if (!validTimezone(body.timezone)) {
    return c.json(createError('INVALID_REQUEST', `Unknown time zone: ${body.timezone}`), 400);
  }
  const db = await getDB();
  const updated = await updateUser(db, userId, {
    name: body.name,
    // Null leaves the picture as it is; an empty one shows initials.
    avatar_url: body.avatar_url ?? undefined,
  });
  if (!updated) return c.json(createError('UNAUTHORIZED', 'User not found'), 401);
  await setGlobalSetting(db, profileTimezoneKey(userId), { timezone: body.timezone });
  const currentSessionId = getCurrentSessionId(c);
  const sessions = (await listActiveSessions(db, userId)).map((session) => ({
    id: session.id,
    auth_method: session.auth_method,
    user_agent: session.user_agent,
    current: session.id === currentSessionId,
    created_at: session.created_at,
    last_seen_at: session.last_seen_at,
    expires_at: session.expires_at,
  }));
  const linkedAccounts = await findAccountsByUser(db, userId);
  return c.json({
    success: true as const,
    data: {
      name: updated.name,
      email: updated.email,
      avatar_url: updated.avatar_url,
      timezone: body.timezone,
      sessions,
      linked_accounts: linkedAccounts.map((account) => ({
        id: account.id,
        provider: account.provider,
        provider_account_id: account.provider_account_id,
        created_at: account.created_at,
      })),
    },
  });
});

const revokeProfileSessionRoute = createRoute({
  method: 'delete',
  path: '/v1/auth/me/profile-settings/sessions/{id}',
  tags: ['Auth'],
  summary: 'Sign out an active session',
  request: { params: z.object({ id: z.string() }) },
  responses: {
    200: {
      description: 'Session revoked',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(z.object({ revoked: z.literal(true) })),
        },
      },
    },
    400: {
      description: 'Current session cannot be revoked here',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Session not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

// @ts-expect-error - OpenAPI handler return type
authMeRoutes.openapi(revokeProfileSessionRoute, async (c) => {
  const userId = getUserId(c);
  if (!userId) return c.json(createError('UNAUTHORIZED', 'Not authenticated'), 401);
  const sessionId = c.req.valid('param').id;
  if (sessionId === getCurrentSessionId(c)) {
    return c.json(createError('INVALID_REQUEST', 'Use sign out to end the current session'), 400);
  }
  const db = await getDB();
  const session = await revokeSession(db, sessionId, userId);
  if (!session) return c.json(createError('NOT_FOUND', 'Session not found'), 404);
  roomManager.disconnectSession(sessionId);
  return c.json({ success: true as const, data: { revoked: true as const } });
});

const revokeOtherProfileSessionsRoute = createRoute({
  method: 'delete',
  path: '/v1/auth/me/profile-settings/sessions',
  tags: ['Auth'],
  summary: 'Sign out everywhere except the current browser',
  responses: {
    200: {
      description: 'Every other session revoked',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(z.object({ revoked: z.number().int().nonnegative() })),
        },
      },
    },
    400: {
      description: 'The current credential is not a browser Session',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    401: {
      description: 'Not authenticated',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

authMeRoutes.openapi(revokeOtherProfileSessionsRoute, async (c) => {
  const userId = getUserId(c);
  if (!userId) return c.json(createError('UNAUTHORIZED', 'Not authenticated'), 401);
  const keepSessionId = getCurrentSessionId(c);
  if (!keepSessionId) {
    return c.json(createError('INVALID_REQUEST', 'A browser Session is required'), 400);
  }
  const revoked = await revokeUserSessions(await getDB(), userId, { keepSessionId });
  for (const id of revoked) roomManager.disconnectSession(id);
  return c.json({ success: true as const, data: { revoked: revoked.length } }, 200);
});
