/** Set by the proxy, and only by the proxy, when a visitor opens a public project. */
export const PUBLIC_REPOSITORY_HEADER = 'x-t3x-public-repository';

export type PublicRepositoryView = 'state' | 'schemas' | 'history';

/**
 * The parts of a project address that people without access can open. A branch,
 * a commit or any other selection stays with the people who have access.
 */
export function publicRepositoryRoute(pathname: string, search = '') {
  const match = /^\/([^/]+)\/([^/]+)(?:\/(schemas|history))?\/?$/.exec(pathname);
  if (!match || search.replace(/^\?/, '')) return null;
  try {
    return {
      owner: decodeURIComponent(match[1]),
      name: decodeURIComponent(match[2]),
      view: (match[3] ?? 'state') as PublicRepositoryView,
    };
  } catch {
    return null;
  }
}

export function publicRepositoryQuery(owner: string, name: string) {
  return `repositories/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
}
