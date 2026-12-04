import { z } from '@hono/zod-openapi';
import { ContentSnapshotBodySchema } from '@t3x-dev/api-client';

// OpenAPI needs a component reference for recursion; clients validate every tree level.
const tree = z
  .strictObject({
    key: z.string(),
    slots: z.record(z.string(), z.unknown()),
    children: z.array(z.unknown()).openapi({
      type: 'array',
      items: { $ref: '#/components/schemas/ContentSnapshotTree' },
    }),
  })
  .openapi('ContentSnapshotTree');

export const contentSnapshotBodyDocument = ContentSnapshotBodySchema.extend({
  trees: z.array(tree),
});
