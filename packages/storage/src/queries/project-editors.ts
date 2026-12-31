import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import { branches, projects } from '../schema';

/** The rule that T3X adds to main by itself. It counts only while several people can edit. */
export const SHARED_MAIN_POLICY_URI = 't3x://policies/shared-main/v1';

/** For a query that has the projects table in it. */
export const severalEditors = sql`(
  SELECT count(*) FROM (
    SELECT owner_user_id AS person FROM namespaces
      WHERE namespace_id = ${projects.namespaceId} AND owner_user_id IS NOT NULL
    UNION
    SELECT principal_id FROM namespace_memberships
      WHERE namespace_id = ${projects.namespaceId} AND principal_kind = 'human'
        AND status = 'active' AND role <> 'viewer'
    UNION
    SELECT principal_id FROM project_grants
      WHERE project_id = ${projects.projectId} AND namespace_id = ${projects.namespaceId}
        AND principal_kind = 'human' AND status = 'active' AND role <> 'viewer'
        AND (expires_at IS NULL OR expires_at > now())
  ) AS people
) > 1`;

/**
 * The projects of an account, or one of them, whose branch has a commit and that several people
 * can edit. Apps and agents are not people, and somebody who can only read is not an editor.
 */
export async function listProjectsWithSeveralEditors(
  db: AnyDB,
  input: { branch: string } & ({ namespaceId: string } | { projectId: string })
): Promise<string[]> {
  const rows = await db
    .select({ projectId: projects.projectId })
    .from(projects)
    .innerJoin(
      branches,
      and(eq(branches.projectId, projects.projectId), eq(branches.name, input.branch))
    )
    .where(
      and(
        'projectId' in input
          ? eq(projects.projectId, input.projectId)
          : eq(projects.namespaceId, input.namespaceId),
        isNull(projects.deletedAt),
        isNotNull(branches.headCommitHash),
        severalEditors
      )
    );
  return rows.map((row) => row.projectId);
}
