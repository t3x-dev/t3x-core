import { type AnyDB, findProjectById, findUserProfilesByIds, type Project } from '@t3x-dev/storage';
import type { Context } from 'hono';
import { getDB } from './db';
import { errorResponse } from './errors';
import { requestPersonId } from './request-person';
import { getRequestPrincipal } from './request-principal';

/** Resolves a public project. Private, missing and not shared look the same. */
export async function openPublicProject(
  c: Context,
  projectId: string,
  shared: (project: Project) => boolean
): Promise<Response | { db: AnyDB; project: Project }> {
  const db = await getDB();
  c.header('Cache-Control', 'private, no-store');
  const project = await findProjectById(db, projectId);
  return project && shared(project)
    ? { db, project }
    : errorResponse(c, 'NOT_FOUND', 'This is not public');
}

/** The signed-in person, where the owner lets everyone write. Else the reason why not. */
export function requireVisitor(c: Context, project: Project): Response | string {
  if (project.publicIssues !== 'everyone')
    return errorResponse(c, 'FORBIDDEN', 'Only collaborators can write in this project.');
  const personId = requestPersonId(c);
  const { projectId, namespaceId } = getRequestPrincipal(c)?.credential ?? {};
  // A key that was made for one project or one space does not write anywhere else.
  return personId && !projectId && !namespaceId
    ? personId
    : errorResponse(c, 'FORBIDDEN', 'Only a person can write here.');
}

/** Names people for visitors, who never get an account id. */
export async function publicNames(db: AnyDB, actorIds: readonly string[]) {
  const people = await findUserProfilesByIds(db, [
    ...new Set(actorIds.flatMap((id) => (id.startsWith('user:') ? [id.slice(5)] : []))),
  ]);
  const names = new Map(people.map((user) => [`user:${user.id}`, `@${user.username}`]));
  return (id: string) => names.get(id) ?? (/^(agent|service):/.test(id) ? 'An app' : 'Someone');
}
