import { and, count, eq, isNull, ne, or, type SQL, sql } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import { exploreLikes, namespaces, projectOrigins, projects } from '../schema';

/** A public project by its id, or a T3X template by its name. */
export type LikeTarget = { projectId: string } | { templateName: string };

export interface ExploreActivity {
  total: number;
  /** The last seven days, oldest first. The last one ends now. */
  week: number[];
}

const DAYS = 7;
const daily = (at: SQL) =>
  sql.join(
    Array.from({ length: DAYS }, (_, index) => {
      const from = sql.raw(`interval '${DAYS - index} days'`);
      const to = sql.raw(`interval '${DAYS - index - 1} days'`);
      return sql`count(*) filter (where ${at} > now() - ${from} and ${at} <= now() - ${to})::int`;
    }),
    sql`, `
  );

/** How many people started a project from each public thing, and how many like it. */
export async function readExploreActivity(db: AnyDB) {
  const target = sql<string>`lower(${projectOrigins.sourceName})`;
  // Each person counts once, on their first day, and never for what is their own.
  const people = db
    .select({
      kind: projectOrigins.sourceKind,
      target: target.as('target'),
      first: sql`min(${projectOrigins.createdAt})`.as('first'),
    })
    .from(projectOrigins)
    .innerJoin(projects, eq(projects.projectId, projectOrigins.projectId))
    .leftJoin(namespaces, eq(namespaces.namespaceId, projects.namespaceId))
    .where(or(isNull(namespaces.slug), ne(namespaces.slug, sql`split_part(${target}, '/', 1)`)))
    .groupBy(
      projectOrigins.sourceKind,
      target,
      sql`coalesce(${projects.ownerId}, ${projects.namespaceId}, ${projects.projectId})`
    )
    .as('people');
  const [used, liked] = await Promise.all([
    db
      .select({
        kind: people.kind,
        target: people.target,
        total: count(),
        week: sql<number[]>`array[${daily(sql`${people.first}`)}]`,
      })
      .from(people)
      .groupBy(people.kind, people.target),
    db
      .select({
        projectId: exploreLikes.projectId,
        templateName: exploreLikes.templateName,
        total: count(),
        week: sql<number[]>`array[${daily(sql`${exploreLikes.createdAt}`)}]`,
      })
      .from(exploreLikes)
      .groupBy(exploreLikes.projectId, exploreLikes.templateName),
  ]);
  const activity = ({ total, week }: ExploreActivity) => ({ total, week: week.map(Number) });
  const uses = {
    template: new Map<string, ExploreActivity>(),
    project: new Map<string, ExploreActivity>(),
  };
  for (const row of used) uses[row.kind as keyof typeof uses]?.set(row.target, activity(row));
  const likes = new Map(
    liked.map((row) => [row.projectId ?? row.templateName ?? '', activity(row)] as const)
  );
  return {
    /** By `owner/name` in lower case. */
    uses,
    /** By project id, or by template name. */
    likes,
  };
}

const matches = (target: LikeTarget) =>
  'projectId' in target
    ? eq(exploreLikes.projectId, target.projectId)
    : eq(exploreLikes.templateName, target.templateName);

/** Saves or takes back one like, and says how many there are now. */
export async function setExploreLike(
  db: AnyDB,
  personId: string,
  target: LikeTarget,
  liked: boolean
): Promise<number> {
  if (liked)
    await db
      .insert(exploreLikes)
      .values({ personId, ...target })
      .onConflictDoNothing();
  else
    await db.delete(exploreLikes).where(and(eq(exploreLikes.personId, personId), matches(target)));
  const [row] = await db.select({ total: count() }).from(exploreLikes).where(matches(target));
  return row?.total ?? 0;
}

/** Everything this person likes: project ids and template names. */
export async function listExploreLikes(db: AnyDB, personId: string): Promise<string[]> {
  const rows = await db
    .select({ projectId: exploreLikes.projectId, templateName: exploreLikes.templateName })
    .from(exploreLikes)
    .where(eq(exploreLikes.personId, personId));
  return rows.flatMap((row) => row.projectId ?? row.templateName ?? []);
}
