import { safeExploreReturn } from './project/exploreLocation';

export type ExploreSession = { viewer: 'guest' } | { viewer: 'member'; scope: string };
export type ExploreViewer = ExploreSession['viewer'];

export function isExplorePath(pathname: string): boolean {
  return Boolean(safeExploreReturn(pathname.replace(/\/$/, '')));
}
