import { repositoryBranchRoute } from '@/domain/project/repoPath';

export const SCHEMA_DOCUMENT_HEADER = 'x-t3x-schema-document';

export function schemaDocumentRoute(pathname: string, search: string) {
  const [, owner, repository, ...rest] = pathname.split('/');
  if (!owner || !repository) return null;
  const branch = repositoryBranchRoute(`/${rest.join('/')}`);
  const query = new URLSearchParams(search);
  if (branch?.suffix !== '/schemas' || query.has('candidate') || query.has('schemaView'))
    return null;
  try {
    return {
      owner: decodeURIComponent(owner),
      repository: decodeURIComponent(repository),
      branch: branch.branch,
      workspace: query.get('workspace') || undefined,
    };
  } catch {
    return null;
  }
}

/** These two reader controls never select a branch, binding, workspace or candidate.
 * Retire the startup document for every other location change. */
export function schemaDocumentScope(location: string) {
  const split = location.indexOf('?');
  if (split === -1) return location;
  const pathname = location.slice(0, split);
  const query = new URLSearchParams(location.slice(split + 1));
  query.delete('schemaTab');
  query.delete('definitionField');
  return query.size ? pathname + '?' + query : pathname;
}

/** The proxy overwrites the incoming header and seeds only full document loads. */
export function schemaDocumentHeaders(request: { headers: Headers; nextUrl: URL }) {
  const headers = new Headers(request.headers);
  headers.delete(SCHEMA_DOCUMENT_HEADER);
  const { pathname, search } = request.nextUrl;
  if (headers.get('sec-fetch-dest') === 'document' && schemaDocumentRoute(pathname, search)) {
    const query = request.nextUrl.searchParams.toString();
    headers.set(SCHEMA_DOCUMENT_HEADER, query ? `${pathname}?${query}` : pathname);
  }
  return headers;
}
