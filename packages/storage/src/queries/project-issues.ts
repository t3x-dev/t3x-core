import { randomUUID } from 'node:crypto';
import { and, asc, count, desc, eq, inArray, lt, sql } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import { projectIssueEvents, projectIssues, pullRequests } from '../schema';

export type ProjectIssue = typeof projectIssues.$inferSelect;
export type ProjectIssueEvent = typeof projectIssueEvents.$inferSelect;
export type ProjectIssueStatus = ProjectIssue['status'];

const PROJECT_NUMBER_LOCK_NAMESPACE = 0x4e52;

/**
 * The next number of a project. Issues and pull requests share one count, so "#5" names one thing.
 * The caller must pass a transaction, which holds the count until the new row is there.
 */
export async function nextProjectNumber(tx: AnyDB, projectId: string): Promise<number> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(${PROJECT_NUMBER_LOCK_NAMESPACE}::int, hashtext(${projectId})::int)`
  );
  const highest = async (table: typeof pullRequests | typeof projectIssues) => {
    const [row] = await tx
      .select({ number: table.number })
      .from(table)
      .where(eq(table.projectId, projectId))
      .orderBy(desc(table.number))
      .limit(1);
    return row?.number ?? 0;
  };
  return Math.max(await highest(pullRequests), await highest(projectIssues)) + 1;
}

export function createProjectIssue(
  db: AnyDB,
  input: Pick<ProjectIssue, 'projectId' | 'title' | 'body' | 'about' | 'authorId'>
): Promise<ProjectIssue> {
  return db.transaction(async (tx) => {
    const number = await nextProjectNumber(tx, input.projectId);
    const now = new Date();
    const [created] = await tx
      .insert(projectIssues)
      .values({ ...input, number, createdAt: now, updatedAt: now })
      .returning();
    return created!;
  });
}

const one = (projectId: string, number: number) =>
  and(eq(projectIssues.projectId, projectId), eq(projectIssues.number, number));

export async function findProjectIssue(
  db: AnyDB,
  projectId: string,
  number: number
): Promise<ProjectIssue | null> {
  const [issue] = await db.select().from(projectIssues).where(one(projectId, number)).limit(1);
  return issue ?? null;
}

/** Newest first. The page after it starts before the last number shown. */
export function listProjectIssues(
  db: AnyDB,
  input: { projectId: string; status: ProjectIssueStatus; before?: number; limit: number }
): Promise<ProjectIssue[]> {
  return db
    .select()
    .from(projectIssues)
    .where(
      and(
        eq(projectIssues.projectId, input.projectId),
        eq(projectIssues.status, input.status),
        input.before === undefined ? undefined : lt(projectIssues.number, input.before)
      )
    )
    .orderBy(desc(projectIssues.number))
    .limit(input.limit);
}

export async function countProjectIssues(db: AnyDB, projectId: string) {
  const rows = await db
    .select({ status: projectIssues.status, total: count() })
    .from(projectIssues)
    .where(eq(projectIssues.projectId, projectId))
    .groupBy(projectIssues.status);
  const total = (status: ProjectIssueStatus) =>
    Number(rows.find((row) => row.status === status)?.total ?? 0);
  return { open: total('open'), closed: total('closed') };
}

export function listProjectIssueEvents(
  db: AnyDB,
  projectId: string,
  number: number
): Promise<ProjectIssueEvent[]> {
  return db
    .select()
    .from(projectIssueEvents)
    .where(and(eq(projectIssueEvents.projectId, projectId), eq(projectIssueEvents.number, number)))
    .orderBy(asc(projectIssueEvents.createdAt), asc(projectIssueEvents.eventId));
}

type NewEvent = Pick<ProjectIssueEvent, 'projectId' | 'kind' | 'body' | 'actorId'> & {
  pullRequestNumber?: number;
};

const eventRow = (input: NewEvent, number: number, createdAt: Date) => ({
  ...input,
  number,
  createdAt,
  eventId: `ise_${randomUUID().replaceAll('-', '')}`,
});

/**
 * Adds an answer, or closes or reopens the issue. False when the issue does not exist or already
 * has that state, so that two people closing it at the same time leave one entry.
 */
export function addProjectIssueEvent(
  db: AnyDB,
  input: NewEvent & { number: number }
): Promise<boolean> {
  const { number, ...event } = input;
  return db.transaction(async (tx) => {
    const now = new Date();
    const updated = await tx
      .update(projectIssues)
      .set({
        updatedAt: now,
        ...(event.kind === 'answer' ? {} : { status: event.kind === 'closed' ? 'closed' : 'open' }),
      })
      .where(
        and(
          one(input.projectId, number),
          event.kind === 'answer'
            ? undefined
            : eq(projectIssues.status, event.kind === 'closed' ? 'open' : 'closed')
        )
      )
      .returning({ number: projectIssues.number });
    if (!updated.length) return false;
    await tx.insert(projectIssueEvents).values(eventRow(event, number, now));
    return true;
  });
}

const FIXES = '(?:fix(?:e[sd])?|close[sd]?|resolve[sd]?)';

/** The numbers that a pull request says it fixes, such as "Fixes #5". */
export function fixedIssueNumbers(text: string): number[] {
  const found = text.matchAll(new RegExp(`\\b${FIXES}:?\\s+#([1-9]\\d{0,8})\\b`, 'gi'));
  return [...new Set([...found].map((match) => Number(match[1])))];
}

/** Closes the open issues that a merged pull request fixes. Pass the transaction of the merge. */
export async function closeFixedIssues(
  tx: AnyDB,
  input: { projectId: string; numbers: number[]; pullRequestNumber: number; actorId: string }
): Promise<number[]> {
  if (!input.numbers.length) return [];
  const now = new Date();
  const { numbers, ...event } = input;
  const closed = await tx
    .update(projectIssues)
    .set({ status: 'closed', updatedAt: now })
    .where(
      and(
        eq(projectIssues.projectId, input.projectId),
        eq(projectIssues.status, 'open'),
        inArray(projectIssues.number, numbers)
      )
    )
    .returning({ number: projectIssues.number });
  if (closed.length)
    await tx
      .insert(projectIssueEvents)
      .values(
        closed.map(({ number }) => eventRow({ ...event, kind: 'closed', body: '' }, number, now))
      );
  return closed.map(({ number }) => number);
}

/** The pull requests that say they fix an issue, newest first. */
export function listFixingPullRequests(db: AnyDB, projectId: string, number: number) {
  const text = sql`${pullRequests.title} || E'\n' || ${pullRequests.description} || E'\n' || COALESCE(${pullRequests.linkedWork}, '')`;
  return db
    .select({
      number: pullRequests.number,
      title: pullRequests.title,
      status: pullRequests.status,
    })
    .from(pullRequests)
    .where(
      and(
        eq(pullRequests.projectId, projectId),
        sql`${text} ~* ${`\\m${FIXES}:?\\s+#${number}\\M`}`
      )
    )
    .orderBy(desc(pullRequests.number))
    .limit(20);
}
