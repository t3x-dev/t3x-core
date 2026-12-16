import { sql } from 'drizzle-orm';
import type { AnyDB } from '../adapters';

export type PublicCatalogTagKind = 'schemas' | 'content' | 'projects';

/** Suggestions use the same public eligibility and case-insensitive identity as exact filters. */
export async function listPublicCatalogTagSuggestions(
  db: AnyDB,
  kind: PublicCatalogTagKind,
  query = '',
  limit = 20
): Promise<string[]> {
  const candidates =
    kind === 'schemas'
      ? sql`select btrim(tag.value) as tag, artifact.created_at as created_at, tag.position
          from yschema_artifacts as artifact
          cross join lateral jsonb_array_elements_text(artifact.tags) with ordinality as tag(value, position)
          where artifact.owner_project_id is null
            and artifact.visibility in ('official', 'community')
            and artifact.lifecycle_status = 'active' and artifact.archived_at is null
            and artifact.kind in ('core', 'module', 'schema')
            and exists (select 1 from yschema_artifact_versions as version
              where version.artifact_id = artifact.artifact_id
                and version.status in ('active', 'published'))`
      : kind === 'content'
        ? sql`select btrim(tag.value) as tag, snapshot.published_at as created_at, tag.position
            from content_snapshots as snapshot
            cross join lateral jsonb_array_elements_text(snapshot.tags) with ordinality as tag(value, position)
            where snapshot.withdrawn_at is null`
        : sql`select btrim(tag.value) as tag, project.created_at as created_at, tag.position
            from projects as project
            cross join lateral jsonb_array_elements_text(case
              when jsonb_typeof(coalesce(project.metadata_json, '{}')::jsonb#>'{repository_profile,tags}') = 'array'
              then coalesce(project.metadata_json, '{}')::jsonb#>'{repository_profile,tags}'
              else '[]'::jsonb end) with ordinality as tag(value, position)
            where project.visibility = 'public' and project.deleted_at is null`;
  const pattern = `%${query.trim().replace(/[\\%_]/g, '\\$&')}%`;
  const rows = (await db.execute(sql`
    with candidates as (${candidates})
    select tag from (
      select distinct on (lower(tag)) tag, lower(tag) as identity
      from candidates
      where tag <> '' and tag ilike ${pattern}
      order by lower(tag), created_at, position
    ) as first_spelling
    order by identity
    limit ${Math.min(Math.max(limit, 1), 50)}
  `)) as Array<{ tag: string }>;
  return rows.map((row) => row.tag);
}
