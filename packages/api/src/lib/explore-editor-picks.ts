import { type ExploreEditorPick, SchemaCatalogItemSchema } from '@t3x-dev/api-client';
import {
  type AnyDB,
  findProjectById,
  getRepositoryAddress,
  listPublicContentSnapshots,
  listYSchemaCatalogReleases,
} from '@t3x-dev/storage';
import type { Context } from 'hono';
import { publicCard } from './public-project-card';
import { countMainFields, sharesValues } from './public-repository';
import { schemaEditorPicks } from './schema-editor-picks';
import { resolveStudioSource } from './schema-studio';

export type ExploreEditorialSelection = { reason: string; editor: string } & (
  | { kind: 'schema'; canonicalName: string; version: string; hash: string }
  | { kind: 'content'; snapshotId: string }
  | { kind: 'project'; projectId: string }
);

/** Add a reviewed target here only when its stable public identity and editorial reason are known. */
export const exploreEditorialSelections: readonly ExploreEditorialSelection[] =
  schemaEditorPicks.map((selection) => ({ kind: 'schema', ...selection }));

async function resolvePick(
  c: Context,
  db: AnyDB,
  pick: ExploreEditorialSelection
): Promise<ExploreEditorPick | null> {
  const attribution = { reason: pick.reason, editor: pick.editor };
  if (pick.kind === 'content') {
    const page = await listPublicContentSnapshots(db, { snapshotId: pick.snapshotId, limit: 1 });
    const item = page.items[0];
    return item ? { kind: pick.kind, item, ...attribution } : null;
  }
  if (pick.kind === 'project') {
    const project = await findProjectById(db, pick.projectId);
    if (project?.visibility !== 'public') return null;
    const address = await getRepositoryAddress(db, project);
    const counts = await countMainFields(db, sharesValues(project) ? [project.projectId] : []);
    const item = publicCard(project, address, false, counts.get(project.projectId));
    return { kind: pick.kind, item, ...attribution };
  }
  const page = await listYSchemaCatalogReleases(db, {
    registry_only: true,
    canonical_name: pick.canonicalName,
    exact_version: pick.version,
    exact_hash: pick.hash,
    limit: 1,
  });
  const item = page.items[0];
  if (!item) return null;
  const release = await resolveStudioSource(c, db, {
    sourceProjectId: null,
    canonicalName: pick.canonicalName,
    version: pick.version,
    artifactHash: pick.hash,
  });
  return release
    ? { kind: pick.kind, item: SchemaCatalogItemSchema.parse(item), ...attribution }
    : null;
}

export async function readExploreEditorPicks(
  c: Context,
  db: AnyDB,
  type: 'schemas' | 'content' | 'projects' | 'all',
  selections: readonly ExploreEditorialSelection[]
) {
  const kind = { schemas: 'schema', content: 'content', projects: 'project', all: null }[type];
  const picks = selections.filter((pick) => !kind || kind === pick.kind);
  const resolved = await Promise.all(picks.map((pick) => resolvePick(c, db, pick)));
  return { items: resolved.filter((item) => item !== null) };
}
