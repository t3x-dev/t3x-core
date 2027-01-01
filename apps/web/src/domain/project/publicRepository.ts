/** Set by the proxy, and only by the proxy, when a visitor opens a public project. */
export const PUBLIC_REPOSITORY_HEADER = 'x-t3x-public-repository';

/** First words of the app's own addresses. None of them is a person or an organization. */
const APP_ROUTES = new Set([
  '.well-known',
  'api',
  'chat',
  'deploy',
  'dev',
  'explore',
  'health',
  'insights',
  'invitations',
  'invite',
  'login',
  'new',
  'onboarding',
  'project',
  'repositories',
  'settings',
  'share',
  'templates',
]);

export type PublicRepositoryView = 'state' | 'schemas' | 'history' | 'community';

/** What the list of issues and the form for a new one keep in their address. */
const COMMUNITY_SEARCH = new Set(['new', 'about', 'state', 'before']);

/**
 * The parts of a project address that people without access can open. A branch,
 * a commit or any other selection stays with the people who have access.
 */
export function publicRepositoryRoute(pathname: string, search = '') {
  const match =
    /^\/([^/]+)\/([^/]+)(?:\/(schemas|history|community|issues\/([1-9]\d{0,8})))?\/?$/.exec(
      pathname
    );
  if (!match || APP_ROUTES.has(match[1]!.toLowerCase())) return null;
  const chosen = [...new URLSearchParams(search).keys()];
  if (match[3] === 'community' ? chosen.some((key) => !COMMUNITY_SEARCH.has(key)) : chosen.length)
    return null;
  // These are pages of the owner, not projects.
  if (match[2] === 'new' || match[2] === 'settings') return null;
  try {
    return {
      owner: decodeURIComponent(match[1]),
      name: decodeURIComponent(match[2]),
      view: (match[4] ? 'community' : (match[3] ?? 'state')) as PublicRepositoryView,
      ...(match[4] && { issue: match[4] }),
    };
  } catch {
    return null;
  }
}

export function publicRepositoryQuery(owner: string, name: string) {
  return `repositories/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
}
