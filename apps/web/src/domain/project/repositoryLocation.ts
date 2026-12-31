import { numberedRepositoryObject, permanentFile, repositoryObjectHref } from './objectLocation';
import {
  repositoryBranchHref,
  repositoryBranchRoute,
  workspaceLocation,
  workspaceShellLocation,
} from './repoPath';

const BRANCH_SUFFIX =
  /^(?:\/?|\/(?:state|workspaces|workspace-shell|schemas|discover|browse|history|diff)\/?|\/sources\/conversations\/[^/]+\/?)$/;

export function getSchemaProjectTab(schemaView: string | null): 'schemas' | 'discover' | 'browse' {
  if (schemaView === 'discover') return 'discover';
  if (schemaView === 'browse' || schemaView === 'release') return 'browse';
  return 'schemas';
}

/** Only routes with an explicit owner/name adapter may migrate from ID links. */
export function isSupportedRepositorySuffix(suffix: string): boolean {
  const scoped = repositoryBranchRoute(suffix);
  if (scoped) return BRANCH_SUFFIX.test(scoped.suffix);
  return (
    numberedRepositoryObject(suffix) !== null ||
    permanentFile(suffix) !== null ||
    /^(?:\/?|\/(?:state|workspaces|workspace-shell|pull-requests|reviews|checks|community|schemas|discover|browse|settings|diff|history)\/?|\/checks\/[^/]+\/?|\/issues\/[1-9]\d{0,8}\/?|\/merge\/[^/]+\/?|\/changes\/[^/]+\/[^/]+\/?|\/sources\/conversations\/[^/]+\/?)$/.test(
      suffix
    )
  );
}

/** Retired pages must not fall back to State or canonicalize to an active view. */
export function isRetiredRepositoryLocation(
  suffix: string,
  searchParams: { get: (key: string) => string | null }
): boolean {
  return (
    /^\/(?:outputs|leaf|knowledge-graph)(?:\/|$)/.test(suffix) ||
    (/^(?:\/?|\/state\/?)$/.test(suffix) && searchParams.get('tab') === 'outputs')
  );
}

/** A graph bookmark without a selected revision used to show the version history. */
export function legacyCanvasLocation(
  base: string,
  query: URLSearchParams,
  branch = query.get('branch')?.trim() || null,
  commitNumber?: string
): string {
  const params = new URLSearchParams();
  const selected = query.get('selected')?.trim();
  const commit = query.get('commit')?.trim() || (selected?.startsWith('sha256:') ? selected : null);
  const snapshot = commitNumber || commit || query.has('field') || query.has('artifact');
  if (snapshot) params.set('view', 'structure');
  if (commit && !commitNumber) params.set('commit', commit);
  for (const key of ['field', 'artifact', 'returnTo']) {
    const value = query.get(key);
    if (value) params.set(key, value);
  }
  if (commitNumber) return repositoryObjectHref(base, 'commits', commitNumber, params);
  if (snapshot) return repositoryBranchHref(base, '', branch, params);
  return repositoryBranchHref(base, '/history', branch === 'all' ? null : branch, params);
}

export function repositoryLocation(
  base: string,
  suffix: string,
  query: string,
  hash = '',
  sourceBase = base
): string {
  const params = new URLSearchParams(query);
  const scoped = repositoryBranchRoute(suffix);
  let tail = (scoped?.suffix ?? suffix).replace(/\/$/, '');
  if (tail === '/state') tail = '';
  if (!scoped && !tail && params.has('tab')) {
    const tab = params.get('tab');
    if (
      tab &&
      [
        'state',
        'workspaces',
        'workspace-shell',
        'pull-requests',
        'reviews',
        'checks',
        'history',
        'community',
        'schemas',
        'discover',
        'browse',
        'settings',
      ].includes(tab)
    ) {
      tail = tab === 'state' ? '' : `/${tab}`;
    }
  }
  params.delete('tab');
  const numbered = numberedRepositoryObject(tail);
  if (params.get('view') === 'canvas' && (!tail || numbered?.section === 'commits')) {
    return legacyCanvasLocation(base, params, scoped?.branch, numbered?.number) + hash;
  }
  if (numbered && !base.startsWith('/project/'))
    return `${repositoryObjectHref(base, numbered.section, numbered.number, params)}${hash}`;
  const branch = scoped?.branch ?? (params.get('branch')?.trim() || null);
  if (tail === '/workspace-shell') return `${workspaceShellLocation(base, branch, params)}${hash}`;
  if (tail === '/workspaces') {
    return `${workspaceLocation(base, branch, params)}${hash}`;
  }
  if (/^\/schemas\/?$/.test(tail)) {
    tail = '/schemas';
    const tab = getSchemaProjectTab(params.get('schemaView'));
    if (tab !== 'schemas') {
      tail = `/${tab}`;
      if (params.get('schemaView') === 'discover' || params.get('schemaView') === 'browse') {
        params.delete('schemaView');
      }
    }
  }
  const returnTo = params.get('returnTo');
  if (
    /^\/checks\/[^/]+\/?$/.test(tail) &&
    (returnTo === `${base}/checks` || returnTo === `${sourceBase}/checks`) &&
    [...params.keys()].every((key) => key === 'returnTo' || key === 'check')
  ) {
    params.delete('returnTo');
  }
  if (BRANCH_SUFFIX.test(tail)) {
    const selectedBranch =
      tail === '/history' && branch === 'all'
        ? null
        : (branch ?? (!tail || (tail === '/schemas' && !params.has('workspace')) ? 'main' : null));
    return `${repositoryBranchHref(base, tail, selectedBranch, params)}${hash}`;
  }
  // Repository-wide pages and exact historical records do not select a branch.
  params.delete('branch');
  return `${base}${tail}${params.size ? `?${params}` : ''}${hash}`;
}
