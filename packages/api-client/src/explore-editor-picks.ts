import * as z from 'zod';
import { PublicContentSummarySchema } from './content-snapshots';
import { PublicProjectSchema } from './explore';
import { SchemaCatalogItemSchema } from './schema-catalog';

const attribution = { reason: z.string().min(1).max(240), editor: z.string().min(1).max(80) };
export const ExploreEditorPickSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('schema'), item: SchemaCatalogItemSchema, ...attribution }),
  z.strictObject({ kind: z.literal('content'), item: PublicContentSummarySchema, ...attribution }),
  z.strictObject({ kind: z.literal('project'), item: PublicProjectSchema, ...attribution }),
]);
export const ExploreEditorPicksSchema = z.strictObject({ items: z.array(ExploreEditorPickSchema) });
export type ExploreEditorPick = z.infer<typeof ExploreEditorPickSchema>;
