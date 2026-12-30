/**
 * Projects Queries
 *
 * CRUD operations for projects using Drizzle ORM.
 */

import {
  inspectRepositoryName,
  NAMESPACE_ROLES,
  namespaceRoleAllows,
  normalizeCatalogTags,
  PROJECT_GRANT_ROLES,
  projectGrantRoleAllows,
} from '@t3x-dev/application';
import { generateProjectId } from '@t3x-dev/core';
import {
  and,
  desc,
  eq,
  getTableColumns,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { AnyDB } from '../adapters';
import {
  agentDrafts,
  branches,
  conversations,
  type NewProject,
  namespaces,
  type Project,
  projects,
  repositoryPaths,
  turns,
} from '../schema';
import { events } from '../schema-events';
import { statePresentations } from '../schema-presentations';
import { transitionCommits, transitionObjects } from '../schema-transition-commits';
import { leafOutputEdits, projectLogos } from '../schema-trees';
import { type CursorPage, decodeCursor, toCursorPage } from './pagination';
import {
  repositoryAddress,
  repositoryAddressColumns,
  repositoryPathMatchesProject,
} from './repository-paths';
import { deleteUnusedHistory, findProjectHistory } from './unused-history';

export interface CreateProjectInput {
  /** Caller-selected resource ID for reservation-safe orchestration. */
  projectId?: string;
  name: string;
  metadata?: Record<string, unknown>;
  repositoryProfile?: { readme: string; tags: string[] };
  /** Owner user ID. Omit or undefined → NULL (local/legacy data). */
  ownerId?: string;
  /** Namespace resource ID. Omit only for legacy or non-namespace flows. */
  namespaceId?: string;
}

export interface ListProjectsOptions {
  /** Deleted repositories remain private management resources. Defaults to active. */
  status?: 'active' | 'deleted';
  visibility?: Project['visibility'];
  q?: string;
  directory_search?: boolean;
  /** For public introductions, match only the string prefix shown on the card. */
  public_description_limit?: number;
  tag?: string;
  tags?: string[];
  tag_query?: string;
  /** Server-selected capability, applied before pagination. */
  required_action?: 'project:edit' | 'project:guests:manage';
  limit?: number;
  offset?: number;
  /** Opaque cursor for keyset pagination. Empty string = first page in cursor mode. */
  cursor?: string;
  /** With a cursor: newest commit first. A project without one counts from its creation. */
  sort?: 'updated';
  /** Filter by owner. Authenticated callers receive only projects owned by this user. */
  owner_id?: string;
  /** Filter projects by their persisted namespace resource ID. */
  namespace_id?: string;
  /** Canonical current authority; server-derived and never accepted from query JSON. */
  authority?: {
    principal_kind: 'human' | 'agent' | 'service';
    principal_id: string;
    project_id?: string;
    namespace_id?: string;
    /** Narrow a person's list to what one of their app connections may reach. */
    connection?: { id: string; all_projects: boolean };
  };
}

export interface ProjectStats {
  conversationsCount: number;
  turnsCount: number;
  commitsCount: number;
  branchesCount: number;
  draftsCount: number;
  outputsCount: number;
}

export interface ProjectWithStats extends Project {
  stats: ProjectStats;
  address: ReturnType<typeof repositoryAddress>;
}

/**
 * Insert a new project
 */
export async function insertProject(db: AnyDB, input: CreateProjectInput): Promise<Project> {
  const naming = inspectRepositoryName(input.name);
  if (!naming.valid) throw new Error(naming.message!);
  const projectId = input.projectId ?? generateProjectId();
  const createdAt = new Date();
  const metadata = { ...input.metadata };
  // This reserved key is writable only through the explicit profile contract.
  delete metadata.repository_profile;
  if (input.repositoryProfile)
    metadata.repository_profile = {
      ...input.repositoryProfile,
      tags: normalizeCatalogTags(input.repositoryProfile.tags),
    };
  const metadataJson = input.metadata || input.repositoryProfile ? JSON.stringify(metadata) : null;

  const [project] = await db
    .insert(projects)
    .values({
      projectId,
      name: naming.name,
      ownerId: input.ownerId ?? null,
      namespaceId: input.namespaceId ?? null,
      createdAt,
      metadataJson,
    })
    .returning();

  return project;
}

/** A shared lock keeps a final authorization check valid until the caller's transaction ends. */
export async function findProjectById(
  db: AnyDB,
  projectId: string,
  options?: { lock: 'share' }
): Promise<Project | null> {
  const query = db
    .select()
    .from(projects)
    .where(and(eq(projects.projectId, projectId), isNull(projects.deletedAt)))
    .limit(1);
  const [project] = await (options?.lock ? query.for(options.lock) : query);
  return project ?? null;
}

/**
 * Find project by ID, including soft-deleted projects.
 * Used by restore route for access control.
 */
export async function findProjectByIdIncludingDeleted(
  db: AnyDB,
  projectId: string
): Promise<Project | null> {
  const [project] = await db
    .select()
    .from(projects)
    .where(eq(projects.projectId, projectId))
    .limit(1);

  return project ?? null;
}

/** Which projects a list may show. Every list of projects uses these same rules. */
export function projectConditions(options: ListProjectsOptions): SQL[] {
  // Owner filter: authenticated callers see only their own projects. Unowned
  // rows are legacy local data and must be claimed explicitly before auth use.
  const ownerCondition = options.owner_id ? eq(projects.ownerId, options.owner_id) : undefined;
  const namespaceCondition = options.namespace_id
    ? eq(projects.namespaceId, options.namespace_id)
    : undefined;
  const deleted = options.status === 'deleted';
  const statusCondition = deleted ? isNotNull(projects.deletedAt) : isNull(projects.deletedAt);
  const namespaceRoles = NAMESPACE_ROLES.filter((role) =>
    options.required_action
      ? namespaceRoleAllows(role, options.required_action)
      : namespaceRoleAllows(role, 'project:restore') || namespaceRoleAllows(role, 'project:delete')
  );
  const grantRoles = PROJECT_GRANT_ROLES.filter((role) =>
    options.required_action
      ? projectGrantRoleAllows(role, options.required_action)
      : projectGrantRoleAllows(role, 'project:restore') ||
        projectGrantRoleAllows(role, 'project:delete')
  );
  const authorityCondition = options.authority
    ? sql<boolean>`(
        ${(deleted || options.required_action) && options.authority.principal_kind !== 'human' && !options.authority.project_id ? sql`FALSE` : sql`TRUE`}
        AND ${options.authority.project_id ? eq(projects.projectId, options.authority.project_id) : sql`TRUE`}
        AND ${options.authority.namespace_id ? eq(projects.namespaceId, options.authority.namespace_id) : sql`TRUE`}
        AND ${
          deleted || options.required_action
            ? sql`NOT EXISTS (
          SELECT 1 FROM namespace_memberships AS inactive_membership
          WHERE inactive_membership.namespace_id = ${projects.namespaceId}
            AND inactive_membership.principal_kind = ${options.authority.principal_kind}
            AND inactive_membership.principal_id = ${options.authority.principal_id}
            AND inactive_membership.status <> 'active'
        )`
            : sql`TRUE`
        }
        AND (
        EXISTS (
          SELECT 1
          FROM namespace_memberships AS membership
          WHERE membership.namespace_id = ${projects.namespaceId}
            AND membership.principal_kind = ${options.authority.principal_kind}
            AND membership.principal_id = ${options.authority.principal_id}
            AND membership.status = 'active'
            AND ${
              deleted || options.required_action
                ? sql`membership.role IN (${sql.join(
                    namespaceRoles.map((role) => sql`${role}`),
                    sql`, `
                  )})`
                : sql`TRUE`
            }
        )
        OR EXISTS (
          SELECT 1
          FROM project_grants AS project_grant
          WHERE project_grant.project_id = ${projects.projectId}
            AND project_grant.namespace_id = ${projects.namespaceId}
            AND project_grant.principal_kind = ${options.authority.principal_kind}
            AND project_grant.principal_id = ${options.authority.principal_id}
            AND project_grant.status = 'active'
            AND ${
              deleted || options.required_action
                ? sql`project_grant.role IN (${sql.join(
                    grantRoles.map((role) => sql`${role}`),
                    sql`, `
                  )})`
                : sql`TRUE`
            }
            AND (project_grant.expires_at IS NULL OR project_grant.expires_at > NOW())
        )
        )
      )`
    : undefined;
  const connection = options.authority?.connection;
  const connectionCondition = connection
    ? deleted
      ? sql`FALSE`
      : sql<boolean>`${connection.all_projects ? sql`NOT EXISTS` : sql`EXISTS`} (
          SELECT 1 FROM repository_agent_delegations AS reached
          JOIN api_keys AS reached_key ON reached_key.id = reached.key_id
          WHERE reached.connection_id = ${connection.id}
            AND reached_key.project_id = ${projects.projectId}
            AND ${connection.all_projects ? sql`NOT` : sql``} (
              reached_key.revoked_at IS NULL
              AND (reached_key.expires_at IS NULL OR reached_key.expires_at > NOW())
            )
        )`
    : undefined;

  const escapedSearch = options.q?.replace(/[\\%_]/g, '\\$&');
  const escapedTagSearch = options.tag_query?.replace(/[\\%_]/g, '\\$&');
  const description =
    options.public_description_limit === undefined
      ? sql`${projects.metadataJson}::jsonb->>'description'`
      : sql`case when jsonb_typeof(${projects.metadataJson}::jsonb->'description') = 'string'
          then left(${projects.metadataJson}::jsonb->>'description', ${options.public_description_limit})
          end`;
  return [
    statusCondition,
    ownerCondition,
    namespaceCondition,
    authorityCondition,
    connectionCondition,
    options.visibility ? eq(projects.visibility, options.visibility) : undefined,
    escapedSearch
      ? options.directory_search
        ? sql<boolean>`concat_ws(' ',
            coalesce((select ${namespaces.slug} from ${namespaces}
              where ${namespaces.namespaceId} = ${projects.namespaceId}), ''),
            ${projects.name},
            coalesce(${description}, ''),
            coalesce((select string_agg(tag.name, ' ' order by tag.position)
              from jsonb_array_elements_text(case
                when jsonb_typeof(${projects.metadataJson}::jsonb#>'{repository_profile,tags}') = 'array'
                then ${projects.metadataJson}::jsonb#>'{repository_profile,tags}' else '[]'::jsonb end)
              with ordinality as tag(name, position)), '')
          ) ilike ${`%${escapedSearch}%`}`
        : or(
            ilike(projects.name, `%${escapedSearch}%`),
            sql<boolean>`${description} ILIKE ${`%${escapedSearch}%`}`
          )
      : undefined,
    options.tag
      ? sql<boolean>`exists (
          select 1 from jsonb_array_elements_text(case
            when jsonb_typeof(${projects.metadataJson}::jsonb#>'{repository_profile,tags}') = 'array'
            then ${projects.metadataJson}::jsonb#>'{repository_profile,tags}' else '[]'::jsonb end
          ) as tags(name) where lower(btrim(tags.name)) = lower(btrim(${options.tag}))
        )`
      : undefined,
    options.tags?.length
      ? sql<boolean>`exists (
          select 1 from jsonb_array_elements_text(case
            when jsonb_typeof(${projects.metadataJson}::jsonb#>'{repository_profile,tags}') = 'array'
            then ${projects.metadataJson}::jsonb#>'{repository_profile,tags}' else '[]'::jsonb end
          ) as tags(name) where lower(btrim(tags.name)) in (${sql.join(
            options.tags.map((tag) => sql`lower(btrim(${tag}))`),
            sql`, `
          )})
        )`
      : undefined,
    escapedTagSearch
      ? sql<boolean>`exists (
          select 1 from jsonb_array_elements_text(case
            when jsonb_typeof(${projects.metadataJson}::jsonb#>'{repository_profile,tags}') = 'array'
            then ${projects.metadataJson}::jsonb#>'{repository_profile,tags}' else '[]'::jsonb end
          ) as tags(name) where tags.name ilike ${`%${escapedTagSearch}%`}
        )`
      : undefined,
  ].filter((condition): condition is SQL => !!condition);
}

/**
 * Find all projects
 */
export async function findProjects(
  db: AnyDB,
  options: ListProjectsOptions & { cursor: string }
): Promise<CursorPage<Project>>;
export async function findProjects(
  db: AnyDB,
  options?: Omit<ListProjectsOptions, 'cursor'>
): Promise<Project[]>;
export async function findProjects(
  db: AnyDB,
  options: ListProjectsOptions = {}
): Promise<Project[] | CursorPage<Project>> {
  const limit = options.limit ?? 100;

  const conditions = projectConditions(options);

  if (options.cursor !== undefined) {
    // Cursor pagination mode. A cursor holds milliseconds, so the commit time is read as such.
    const time: SQL<Date> = (
      options.sort === 'updated'
        ? sql<Date>`date_trunc('milliseconds', COALESCE(
            (SELECT max(newest.created_at) FROM transition_commits newest
              WHERE ${eq(sql`newest.project_id`, projects.projectId)}),
            ${projects.createdAt}
          ))`
        : sql<Date>`${projects.createdAt}`
    ).mapWith(projects.createdAt);
    if (options.cursor !== '') {
      const { t, k } = decodeCursor(options.cursor);
      const at = sql`${new Date(t).toISOString()}::timestamptz`;
      // Keyset: (time < t) OR (time = t AND project_id < k)
      conditions.push(or(lt(time, at), and(eq(time, at), lt(projects.projectId, k)))!);
    }

    const rows = await db
      .select({ ...getTableColumns(projects), time })
      .from(projects)
      .where(and(...conditions))
      .orderBy(desc(time), desc(projects.projectId))
      .limit(limit + 1);

    const page = toCursorPage(rows, limit, (p) => ({ t: p.time.toISOString(), k: p.projectId }));
    return { ...page, items: page.items.map(({ time: _time, ...project }) => project) };
  }

  // Legacy offset/limit mode
  const offset = options.offset ?? 0;
  return db
    .select()
    .from(projects)
    .where(and(...conditions))
    .orderBy(desc(projects.createdAt), desc(projects.projectId))
    .limit(limit)
    .offset(offset);
}

/** List active legacy projects that have not yet been assigned to a human owner. */
export async function findUnownedProjects(db: AnyDB, limit = 100): Promise<Project[]> {
  return db
    .select()
    .from(projects)
    .where(and(isNull(projects.ownerId), isNull(projects.deletedAt)))
    .orderBy(desc(projects.createdAt))
    .limit(limit);
}

/**
 * Atomically claim selected active legacy projects for one authenticated human.
 * The owner_id IS NULL predicate prevents reassignment races or operator takeover.
 */
export async function claimUnownedProjects(
  db: AnyDB,
  ownerId: string,
  namespaceId: string,
  projectIds: string[]
): Promise<Project[]> {
  if (projectIds.length === 0) return [];
  return db
    .update(projects)
    .set({ ownerId, namespaceId })
    .where(
      and(
        inArray(projects.projectId, projectIds),
        isNull(projects.ownerId),
        isNull(projects.deletedAt)
      )
    )
    .returning();
}

/**
 * Update a project
 *
 * Fix 8: Removed the preliminary read (TOCTOU). The UPDATE itself returns the
 * updated row; if 0 rows are returned the project does not exist.
 */
export async function updateProject(
  db: AnyDB,
  projectId: string,
  updates: {
    name?: string;
    metadata?: Record<string, unknown>;
    repositoryProfile?: {
      readme?: string;
      tags?: string[];
      icon?: { key: string; color: string; image?: string } | null;
    };
    providerConfig?: string | null;
    defaultProvider?: string | null;
    defaultModel?: string | null;
    extractionStyle?: {
      granularity: 'concise' | 'balanced' | 'detailed';
      quote_length: 'minimal' | 'contextual';
      update_stance: 'conservative' | 'balanced' | 'aggressive';
      tier3: 'skip' | 'extract';
    } | null;
  }
): Promise<Project | null> {
  const updateData: Partial<Omit<NewProject, 'metadataJson'>> & {
    metadataJson?: string | SQL;
  } = {};
  if (updates.name !== undefined) {
    const naming = inspectRepositoryName(updates.name);
    if (!naming.valid) throw new Error(naming.message!);
    updateData.name = naming.name;
  }
  if (updates.metadata !== undefined || updates.repositoryProfile !== undefined) {
    const metadata = { ...updates.metadata };
    delete metadata.repository_profile;
    // Evaluate against the row being updated, under PostgreSQL's row lock. A
    // read/modify/write in JS would lose concurrent edits to unrelated fields.
    const current = sql`COALESCE(${projects.metadataJson}::jsonb, '{}'::jsonb)`;
    const merged = sql`(${current} || ${JSON.stringify(metadata)}::jsonb)`;
    const profile = updates.repositoryProfile
      ? {
          ...updates.repositoryProfile,
          ...(updates.repositoryProfile.tags !== undefined
            ? { tags: normalizeCatalogTags(updates.repositoryProfile.tags) }
            : {}),
        }
      : undefined;
    const incomingProfile = sql`${JSON.stringify(profile)}::jsonb`;
    const oldProfile = sql`COALESCE(${current}->'repository_profile', '{}'::jsonb)`;
    const mergedProfile = sql`(${oldProfile} || ${incomingProfile})`;
    const storedTags = sql`case when jsonb_typeof(${oldProfile}->'tags') = 'array'
      then ${oldProfile}->'tags' else '[]'::jsonb end`;
    const profileWithTags =
      profile?.tags === undefined
        ? mergedProfile
        : sql`jsonb_set(${mergedProfile}, '{tags}', coalesce((
            select jsonb_agg(coalesce((
              select btrim(prior.name) from jsonb_array_elements_text(${storedTags})
                with ordinality as prior(name, position)
              where lower(btrim(prior.name)) = lower(incoming.name)
              order by prior.position limit 1
            ), incoming.name) order by incoming.position)
            from jsonb_array_elements_text(${incomingProfile}->'tags')
              with ordinality as incoming(name, position)
          ), '[]'::jsonb))`;
    updateData.metadataJson = updates.repositoryProfile
      ? sql`jsonb_set(${merged}, '{repository_profile}', ${profileWithTags})::text`
      : sql`${merged}::text`;
  }
  if (updates.providerConfig !== undefined) {
    updateData.providerConfig = updates.providerConfig;
  }
  if (updates.defaultProvider !== undefined) {
    updateData.defaultProvider = updates.defaultProvider;
  }
  if (updates.defaultModel !== undefined) {
    updateData.defaultModel = updates.defaultModel;
  }
  if (updates.extractionStyle !== undefined) {
    updateData.extractionStyle = updates.extractionStyle;
  }

  if (Object.keys(updateData).length === 0) return findProjectById(db, projectId);

  const save = async (tx: AnyDB) => {
    const [updated] = await tx
      .update(projects)
      .set(updateData)
      .where(and(eq(projects.projectId, projectId), isNull(projects.deletedAt)))
      .returning();
    return updated ?? null;
  };
  if (updates.repositoryProfile?.icon === undefined) return save(db);
  // Another icon replaces the logo, so its picture no longer takes space.
  return db.transaction(async (tx) => {
    const updated = await save(tx);
    if (updated) await tx.delete(projectLogos).where(eq(projectLogos.projectId, projectId));
    return updated;
  });
}

/**
 * Delete a project
 */
export async function deleteProject(db: AnyDB, projectId: string): Promise<boolean> {
  const result = await db
    .update(projects)
    .set({ deletedAt: new Date() })
    .where(and(eq(projects.projectId, projectId), isNull(projects.deletedAt)))
    .returning();

  return result.length > 0;
}

/**
 * Restore a soft-deleted project
 */
export async function restoreProject(db: AnyDB, projectId: string): Promise<Project | null> {
  const [restored] = await db
    .update(projects)
    .set({ deletedAt: null })
    .where(and(eq(projects.projectId, projectId), sql`${projects.deletedAt} IS NOT NULL`))
    .returning();

  return restored ?? null;
}

/**
 * Permanently delete a project and all project-scoped data through cascades,
 * including the trusted Decision audit ledger. Normal soft deletion preserves
 * that audit history and remains restorable. Permanent deletion also releases
 * current/historical address claims through the repository_paths foreign key.
 * The other tables below do not cascade from the project, and saved history that another
 * repository also uses stays.
 */
export async function permanentDeleteProject(
  db: AnyDB,
  projectId: string,
  options?: { onlyIfDeleted?: boolean }
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [project] = await tx
      .select({ projectId: projects.projectId })
      .from(projects)
      .where(
        and(
          eq(projects.projectId, projectId),
          options?.onlyIfDeleted ? isNotNull(projects.deletedAt) : undefined
        )
      )
      .for('update');
    if (!project) return false;
    const history = await findProjectHistory(tx, projectId);
    await tx.delete(statePresentations).where(eq(statePresentations.projectId, projectId));
    await tx.delete(leafOutputEdits).where(eq(leafOutputEdits.projectId, projectId));
    await tx.execute(sql`DELETE FROM commit_rewrites WHERE project_id = ${projectId}`);
    await tx.delete(projects).where(eq(projects.projectId, projectId));
    await tx.delete(events).where(eq(events.projectId, projectId));
    await deleteUnusedHistory(tx, history);
    return true;
  });
}

const projectListCounts = {
  conversationsCount: sql<number>`(select count(*)::int from ${conversations} where ${eq(conversations.projectId, projects.projectId)})`,
  commitsCount: sql<number>`(select count(*)::int from ${transitionCommits} where ${eq(transitionCommits.projectId, projects.projectId)})`,
  branchesCount: sql<number>`(select count(*)::int from ${branches} where ${eq(branches.projectId, projects.projectId)})`,
  outputsCount: sql<number>`0`,
};

/** Read counts for the authorized page in one database round trip. */
export async function findProjectListCounts(db: AnyDB, projectIds: string[]) {
  const rows = projectIds.length
    ? await db
        .select({ projectId: projects.projectId, ...projectListCounts })
        .from(projects)
        .where(inArray(projects.projectId, projectIds))
    : [];
  return new Map(rows.map(({ projectId, ...counts }) => [projectId, counts]));
}

/** The newest commit, named by the message its proposal was saved with. */
const projectLastChange = sql<{ message: string | null; at: string } | null>`(
  SELECT jsonb_build_object(
    'message', COALESCE(
      proposal.canonical_json::jsonb #>> '{predicate,intent,value}',
      proposal.canonical_json::jsonb #>> '{predicate,rationale,value}'
    ),
    'at', to_char(newest.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  )
  FROM (
    SELECT digest, created_at FROM transition_commits
    WHERE project_id = ${projects.projectId}
    ORDER BY created_at DESC, digest DESC LIMIT 1
  ) newest
  JOIN transition_objects saved ON saved.digest = newest.digest
  LEFT JOIN transition_objects decision
    ON decision.digest = saved.canonical_json::jsonb #>> '{decision,digest}'
  LEFT JOIN transition_objects proposal
    ON proposal.digest = decision.canonical_json::jsonb #>> '{subjects,0,digest}'
)`;

/** Larger States are left out, so one page of cards stays cheap to read. */
const COUNTED_STATE_CHARACTERS = 200_000;

/** The exact saved State at the head of main for each project, without checking its hash. */
export async function findMainStateDocuments(db: AnyDB, projectIds: string[]) {
  if (!projectIds.length) return new Map<string, { document: string; committedAt: Date }>();
  const saved = alias(transitionObjects, 'saved_commit');
  const state = alias(transitionObjects, 'saved_state');
  const rows = await db
    .select({
      projectId: branches.projectId,
      document: state.canonicalJson,
      committedAt: transitionCommits.createdAt,
    })
    .from(branches)
    .innerJoin(
      transitionCommits,
      and(
        eq(transitionCommits.projectId, branches.projectId),
        eq(transitionCommits.digest, branches.headCommitHash)
      )
    )
    .innerJoin(saved, eq(saved.digest, transitionCommits.digest))
    .innerJoin(state, eq(state.digest, sql`${saved.canonicalJson}::jsonb #>> '{result,digest}'`))
    .where(
      and(
        inArray(branches.projectId, projectIds),
        eq(branches.name, 'main'),
        sql`length(${state.canonicalJson}) <= ${COUNTED_STATE_CHARACTERS}`
      )
    );
  return new Map(
    rows.map(({ projectId, document, committedAt }) => [projectId, { document, committedAt }])
  );
}

/** Enrich the authorized page with counts and addresses from one database read. */
export async function findProjectListDetails(
  db: AnyDB,
  projectIds: string[],
  includeCounts = true
) {
  const rows = projectIds.length
    ? await db
        .select({
          projectId: projects.projectId,
          name: projects.name,
          ...repositoryAddressColumns,
          ...(includeCounts ? { counts: projectListCounts, lastChange: projectLastChange } : {}),
        })
        .from(projects)
        .leftJoin(namespaces, eq(namespaces.namespaceId, projects.namespaceId))
        .leftJoin(repositoryPaths, repositoryPathMatchesProject)
        .where(inArray(projects.projectId, projectIds))
    : [];
  return new Map(
    rows.map((row) => [
      row.projectId,
      { counts: row.counts, lastChange: row.lastChange, address: repositoryAddress(row, row) },
    ])
  );
}

export async function findProjectWithStats(
  db: AnyDB,
  projectId: string
): Promise<ProjectWithStats | null> {
  const [project] = await db
    .select({
      ...getTableColumns(projects),
      ...repositoryAddressColumns,
      stats: {
        ...projectListCounts,
        turnsCount: sql<number>`(select count(*)::int from ${turns} where ${eq(turns.projectId, projects.projectId)})`,
        draftsCount: sql<number>`(select count(*)::int from ${agentDrafts} where ${eq(agentDrafts.projectId, projects.projectId)})`,
      },
    })
    .from(projects)
    .leftJoin(namespaces, eq(namespaces.namespaceId, projects.namespaceId))
    .leftJoin(repositoryPaths, repositoryPathMatchesProject)
    .where(and(eq(projects.projectId, projectId), isNull(projects.deletedAt)))
    .limit(1);
  if (!project) return null;
  const { slug, claimedBy, resolvable, ...details } = project;
  return { ...details, address: repositoryAddress(project, { slug, claimedBy, resolvable }) };
}
