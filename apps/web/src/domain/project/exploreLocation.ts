/** Discover has one address. Its search, type and filters are all part of it, so a link keeps them. */
export function exploreListHref(query?: URLSearchParams): string {
  const params = new URLSearchParams(query);
  // Earlier links chose between two pages and two displays.
  params.delete('view');
  params.delete('layout');
  if (params.get('type') === 'all') params.delete('type');
  return `/explore${params.size ? `?${params}` : ''}`;
}

export function exploreTagHref(type: 'schemas' | 'content' | 'projects', tag: string): string {
  return exploreListHref(new URLSearchParams({ type, tag }));
}

function releaseSegment(value: string) {
  return /^[a-z0-9._-]+$/i.test(value) && value !== '.' && value !== '..';
}

export function exploreReleasePath(canonicalName: string, version: string): string | undefined {
  const name = canonicalName.split('/');
  const segments = [...name, version];
  if (name.length < 2 || version === 'latest' || !segments.every(releaseSegment)) return undefined;
  return `/explore/schemas/${segments.join('/')}`;
}

/** An official template is a public project like any other, at `/owner/name`. */
export function templateProjectPath(identity: {
  canonicalName: string;
  ownerProjectId: string | null;
  visibility: string;
}): string | undefined {
  const { canonicalName, ownerProjectId, visibility } = identity;
  const segments = canonicalName.split('/');
  return !ownerProjectId &&
    visibility === 'official' &&
    segments.length === 2 &&
    segments.every(releaseSegment)
    ? `/${canonicalName}`
    : undefined;
}

export function exploreProjectHref(projectId: string): string {
  return exploreListHref(new URLSearchParams({ project: projectId }));
}

export function exploreContentPath(snapshotId: string): string {
  return `/explore/content/${encodeURIComponent(snapshotId)}`;
}

/** Only this internal destination can be carried through project creation and Studio. */
export function safeExploreReturn(value: string | null | undefined): string | undefined {
  if (!value || /[\\\r\n]/.test(value)) return undefined;
  const pathname = value.split(/[?#]/, 1)[0];
  // Browse is part of Discover now. Its earlier address still leads there.
  if (pathname === '/explore' || pathname === '/explore/browse') return value;
  if (/^\/explore\/content\/[a-zA-Z0-9_-]+$/.test(pathname)) return value;
  if (!pathname.startsWith('/explore/schemas/')) return undefined;
  const segments = pathname.split('/').slice(3);
  const version = segments.pop();
  return version && exploreReleasePath(segments.join('/'), version) === pathname
    ? value
    : undefined;
}
export function legacyExploreLocation(projectId: string, query: string): string {
  const params = new URLSearchParams(query);
  if (params.get('schemaView') === 'active') {
    params.set('tab', 'schemas');
    params.set('schemaView', 'studio');
    return `/project/${encodeURIComponent(projectId)}?${params}`;
  }
  params.delete('tab');
  params.set('type', 'schemas');
  params.set('studioTarget', projectId);
  if (params.has('catalogName') && !params.has('sourceProjectId'))
    params.set('catalogProjectId', projectId);
  if (params.get('schemaView') !== 'release') params.delete('schemaView');
  return exploreListHref(params);
}
