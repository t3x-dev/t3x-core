import { getAuthMe, getExploreSession } from './auth';
import { getSessionUserId } from './session';

// The same-origin proxy owns the session cookie. Never persist authentication material.
export async function draftSaveSession(signal = new AbortController().signal) {
  const user = getSessionUserId();
  const viewer = await getExploreSession(signal);
  if (viewer.viewer !== 'member' || !viewer.scope) return null;
  if (viewer.scope !== 'local' && (!user || (await getAuthMe()).id !== user)) return null;
  return viewer.scope;
}
