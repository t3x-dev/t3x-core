/** Reading and writing issues, for the team and for visitors of a public project. */
import type { ProjectIssue as ApiIssue, ProjectIssueDetail } from '@t3x-dev/api-client';
import {
  type AnyDB,
  addProjectIssueEvent,
  countProjectIssues,
  createProjectIssue,
  findAppOwner,
  findProjectIssue,
  getTransitionRefHead,
  listFixingPullRequests,
  listProjectIssueEvents,
  listProjectIssues,
  type ProjectIssue,
  type ProjectIssueEvent,
  TransitionRefNotFoundError,
} from '@t3x-dev/storage';
import { locateEntry } from './recorded-moves';

/** Who asks. A key of a machine that no person connected has no personId, so it reads only. */
export interface IssuePerson {
  personId: string | null;
  /** Who is written down. The person, or the app that works for this person. */
  actorId?: string;
  canEdit: boolean;
}

const toApi = (row: ProjectIssue): ApiIssue => ({
  number: row.number,
  title: row.title,
  body: row.body,
  status: row.status,
  about: row.about,
  author_id: row.authorId,
  created_at: row.createdAt.toISOString(),
  updated_at: row.updatedAt.toISOString(),
});

/** A section can be large. Only a single value is kept with the issue. */
const singleValue = (value: unknown) =>
  value === null || ['string', 'number', 'boolean'].includes(typeof value)
    ? { value: value as string | number | boolean | null }
    : {};

/** Undefined when the branch is gone or has no commit yet. */
async function headOf(db: AnyDB, projectId: string, refName: string) {
  try {
    return (await getTransitionRefHead(db, { projectId, refName }))?.head;
  } catch (error) {
    if (error instanceof TransitionRefNotFoundError) return undefined;
    throw error;
  }
}

/** Where the entry is today. Null when the issue is about the project, or its branch is gone. */
async function aboutNow(db: AnyDB, { projectId, about }: ProjectIssue) {
  const refHead = about && (await headOf(db, projectId, about.branch));
  if (!about || !refHead) return null;
  const entry = await locateEntry(db, {
    projectId,
    refHead,
    path: about.path,
    commit: about.commit,
  });
  return {
    path: entry?.path ?? null,
    commit: refHead,
    ...(entry?.path && singleValue(entry.value)),
  };
}

/** People who can edit decide on every issue. Anyone else closes and reopens only their own. */
async function mayChangeStatus(
  db: AnyDB,
  row: ProjectIssue,
  events: ProjectIssueEvent[],
  person: IssuePerson
) {
  if (!person.personId) return false;
  if (person.canEdit) return true;
  // What an app wrote belongs to the person it worked for.
  const ownerOf = async (actorId: string) => (await findAppOwner(db, actorId)) ?? actorId;
  if ((await ownerOf(row.authorId)) !== person.personId) return false;
  if (row.status === 'open') return true;
  const closed = events.filter(({ kind }) => kind === 'closed').at(-1);
  return !!closed && (await ownerOf(closed.actorId)) === person.personId;
}

export async function readIssue(
  db: AnyDB,
  projectId: string,
  number: number,
  person: IssuePerson
): Promise<ProjectIssueDetail | null> {
  const row = await findProjectIssue(db, projectId, number);
  if (!row) return null;
  const [now, events, fixedBy] = await Promise.all([
    aboutNow(db, row),
    listProjectIssueEvents(db, projectId, number),
    listFixingPullRequests(db, projectId, number),
  ]);
  return {
    ...toApi(row),
    now,
    events: events.map((event) => ({
      id: event.eventId,
      kind: event.kind,
      body: event.body,
      pull_request_number: event.pullRequestNumber,
      actor_id: event.actorId,
      created_at: event.createdAt.toISOString(),
    })),
    fixed_by: fixedBy,
    can_answer: !!person.personId,
    can_change_status: await mayChangeStatus(db, row, events, person),
  };
}

export async function readIssuePage(
  db: AnyDB,
  projectId: string,
  { limit, ...query }: { status: 'open' | 'closed'; before?: number; limit: number }
) {
  const [rows, counts] = await Promise.all([
    listProjectIssues(db, { projectId, ...query, limit: limit + 1 }),
    countProjectIssues(db, projectId),
  ]);
  const issues = rows.slice(0, limit).map(toApi);
  return { issues, counts, next_before: rows.length > limit ? issues.at(-1)!.number : null };
}

/** The number of the new issue, or why there is none. */
export async function raiseIssue(
  db: AnyDB,
  projectId: string,
  authorId: string,
  { title, body, about }: { title: string; body: string; about?: { path: string; branch: string } }
): Promise<{ number: number } | { missing: string }> {
  const commit = about && (await headOf(db, projectId, about.branch));
  if (about && !commit) return { missing: `Branch "${about.branch}" has no Commit.` };
  // Without a commit the entry may be found under a new name, which is the one to keep.
  const entry =
    about && commit
      ? await locateEntry(db, { projectId, refHead: commit, path: about.path })
      : null;
  if (about && !entry?.path) return { missing: `"${about.path}" is not on ${about.branch}.` };
  return createProjectIssue(db, {
    projectId,
    title,
    body,
    about:
      about && commit && entry?.path
        ? { path: entry.path, branch: about.branch, commit, ...singleValue(entry.value) }
        : null,
    authorId,
  });
}

export type IssueEventResult = 'missing' | 'denied' | 'unchanged' | ProjectIssueDetail;

/** Answers, closes or reopens an issue. */
export async function changeIssue(
  db: AnyDB,
  projectId: string,
  number: number,
  person: IssuePerson & { personId: string },
  { kind, body }: { kind: 'answer' | 'closed' | 'reopened'; body: string }
): Promise<IssueEventResult> {
  const before = await readIssue(db, projectId, number, person);
  if (!before) return 'missing';
  if (kind !== 'answer') {
    if ((kind === 'closed') !== (before.status === 'open')) return 'unchanged';
    if (!before.can_change_status) return 'denied';
  }
  const actorId = person.actorId ?? person.personId;
  if (!(await addProjectIssueEvent(db, { projectId, number, kind, body, actorId })))
    return 'unchanged';
  return (await readIssue(db, projectId, number, person)) ?? 'missing';
}
