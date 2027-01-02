import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { type McpOAuthConfig, mcpOAuthConfig, repositoryModeForCapabilities } from './mcp-oauth';

export const delegationModes = ['read', 'prepare', 'commit'] as const;
export type WorkMode = (typeof delegationModes)[number];
export const scopeFor = (mode: WorkMode) => `repository:${mode}`;
export const scopeAllows = (cap: WorkMode, mode: WorkMode) =>
  delegationModes.indexOf(mode) <= delegationModes.indexOf(cap);

export class AuthorizationError extends Error {
  constructor(
    readonly status: 400 | 401 | 403 | 404 | 409 | 429 | 503,
    message: string
  ) {
    super(message);
  }
}

const registration = z.object({
  client_id: z.string().min(1).max(256),
  client_name: z.string().trim().min(1).max(100),
  redirect_uris: z.array(z.string().url()).min(1),
  connection_start_uri: z.string().url().optional(),
  application_type: z.enum(['native', 'web']).optional(),
  // The operator pins a reviewed public Client ID Metadata Document in this registry.
  // Never fetch a URL supplied in an authorization request.
  cimd: z.boolean().optional(),
  token_endpoint_auth_method: z.string().optional(),
  token_endpoint_auth_methods_supported: z.array(z.string()).optional(),
});

function validDocument(client: z.infer<typeof registration>) {
  if (!client.cimd) return true;
  const url = new URL(client.client_id);
  // A client may prefer signed assertions but also support public PKCE.
  const publicClient = client.token_endpoint_auth_methods_supported
    ? client.token_endpoint_auth_methods_supported.includes('none')
    : client.token_endpoint_auth_method === 'none';
  return (
    url.protocol === 'https:' &&
    url.pathname !== '/' &&
    !url.username &&
    !url.password &&
    !client.client_id.includes('#') &&
    url.href === client.client_id &&
    publicClient &&
    client.redirect_uris.every(validRedirect)
  );
}

export function issuerConfig() {
  const config = mcpOAuthConfig();
  if (!config)
    throw new AuthorizationError(
      503,
      'Repository authorization is not configured on this deployment.'
    );
  return config;
}

function validRedirect(value: string) {
  const url = new URL(value);
  return (
    !url.username &&
    !url.password &&
    !url.hash &&
    !['code', 'state', 'error', 'iss'].some((param) => url.searchParams.has(param)) &&
    (url.protocol === 'https:' ||
      (url.protocol === 'http:' && ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname)))
  );
}

export function registeredClients() {
  try {
    const clients = z
      .array(registration)
      .parse(JSON.parse(process.env.T3X_MCP_OAUTH_CLIENTS || '[]'));
    if (
      new Set(clients.map((client) => client.client_id)).size !== clients.length ||
      clients.some((client) => !validDocument(client)) ||
      clients.some(
        ({ connection_start_uri: start }) =>
          start && (!validRedirect(start) || new URL(start).searchParams.has('preselection'))
      )
    )
      throw new Error('Invalid OAuth client registration');
    return clients.filter((client) => client.redirect_uris.some(validRedirect));
  } catch {
    throw new AuthorizationError(503, 'The deployment OAuth client registry is unavailable.');
  }
}

// RFC 8252 §7.3. Only an explicitly native registration with a portless HTTP
// loopback URI opts in. Compare the rest verbatim, before any URL normalization.
// The actual URI (including the port) stays bound to the attempt and its code.
function matchesRedirect(client: z.infer<typeof registration>, redirect: string) {
  if (client.redirect_uris.includes(redirect)) return validRedirect(redirect);
  if (client.application_type !== 'native') return false;
  const match = /^(http:\/\/(?:127\.0\.0\.1|localhost|\[::1\])):([1-9]\d{0,4})(\/[^\s?#\\]*)$/.exec(
    redirect
  );
  if (!match || Number(match[2]) > 65535) return false;
  return client.redirect_uris.includes(match[1] + match[3]);
}

export function registeredClient(clientId: string | null, redirect: string | null) {
  const client = registeredClients().find((entry) => entry.client_id === clientId);
  if (!client)
    throw new AuthorizationError(
      400,
      'This app is not registered on this T3X server. Check the MCP server URL or ask an administrator to add the app.'
    );
  if (!redirect || !matchesRedirect(client, redirect))
    throw new AuthorizationError(
      400,
      'The return address does not match this app’s registration. Check the callback host, port and path in the client settings.'
    );
  return client;
}

// Work modes are nested. Some clients request every advertised scope in one
// space-delimited parameter. This only sets a ceiling for the consent screen.
function requestedMode(scope: string | null): WorkMode {
  // Every app can renew its access, also one that does not ask for it.
  const tokens = scope?.split(' ').filter((token) => token !== 'offline_access');
  if (!tokens?.length) return 'commit';
  let ceiling: WorkMode = 'read';
  for (const token of tokens) {
    const mode = delegationModes.find((value) => scopeFor(value) === token);
    if (!mode) throw new AuthorizationError(400, 'Unsupported repository scope.');
    if (scopeAllows(mode, ceiling)) ceiling = mode;
  }
  return ceiling;
}

export function checkParameters(params: URLSearchParams) {
  const seen = new Set<string>();
  for (const [name, value] of params) {
    if (seen.has(name) || name.length > 100 || value.length > 2048)
      throw new AuthorizationError(400, 'Invalid or duplicate OAuth parameter.');
    seen.add(name);
  }
}

export function authorizationRequest(params: URLSearchParams, config: McpOAuthConfig) {
  checkParameters(params);
  const redirectUri = params.get('redirect_uri') ?? '';
  const client = registeredClient(params.get('client_id'), redirectUri);
  const challenge = params.get('code_challenge') ?? '';
  if (
    params.get('response_type') !== 'code' ||
    params.get('code_challenge_method') !== 'S256' ||
    !/^[A-Za-z0-9_-]{43}$/.test(challenge) ||
    params.get('resource') !== config.resource.href
  )
    throw new AuthorizationError(
      400,
      'A code request for this MCP resource with S256 PKCE is required.'
    );
  return {
    client,
    redirectUri,
    challenge,
    mode: requestedMode(params.get('scope')),
    state: params.get('state'),
    repository: params.get('repository'),
    branch: params.get('branch'),
    preselection: params.get('preselection'),
  };
}

export function callbackUrl(
  request: ReturnType<typeof authorizationRequest>,
  issuer: string,
  result: { code: string } | { error: string }
) {
  const url = new URL(request.redirectUri);
  for (const [key, value] of Object.entries(result)) url.searchParams.set(key, value);
  if (request.state !== null) url.searchParams.set('state', request.state);
  url.searchParams.set('iss', issuer);
  return url.href;
}

export const approvalNonce = () => randomBytes(32).toString('base64url');
export const authorizationCode = (nonce: string, secret: string) =>
  createHmac('sha256', Buffer.from(secret, 'base64url'))
    .update('mcp-code-v1:')
    .update(nonce)
    .digest('base64url');
export const digest = (value: string) => createHash('sha256').update(value).digest('base64url');
export function signConsentPreview(attempt: string, userId: string, terms: string, secret: string) {
  const signature = createHmac('sha256', Buffer.from(secret, 'base64url'))
    .update(JSON.stringify(['t3x:consent-preview:v1', attempt, userId, terms]))
    .digest('base64url');
  return terms + '.' + signature;
}

export function validConsentPreview(
  value: string,
  attempt: string,
  userId: string,
  secret: string
) {
  if (!/^[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}$/.test(value)) return false;
  return timingSafeEqual(
    Buffer.from(value),
    Buffer.from(signConsentPreview(attempt, userId, value.slice(0, 43), secret))
  );
}
// The database stores a credential sealed with both the one-time code and an issuer secret.
export const codeSecret = (code: string, secret: string) =>
  createHmac('sha256', Buffer.from(secret, 'base64url'))
    .update('authorization-code-v1:')
    .update(code)
    .digest('base64url');

export async function serviceMode(config: McpOAuthConfig): Promise<WorkMode> {
  const url = new URL('/.well-known/oauth-protected-resource/mcp', config.resource);
  try {
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(3500) });
    if (!response.ok) throw new Error();
    const data = (await response.json()) as {
      resource?: unknown;
      authorization_servers?: unknown;
      t3x_capabilities?: unknown;
    };
    if (
      data.resource !== config.resource.href ||
      !Array.isArray(data.authorization_servers) ||
      !data.authorization_servers.includes(config.issuer.origin) ||
      !Array.isArray(data.t3x_capabilities)
    )
      throw new Error();
    const mode = repositoryModeForCapabilities(data.t3x_capabilities);
    if (!mode) throw new Error();
    return mode;
  } catch {
    throw new AuthorizationError(
      503,
      'The MCP service could not confirm its available tools. Retry when the connection is ready.'
    );
  }
}
