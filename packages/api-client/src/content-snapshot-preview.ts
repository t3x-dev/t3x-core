import { z } from 'zod';

const digest = z.string().regex(/^sha256:[a-f0-9]{64}$/);

const metadata = z.strictObject({
  title: z.string().trim().min(1).max(160),
  summary: z.string().trim().max(2000),
  tags: z.array(z.string().trim().min(1).max(64)).max(24),
});

export const ContentSnapshotPreviewInputSchema = metadata.extend({ commitDigest: digest });
export type ContentSnapshotPreviewInput = z.infer<typeof ContentSnapshotPreviewInputSchema>;

export type ContentTree = { key: string; slots: Record<string, unknown>; children: ContentTree[] };
// Keep all JSON keys, including a business field literally named "__proto__".
const slots = z.custom<Record<string, unknown>>(
  (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
);
const tree: z.ZodType<ContentTree> = z.lazy(() =>
  z.strictObject({
    key: z.string(),
    slots,
    children: z.array(tree),
  })
);
export const ContentSnapshotBodySchema = z.strictObject({
  trees: z.array(tree),
  relations: z.array(z.strictObject({ from: z.string(), to: z.string(), type: z.string() })),
});
export const ContentSnapshotSchemaReleaseSchema = z.strictObject({
  canonicalName: z.string(),
  version: z.string(),
  artifactHash: digest,
});
export const ContentSnapshotPublicationSchema = metadata.extend({
  publisher: z.strictObject({ namespaceId: z.string(), slug: z.string() }),
  bodyFormat: z.literal('t3x.semantic-content/v1'),
  bodyHash: digest,
  body: ContentSnapshotBodySchema,
  schemaStatus: z.enum(['bound', 'unbound', 'unknown']),
  schemaRelease: ContentSnapshotSchemaReleaseSchema.nullable(),
  sourceProject: z.strictObject({ projectId: z.string(), name: z.string() }).nullable(),
});
export const ContentSnapshotPreviewSchema = z.strictObject({
  previewDigest: digest,
  publication: ContentSnapshotPublicationSchema,
});
export type ContentSnapshotPublication = z.infer<typeof ContentSnapshotPublicationSchema>;
export type ContentSnapshotPreview = z.infer<typeof ContentSnapshotPreviewSchema>;
