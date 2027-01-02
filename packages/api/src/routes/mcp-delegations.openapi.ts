import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  type AnyDB,
  appsMayMerge,
  createMcpPreselection,
  findApiKeyByValue,
  findBranchByName,
  findCurrentBranch,
  McpPreselectionLimitError,
  readAgentDelegation,
  readMcpPreselectionStatus,
  recordMcpExchangeOutcome,
  redeemMcpAuthorizationCode,
  renewAgentDelegation,
  setAppsMayMerge,
} from '@t3x-dev/storage';
import type { Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { getDB } from '../lib/db';
import {
  AuthorizationError,
  checkParameters,
  codeSecret,
  delegationModes,
  digest,
  issuerConfig,
  registeredClient,
  registeredClients,
  scopeFor,
} from '../lib/mcp-authorization';
import {
  disconnectApp,
  listConnectedApps,
  showAllProjectConnections,
} from '../lib/mcp-connections';
import { decideMcpConsent, previewMcpConsent } from '../lib/mcp-consent';
import { canDelegate, delegationDays, repositoryChoices } from '../lib/mcp-consent-preview';
import {
  type McpOAuthConfig,
  openMcpAccessToken,
  openMcpRenewalToken,
  sealMcpAccessToken,
  sealMcpRenewalToken,
} from '../lib/mcp-oauth';
import {
  assertCanDelegate,
  listRepositoryAgentDelegations,
  MANAGE_APPS,
  type RepositoryAgentGrant,
  RepositoryDelegationError,
  repairRepositoryAgentDelegation,
  revokeRepositoryAgentDelegation,
  updateRepositoryAgentDelegation,
} from '../lib/repository-agent-delegation';
import { getRequestPrincipal } from '../lib/request-principal';

export const mcpDelegationRoutes = new OpenAPIHono();
const routes = mcpDelegationRoutes;
const base = '/v1/mcp-delegations';
const consent = base + '/consent';
const publicBase = '/mcp-oauth';
const id = z.string().min(1).max(255);
const registeredClientId = z.string().min(1).max(256);
const updateSchema = z.object({
  projectId: id,
  id,
  branch: id.nullable(),
  mode: z.enum(delegationModes),
  schemaWrite: z.boolean(),
  days: delegationDays,
});

const grantSchema = z.object({
  id,
  clientName: z.string(),
  mode: z.enum(delegationModes),
  schemaWrite: z.boolean(),
  branch: z.string().nullable(),
  expiresAt: z.string().nullable(),
  revoked: z.boolean(),
  needsPolicy: z.boolean().optional(),
  legacy: z.boolean(),
});
const repositorySchema = z.object({
  id,
  name: z.string(),
  /** This person can read it but not edit it, so an app can only read it for them. */
  readOnly: z.literal(true).optional(),
});
const consentResponse = z.object({
  clientName: z.string(),
  repositories: z.array(repositorySchema),
  repositoryLocked: z.boolean(),
  scope: z.enum(delegationModes),
  status: z.enum([
    'pending',
    'approved',
    'cancelled',
    'expired',
    'token_issued',
    'spent_without_token',
    'code_expired',
    'closed',
  ]),
  account: z.object({ id, name: z.string() }),
  priorGrant: z.object({ id, clientName: z.string(), wider: z.boolean() }).nullable(),
  severalAllowed: z.boolean(),
  several: z
    .object({ all: z.boolean(), projects: z.array(repositorySchema), detail: z.string() })
    .nullable(),
  mode: z.enum(delegationModes),
  schemaWrite: z.boolean(),
  days: delegationDays,
  branchOnly: z.boolean(),
  previewVersion: z.string().nullable(),
  preselections: z.array(z.object({ id, projectId: id, repository: z.string(), branch: id })),
  selected: repositorySchema
    .extend({
      branch: z.string(),
      outcome: z.string(),
      detail: z.string(),
      readinessDetail: z.string().optional(),
    })
    .nullable(),
});
const success = (schema: z.ZodType) => ({
  200: { description: 'Result', content: { 'application/json': { schema } } },
});
const failures = {
  400: { description: 'Invalid request' },
  401: { description: 'Authentication required' },
  403: { description: 'Insufficient authority' },
  404: { description: 'Not available' },
  409: { description: 'Selection or grant changed' },
  429: { description: 'Too many authorization attempts or saved selections' },
  503: { description: 'Service unavailable' },
};
const previewConsent = createRoute({
  method: 'get',
  path: '/v1/mcp-delegations/consent',
  tags: ['MCP authorization'],
  summary: 'Preview consent for a registered MCP client',
  responses: { ...success(consentResponse), ...failures },
});
const decideConsent = createRoute({
  method: 'post',
  path: '/v1/mcp-delegations/consent',
  tags: ['MCP authorization'],
  summary: 'Approve or cancel a repository delegation',
  responses: { ...success(z.object({ redirectTo: z.string() })), ...failures },
});
const listChoices = createRoute({
  method: 'get',
  path: '/v1/mcp-delegations/preselections',
  tags: ['MCP authorization'],
  summary: 'Choose a registered Agent and delegable repository',
  responses: {
    ...success(
      z.object({
        resourceUrl: z.string().url(),
        clients: z.array(
          z.object({
            id: registeredClientId,
            name: z.string(),
            cimd: z.boolean().optional(),
            nativeLoopback: z.boolean().optional(),
          })
        ),
        repositories: z.array(repositorySchema),
      })
    ),
    ...failures,
  },
});
const saveSelection = createRoute({
  method: 'post',
  path: '/v1/mcp-delegations/preselections',
  tags: ['MCP authorization'],
  summary: 'Save a short-lived Web preselection for one client authorization',
  responses: {
    ...success(
      z.object({
        id,
        expiresAt: z.string(),
        launchUrl: z.string().nullable(),
        resourceUrl: z.string(),
      })
    ),
    ...failures,
  },
});
const selectionStatus = createRoute({
  method: 'get',
  path: '/v1/mcp-delegations/preselections/{id}',
  tags: ['MCP authorization'],
  summary: 'Read the status of one saved selection for its owner',
  request: { params: z.object({ id }) },
  responses: {
    ...success(z.object({ status: z.enum(['pending', 'used', 'expired']) })),
    ...failures,
  },
});
const listGrants = createRoute({
  method: 'get',
  path: '/v1/mcp-delegations',
  tags: ['MCP authorization'],
  summary: 'List repository Agent delegations',
  responses: {
    ...success(z.object({ grants: z.array(grantSchema), appsMayMerge: z.boolean() })),
    ...failures,
  },
});
const revokeGrant = createRoute({
  method: 'delete',
  path: '/v1/mcp-delegations',
  tags: ['MCP authorization'],
  summary: 'Revoke a repository delegation',
  responses: { ...success(z.object({ revoked: z.boolean() })), ...failures },
});
const editGrant = createRoute({
  method: 'patch',
  path: '/v1/mcp-delegations',
  tags: ['MCP authorization'],
  summary: 'Update or complete an existing repository delegation',
  responses: { ...success(z.object({ grant: grantSchema })), ...failures },
});
const letAppsMerge = createRoute({
  method: 'put',
  path: '/v1/mcp-delegations/approval',
  tags: ['MCP authorization'],
  summary: 'Choose whether AI apps may merge in one repository',
  responses: { ...success(z.object({ appsMayMerge: z.boolean() })), ...failures },
});
const connectedAppSchema = z.object({
  id,
  clientId: registeredClientId,
  clientName: z.string(),
  mode: z.enum(delegationModes),
  schemaWrite: z.boolean(),
  allProjects: z.boolean(),
  writableBranch: z.string().nullable(),
  projects: z.array(repositorySchema),
  expiresAt: z.string().nullable(),
});
const listApps = createRoute({
  method: 'get',
  path: '/v1/mcp-delegations/connections',
  tags: ['MCP authorization'],
  summary: 'List the apps this person has connected',
  responses: { ...success(z.object({ apps: z.array(connectedAppSchema) })), ...failures },
});
const disconnect = createRoute({
  method: 'delete',
  path: '/v1/mcp-delegations/connections',
  tags: ['MCP authorization'],
  summary: 'Disconnect one app from every project it reaches',
  responses: { ...success(z.object({ disconnected: z.boolean() })), ...failures },
});
const issuerMetadata = createRoute({
  method: 'get',
  path: '/mcp-oauth/metadata',
  tags: ['MCP authorization'],
  summary: 'Discover the MCP authorization server',
  responses: { ...success(z.record(z.string(), z.unknown())), ...failures },
});
const exchangeCode = createRoute({
  method: 'post',
  path: '/mcp-oauth/token',
  tags: ['MCP authorization'],
  summary: 'Exchange a single-use authorization code with S256 PKCE, or renew access',
  responses: {
    ...success(
      z.object({
        access_token: z.string(),
        refresh_token: z.string(),
        token_type: z.string(),
        expires_in: z.number(),
        scope: z.string(),
      })
    ),
    ...failures,
  },
});

const invalid = (message: string) => new AuthorizationError(400, message);

for (const path of [
  base,
  consent,
  base + '/approval',
  base + '/connections',
  base + '/preselections',
  base + '/preselections/*',
  publicBase + '/*',
])
  routes.use(path, async (c, next) => {
    c.header('Cache-Control', 'no-store');
    c.header('Referrer-Policy', 'no-referrer');
    await next();
  });
routes.use(
  publicBase + '/token',
  bodyLimit({ maxSize: 8192, onError: (c) => c.json({ error: 'invalid_request' }, 413) })
);
routes.onError((err, c) => {
  if (err instanceof McpPreselectionLimitError)
    return c.json(
      { error: 'Too many pending selections. Use an existing selection or wait for expiry.' },
      429
    );
  if (err instanceof AuthorizationError || err instanceof RepositoryDelegationError)
    return c.json({ error: err.message }, err.status);
  if (err instanceof z.ZodError || err instanceof SyntaxError)
    return c.json({ error: 'Invalid request.' }, 400);
  return c.json({ error: 'Repository authorization is temporarily unavailable.' }, 503);
});

function sessionUser(c: Context) {
  const p = getRequestPrincipal(c);
  if (p?.subject.kind !== 'human' || p.credential.kind !== 'session' || !p.userId)
    throw new AuthorizationError(401, 'Sign in to T3X to manage repository access.');
  return p.userId;
}

function presentGrant(grant: RepositoryAgentGrant) {
  return {
    id: grant.id,
    clientName: grant.agentName,
    mode: grant.mode,
    schemaWrite: grant.schemaWrite,
    branch: grant.branchOnly ? grant.branch : null,
    expiresAt: grant.expiresAt,
    revoked: Boolean(grant.revokedAt),
    needsPolicy: grant.needsPolicy,
    legacy: grant.legacy,
  };
}

routes.openapi(previewConsent, async (c) =>
  c.json(await previewMcpConsent(c, await getDB(), sessionUser(c)))
);
routes.openapi(decideConsent, async (c) =>
  c.json(await decideMcpConsent(c, await getDB(), sessionUser(c)))
);

routes.openapi(listChoices, async (c) => {
  sessionUser(c);
  const { resource } = issuerConfig();
  const clients = registeredClients().map((entry) => ({
    id: entry.client_id,
    name: entry.client_name,
    ...(entry.cimd && { cimd: true }),
    ...(entry.cimd &&
      entry.application_type === 'native' &&
      entry.redirect_uris.includes('http://127.0.0.1/callback') && { nativeLoopback: true }),
  }));
  return c.json({
    resourceUrl: resource.href,
    clients,
    repositories: await repositoryChoices(c, await getDB()),
  });
});

routes.openapi(saveSelection, async (c) => {
  const userId = sessionUser(c);
  const { resource } = issuerConfig();
  const input = z
    .object({ projectId: id, clientId: registeredClientId, branch: z.string().max(255).optional() })
    .parse(await c.req.json());
  const client = registeredClients().find((entry) => entry.client_id === input.clientId);
  if (!client) throw invalid('Unknown registered Agent.');
  const db = await getDB();
  const saved = await db.transaction(async (tx) => {
    await canDelegate(tx, userId, input.projectId);
    const branch = input.branch || (await findCurrentBranch(tx, input.projectId))?.name || 'main';
    if (!(await findBranchByName(tx, input.projectId, branch)))
      throw new AuthorizationError(404, 'Branch not found.');
    return createMcpPreselection(tx, { ...input, userId, branch });
  });
  const launch = client.connection_start_uri ? new URL(client.connection_start_uri) : null;
  launch?.searchParams.set('preselection', saved.id);
  return c.json({
    id: saved.id,
    expiresAt: saved.expiresAt.toISOString(),
    launchUrl: launch?.href ?? null,
    resourceUrl: resource.href,
  });
});

routes.openapi(selectionStatus, async (c) => {
  const userId = sessionUser(c);
  const db = await getDB();
  const item = await readMcpPreselectionStatus(db, c.req.valid('param').id, userId);
  if (!item) throw new AuthorizationError(404, 'Saved selection unavailable.');
  await canDelegate(db, userId, item.projectId);
  return c.json({ status: item.status });
});

routes.openapi(listGrants, async (c) => {
  const userId = sessionUser(c);
  const projectId = id.parse(c.req.query('projectId'));
  const branch = id.optional().parse(c.req.query('branch'));
  const db = await getDB();
  await showAllProjectConnections(db, userId, projectId);
  const grants = await listRepositoryAgentDelegations(db, { userId, projectId, branch });
  return c.json({
    grants: grants.map(presentGrant),
    appsMayMerge: (await appsMayMerge(db, projectId)).allowed,
  });
});
routes.openapi(letAppsMerge, async (c) => {
  const userId = sessionUser(c);
  const input = z
    .object({
      projectId: id,
      allowed: z.boolean(),
      // For automation with its own API key. The page does not offer it. It is a setting of the whole
      // project: apps connected before branch work may then commit straight to main as well.
      straightToMain: z.boolean().optional(),
    })
    .parse(await c.req.json());
  const db = await getDB();
  await assertCanDelegate(db, { userId, projectId: input.projectId }, MANAGE_APPS);
  await setAppsMayMerge(db, input.projectId, input.allowed, input);
  return c.json({ appsMayMerge: input.allowed });
});
routes.openapi(revokeGrant, async (c) => {
  const userId = sessionUser(c);
  const input = z.object({ id, projectId: id }).parse(await c.req.json());
  await revokeRepositoryAgentDelegation(await getDB(), { userId, ...input });
  return c.json({ revoked: true });
});
routes.openapi(editGrant, async (c) => {
  const userId = sessionUser(c);
  const body = await c.req.json();
  if (body?.repair === true) {
    const input = z.object({ projectId: id, id, branch: id }).parse(body);
    const repaired = await repairRepositoryAgentDelegation(await getDB(), { userId, ...input });
    return c.json({ grant: presentGrant(repaired) });
  }
  const { id: grantId, projectId, branch, mode, schemaWrite, days } = updateSchema.parse(body);
  const db = await getDB();
  const existing = (await listRepositoryAgentDelegations(db, { projectId, userId })).find(
    (g) => g.id === grantId
  );
  if (!existing) throw new AuthorizationError(404, 'Delegation not found.');
  const updated = await updateRepositoryAgentDelegation(db, {
    userId,
    id: grantId,
    projectId,
    options: {
      branch: branch ?? existing.branch,
      branchOnly: branch !== null,
      mode,
      schemaWrite,
      days,
    },
  });
  return c.json({ grant: presentGrant(updated) });
});

routes.openapi(listApps, async (c) => {
  const apps = await listConnectedApps(await getDB(), sessionUser(c));
  return c.json({
    apps: apps.map((app) => ({
      id: app.id,
      clientId: app.clientId,
      clientName: app.agentName,
      mode: app.mode,
      schemaWrite: app.mode !== 'read' && app.schemaWrite,
      allProjects: app.allProjects,
      writableBranch: app.mode !== 'read' && app.branchOnly ? app.branch : null,
      projects: app.allProjects ? [] : app.projects,
      expiresAt: app.expiresAt?.toISOString() ?? null,
    })),
  });
});
routes.openapi(disconnect, async (c) => {
  const userId = sessionUser(c);
  const input = z.object({ id }).parse(await c.req.json());
  await disconnectApp(await getDB(), userId, input.id);
  return c.json({ disconnected: true });
});

routes.openapi(issuerMetadata, (c) => {
  const { issuer } = issuerConfig();
  return c.json({
    issuer: issuer.origin,
    authorization_endpoint: new URL('/settings/agent-access/authorize', issuer).href,
    token_endpoint: new URL('/api/mcp-oauth/token', issuer).href,
    grant_types_supported: ['authorization_code', 'refresh_token'],
    response_types_supported: ['code'],
    token_endpoint_auth_methods_supported: ['none'],
    code_challenge_methods_supported: ['S256'],
    scopes_supported: [...delegationModes.map(scopeFor), 'offline_access'],
    authorization_response_iss_parameter_supported: true,
    ...(registeredClients().some((client) => client.cimd) && {
      client_id_metadata_document_supported: true,
    }),
  });
});
/**
 * T3X checks the access at every request, so disconnecting stops a token at once. Not every app can
 * renew. This time lets such an app work as long as before, and the person approves again after it.
 */
const ACCESS_TOKEN_TIME = 30 * 86_400_000;

/** Tokens for one connection, both limited to the time that the person chose. */
async function issueTokens(
  db: AnyDB,
  config: McpOAuthConfig,
  apiKey: string,
  clientId: string,
  renewal = 0
) {
  const key = await findApiKeyByValue(db, apiKey);
  const grant = key && (await readAgentDelegation(db, key.id, true));
  if (!key?.expires_at || !grant || grant.clientId !== clientId) return null;
  const end = Date.parse(key.expires_at);
  if (end <= Date.now()) return null;
  const expiresAt = Math.min(end, Date.now() + ACCESS_TOKEN_TIME);
  const claims = { audience: config.resource.href, apiKey };
  return {
    keyId: key.id,
    tokens: {
      access_token: sealMcpAccessToken({ ...claims, expiresAt }, config.secret),
      refresh_token: sealMcpRenewalToken(
        { ...claims, expiresAt: end, clientId, renewal },
        config.secret
      ),
      token_type: 'Bearer',
      expires_in: Math.max(0, Math.floor((expiresAt - Date.now()) / 1000)),
      scope: scopeFor(grant.mode),
    },
  };
}

async function renewAccess(config: McpOAuthConfig, form: URLSearchParams) {
  const claims = openMcpRenewalToken(
    form.get('refresh_token') ?? '',
    config.resource.href,
    config.secret
  );
  // The app may name the resource again. It cannot get a token for another one.
  const resource = form.get('resource');
  if (!claims || (resource !== null && resource !== config.resource.href)) return null;
  // The client is public, so the token itself is its proof. It was made for this client.
  if (claims.clientId !== form.get('client_id')) return null;
  if (!registeredClients().some((client) => client.client_id === claims.clientId)) return null;
  const db = await getDB();
  const key = await findApiKeyByValue(db, claims.apiKey);
  // Outside a transaction: a token that was used twice must also stay refused.
  const renewal = key && (await renewAgentDelegation(db, key.id, claims.renewal));
  if (renewal === null) return null;
  return (await issueTokens(db, config, claims.apiKey, claims.clientId, renewal))?.tokens ?? null;
}

routes.openapi(exchangeCode, async (c) => {
  const config = issuerConfig();
  if (c.req.header('content-type')?.split(';')[0]?.trim() !== 'application/x-www-form-urlencoded')
    return c.json({ error: 'invalid_request' }, 400);
  const form = new URLSearchParams(await c.req.text());
  checkParameters(form);
  if (form.get('grant_type') === 'refresh_token') {
    const renewed = await renewAccess(config, form);
    return renewed ? c.json(renewed) : c.json({ error: 'invalid_grant' }, 400);
  }
  if (form.get('grant_type') !== 'authorization_code')
    return c.json({ error: 'unsupported_grant_type' }, 400);
  const clientId = form.get('client_id');
  const redirectUri = form.get('redirect_uri');
  if (!clientId || !redirectUri) return c.json({ error: 'invalid_client' }, 400);
  try {
    registeredClient(clientId, redirectUri);
  } catch (error) {
    if (error instanceof AuthorizationError && error.status === 503)
      return c.json({ error: 'temporarily_unavailable' }, 503);
    return c.json({ error: 'invalid_client' }, 400);
  }
  const code = form.get('code') ?? '';
  const verifier = form.get('code_verifier') ?? '';
  if (
    !/^[A-Za-z0-9_-]{43}$/.test(code) ||
    !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) ||
    form.get('resource') !== config.resource.href
  )
    return c.json({ error: 'invalid_grant' }, 400);
  const db = await getDB();
  const result = await db.transaction(async (tx) => {
    const receipt = await redeemMcpAuthorizationCode(tx, {
      clientId,
      redirectUri,
      resource: config.resource.href,
      codeHash: digest(code),
      challenge: digest(verifier),
    });
    if (!receipt) return null;
    const key = openMcpAccessToken(
      receipt.encryptedCredential,
      't3x:authorization-code',
      codeSecret(code, config.secret)
    );
    const issued = key && (await issueTokens(tx, config, key, clientId));
    if (!issued || issued.keyId !== receipt.grantId) {
      await recordMcpExchangeOutcome(tx, receipt.requestHash, 'spent_without_token');
      return null;
    }
    await recordMcpExchangeOutcome(tx, receipt.requestHash, 'token_issued');
    return issued.tokens;
  });
  return result ? c.json(result) : c.json({ error: 'invalid_grant' }, 400);
});
