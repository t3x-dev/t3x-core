import { type RepositorySchemaStartup, RepositorySchemaStartupSchema } from '@t3x-dev/api-client';
import { SCHEMA_DOCUMENT_HEADER, schemaDocumentRoute } from '@/domain/schemas/schemaDocumentRoute';
import { schemaDocumentAuthorization } from '@/server/browserApiProxy';

export type SchemaDocumentStartup = RepositorySchemaStartup & {
  location: string;
  requestId?: string;
};

export async function loadSchemaDocument(
  headers: Headers,
  owner: string,
  repository: string
): Promise<SchemaDocumentStartup | undefined> {
  const location = headers.get(SCHEMA_DOCUMENT_HEADER);
  if (!location) return;
  const query = location.indexOf('?');
  const route = schemaDocumentRoute(
    query < 0 ? location : location.slice(0, query),
    query < 0 ? '' : location.slice(query)
  );
  if (!route || route.owner !== owner || route.repository !== repository) return;

  const trace = process.env.VERCEL_ENV === 'preview';
  const requestId = trace ? crypto.randomUUID() : undefined;
  const started = performance.now();
  let setupMs: number | undefined;
  let upstreamHeadersMs: number | undefined;
  let status: number | undefined;
  try {
    const signal = AbortSignal.timeout(8_000);
    const authorization = await schemaDocumentAuthorization(headers, signal);
    if (authorization === undefined) return;
    const origin = process.env.T3X_API_URL || 'http://localhost:8000';
    const endpoint = new URL(
      `/api/v1/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/schema-startup`,
      origin
    );
    endpoint.searchParams.set('branch', route.branch);
    endpoint.searchParams.set('pending', 'defer');
    if (route.workspace) endpoint.searchParams.set('workspace', route.workspace);
    const upstream = performance.now();
    setupMs = upstream - started;
    const requestHeaders = new Headers();
    if (authorization) requestHeaders.set('Authorization', `Bearer ${authorization}`);
    if (requestId) {
      requestHeaders.set('x-request-id', requestId);
      requestHeaders.set('x-t3x-interaction-id', requestId);
    }
    const response = await fetch(endpoint, {
      cache: 'no-store',
      redirect: 'error',
      headers: requestHeaders,
      signal,
    });
    status = response.status;
    upstreamHeadersMs = performance.now() - upstream;
    if (!response.ok) return;
    const body = await response.json();
    if (body?.success !== true) return;
    const result = RepositorySchemaStartupSchema.safeParse(body.data);
    if (!result.success || !result.data.address.canonical_path || result.data.address.redirect)
      return;
    return { ...result.data, location, ...(requestId ? { requestId } : {}) };
  } catch {
    // Direct editing still works when upgrading Web and API separately.
    return;
  } finally {
    if (requestId) {
      console.info('cloud.web_read', {
        route: 'schema-startup',
        request_id: requestId,
        interaction_id: requestId,
        status,
        duration_ms: performance.now() - started,
        setup_ms: setupMs,
        upstream_headers_ms: upstreamHeadersMs,
      });
    }
  }
}
