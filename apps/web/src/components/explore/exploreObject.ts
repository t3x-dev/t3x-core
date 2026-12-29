const releaseKeys = [
  'catalogName',
  'catalogVersion',
  'catalogHash',
  'sourceProjectId',
  'catalogProjectId',
  'schemaView',
] as const;

/** The list that an opened release, snapshot or project came from. */
export function exploreListQuery(params: URLSearchParams) {
  const query = new URLSearchParams(params);
  for (const key of [...releaseKeys, 'project']) query.delete(key);
  return query;
}

/** Open one thing and carry the list with it, so that Back returns to the same results. */
export function exploreObjectHref(pathname: string, params: URLSearchParams) {
  const query = exploreListQuery(params);
  query.delete('view');
  query.delete('layout');
  return `${pathname}${query.size ? `?${query}` : ''}`;
}
