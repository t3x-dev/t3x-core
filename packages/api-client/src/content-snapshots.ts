import * as z from 'zod';
import {
  ContentSnapshotPreviewInputSchema,
  ContentSnapshotPublicationSchema,
} from './content-snapshot-preview';

export const ConfirmContentSnapshotSchema = ContentSnapshotPreviewInputSchema.extend({
  previewDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
});
export const PublicContentSnapshotSchema = ContentSnapshotPublicationSchema.extend({
  snapshotId: z.string(),
  publishedAt: z.string(),
});
export const PublicContentSummarySchema = PublicContentSnapshotSchema.pick({
  snapshotId: true,
  publishedAt: true,
  title: true,
  summary: true,
  tags: true,
  publisher: true,
});
export const ContentSnapshotReceiptSchema = z.strictObject({
  snapshotId: z.string(),
  status: z.enum(['published', 'withdrawn']),
});
export const ManagedContentSummarySchema = PublicContentSummarySchema.extend({
  status: ContentSnapshotReceiptSchema.shape.status,
  withdrawnAt: z.string().nullable(),
});
export const PublicContentPageSchema = z.strictObject({
  items: z.array(PublicContentSummarySchema),
  next_cursor: z.string().nullable(),
  has_more: z.boolean(),
});
export const ManagedContentPageSchema = PublicContentPageSchema.extend({
  items: z.array(ManagedContentSummarySchema),
});
export type PublicContentSnapshot = z.infer<typeof PublicContentSnapshotSchema>;
export type PublicContentSummary = z.infer<typeof PublicContentSummarySchema>;
export type ManagedContentSummary = z.infer<typeof ManagedContentSummarySchema>;
