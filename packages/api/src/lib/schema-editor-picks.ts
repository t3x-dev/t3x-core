import { SchemaCatalogItemSchema } from '@t3x-dev/api-client';
import { type AnyDB, listYSchemaCatalogReleases } from '@t3x-dev/storage';

/** Reviewed editorial order. Pin content; never infer endorsement from tags or popularity. */
export const schemaEditorPicks = [
  {
    canonicalName: 't3x/trip-plan',
    version: '1.1.0',
    hash: 'sha256:96adc431e78a450133e89ce876b4ac252e9a951551dd4e96729bb86bd2686711',
    reason: 'Agree on days, bookings and budget before anyone pays.',
    editor: 'T3X',
    selectedAt: '2026-12-30',
  },
  {
    canonicalName: 't3x/product-plan',
    version: '1.1.0',
    hash: 'sha256:4af8bf15e3724bf848b1e9b59045463ac1b704fc7366b4a953928e1ceeaba091',
    reason: 'Give every requirement a test that anyone can check.',
    editor: 'T3X',
    selectedAt: '2026-12-30',
  },
  {
    canonicalName: 't3x/weekly-meeting',
    version: '1.1.0',
    hash: 'sha256:a924272fd23254974ff3b6a8272c8e40b4d5f79d0e0af9fb87763d8887c7a3cb',
    reason: 'Keep decisions and actions from every week in one place.',
    editor: 'T3X',
    selectedAt: '2026-12-30',
  },
  {
    canonicalName: 't3x/agent-skill',
    version: '1.0.0',
    hash: 'sha256:4579108f6f3d1e3df9d09610dc84adba9aac88e2c069e9a37f9f9c6a76fdab94',
    reason: 'Teach an AI agent one job, with the checks that prove it.',
    editor: 'T3X',
    selectedAt: '2026-12-30',
  },
  {
    canonicalName: 't3x/docker-compose',
    version: '1.0.0',
    hash: 'sha256:a378e0583d08b2924f1af09881c3ef971956bf4c21ee5ee60f411cde310bfbbc',
    reason: 'Review a web app and its database before you start them.',
    editor: 'T3X',
    selectedAt: '2026-12-30',
  },
  {
    canonicalName: 't3x/kubernetes-app',
    version: '1.0.0',
    hash: 'sha256:6c9ca2bcf5fd5e0e1f811cebcd75bd012d1e424e5703a609e41fcff078b8a56b',
    reason: 'Start from health checks, limits and safe defaults.',
    editor: 'T3X',
    selectedAt: '2026-12-30',
  },
] as const;

export async function readSchemaEditorPicks(db: AnyDB, limit = 12, registryOnly = false) {
  const items = [];
  for (const pick of schemaEditorPicks.slice(0, 12)) {
    if (items.length >= Math.min(limit, 12)) break;
    // Public visibility and lifecycle are filtered in storage, even for signed-in viewers.
    const page = await listYSchemaCatalogReleases(db, {
      registry_only: registryOnly,
      canonical_name: pick.canonicalName,
      exact_version: pick.version,
      exact_hash: pick.hash,
      limit: 1,
    });
    const item = page.items[0];
    if (item)
      items.push(
        SchemaCatalogItemSchema.parse({
          ...item,
          editorial: {
            reason: pick.reason,
            editor: pick.editor,
            selectedAt: pick.selectedAt,
          },
        })
      );
  }
  return { items, next_cursor: null, has_more: false };
}
