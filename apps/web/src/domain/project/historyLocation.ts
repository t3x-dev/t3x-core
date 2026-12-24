import { safeInternalReturnTo } from '@/utils/navigationReturn';
import { getProjectIdRepoPath, repositoryBranch, repositoryBranchHref } from './repoPath';

const origin = 'https://t3x.local';
const listPattern = /^\/(?:branches\/[^/]+\/)?history\/?$/;

function repositorySuffix(base: string, url: URL) {
  if (url.pathname === base) return '';
  return url.pathname.startsWith(base + '/') ? url.pathname.slice(base.length) : null;
}

function callerLabel(suffix: string | null, tab: string | null) {
  if (suffix && (listPattern.test(suffix) || /^\/history\/\d+\/?$/.test(suffix)))
    return 'Back to History';
  if (suffix === null) return 'Back to previous page';
  if (
    /\/(?:workspace-shell|workspaces)\/?$/.test(suffix) ||
    tab === 'workspaces' ||
    tab === 'workspace-shell'
  )
    return 'Back to Workspace';
  if (/^\/reviews\/\d+$/.test(suffix)) return 'Back to review';
  if (/^\/checks(\/|$)/.test(suffix) || tab === 'checks') return 'Back to Run';
  if (suffix === '/community' || tab === 'community') return 'Back to Community';
  if (suffix === '/pull-requests' || tab === 'pull-requests') return 'Back to pull request';
  if (/^\/(?:branches\/[^/]+\/)?diff\/?$/.test(suffix)) return 'Back to comparison';
  if (!tab && /^(?:\/branches\/[^/]+|\/commits\/\d+)?\/?$/.test(suffix)) return 'Back to State';
  return 'Back to previous page';
}

export function comparisonReturnLabel(base: string, returnTo: string) {
  const destination = new URL(returnTo, origin);
  return callerLabel(repositorySuffix(base, destination), destination.searchParams.get('tab'));
}

/** A numbered commit can carry a branch list as its source. Keep that list and
 * the page which opened it distinct, including on a copied or refreshed link. */
export function historyLocation(base: string, pathname: string, query: string, numbered: boolean) {
  const params = new URLSearchParams(query);
  const previous = safeInternalReturnTo(params.get('returnTo'), '');
  const source = new URL(previous || base, origin);
  const fromList =
    numbered &&
    !source.searchParams.has('commit') &&
    listPattern.test(repositorySuffix(base, source) ?? '');
  const branch =
    repositoryBranch(pathname, params) ??
    (fromList ? repositoryBranch(source.pathname, source.searchParams) : null) ??
    'all';
  const state = repositoryBranchHref(
    base,
    '',
    branch === 'all' ? 'main' : branch,
    new URLSearchParams({ view: 'overview' })
  );
  const caller = fromList
    ? safeInternalReturnTo(source.searchParams.get('returnTo'), '')
    : previous;
  const listPath = numbered ? (fromList ? source.pathname : base + '/history') : pathname;
  const returnHref = caller || state;
  const target = new URL(returnHref, origin);
  const suffix = repositorySuffix(base, target);
  const tab = target.searchParams.get('tab');
  const label = callerLabel(suffix, tab);
  const backLabel =
    label === 'Back to History' && target.searchParams.has('trace')
      ? 'Back to field history'
      : label;
  return { branch, listPath, caller, returnHref, backLabel };
}

export function stateReturnLabel(href: string) {
  const { pathname } = new URL(href, origin);
  if (/\/history(?:\/\d+)?\/?$/.test(pathname)) return 'Back to History';
  if (/\/checks\/[^/]+\/?$/.test(pathname)) return 'Back to Run';
  if (/\/diff\/?$/.test(pathname)) return 'Back to comparison';
  if (/\/schemas\/?$/.test(pathname) || new URL(href, origin).searchParams.get('tab') === 'schemas')
    return 'Back to Schema';
  return 'Back to previous page';
}

/** Preserve compare direction and use each full identity, even on the same branch. */
export function comparisonHref(
  projectId: string,
  repositoryPath: string | undefined,
  base: string,
  target: string,
  returnTo: string,
  branch?: string
) {
  const params = new URLSearchParams({ base, target, returnTo });
  return repositoryBranchHref(
    repositoryPath ?? getProjectIdRepoPath(projectId),
    '/diff',
    branch ?? null,
    params
  );
}
