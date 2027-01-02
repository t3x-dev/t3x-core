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

export type PublicRepositoryView = 'state' | 'schemas' | 'history' | 'reviews' | 'community';

/** What these pages keep in their address. */
const SEARCH: Record<string, readonly string[]> = {
  community: ['new', 'about', 'state', 'before'],
  // Visitors only see pull requests, so a link to only those opens the same list.
  reviews: ['state', 'before', 'kind'],
  'pull-requests': ['pr', 'prTab'],
};

/**
 * The parts of a project address that people without access can open. The server decides whether the
 * owner shares a branch or a pull request. Any other selection stays with the people who have access.
 */
export function publicRepositoryRoute(pathname: string, search = '') {
  const match =
    /^\/([^/]+)\/([^/]+)(?:\/branches\/([^/]+)(?:\/(schemas|history))?|\/(schemas|history|community|reviews|pull-requests|issues\/([1-9]\d{0,8})))?\/?$/.exec(
      pathname
    );
  if (!match || APP_ROUTES.has(match[1]!.toLowerCase())) return null;
  // These are pages of the owner, not projects.
  if (match[2] === 'new' || match[2] === 'settings') return null;
  const page = match[4] ?? match[5] ?? 'state';
  const chosen = new URLSearchParams(search);
  const allowed = SEARCH[page] ?? [];
  if ([...chosen.keys()].some((key) => !allowed.includes(key))) return null;
  const pullRequest = chosen.get('pr');
  if (pullRequest !== null && !/^[1-9]\d{0,8}$/.test(pullRequest)) return null;
  const issue = match[6];
  try {
    return {
      owner: decodeURIComponent(match[1]),
      name: decodeURIComponent(match[2]),
      view: (issue
        ? 'community'
        : page === 'pull-requests'
          ? 'reviews'
          : page) as PublicRepositoryView,
      ...(match[3] && { branch: decodeURIComponent(match[3]) }),
      ...(issue && { issue }),
      ...(pullRequest && { pullRequest }),
    };
  } catch {
    return null;
  }
}

export function publicRepositoryQuery(owner: string, name: string) {
  return `repositories/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
}
