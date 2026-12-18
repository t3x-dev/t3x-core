import { z } from 'zod';
import { PublicContentSummarySchema } from './content-snapshots';
import { RepositoryIconSchema } from './repository-profile.js';
import { SchemaCatalogItemSchema } from './schema-catalog.js';
import { SchemaNodeProvenanceSchema } from './schema-provenance';

/** Public directory projection. Never includes arbitrary repository metadata or State. */
export const PublicProjectSchema = z
  .object({
    projectId: z.string(),
    name: z.string(),
    namespace: z.string().nullable(),
    description: z.string(),
    tags: z.array(z.string()),
    icon: RepositoryIconSchema.nullable().optional(),
    createdAt: z.string(),
    repositoryPath: z.string().nullable(),
  })
  .strict();
export const PublicProjectDetailSchema = PublicProjectSchema.extend({
  readme: z.string(),
  access: z
    .object({
      readable: z.array(
        z.enum([
          'overview',
          'published-schemas',
          'published-content',
          'state',
          'branches',
          'history',
        ])
      ),
      actions: z.array(z.enum(['edit-repository', 'open-settings'])),
    })
    .strict(),
});
export const PublicProjectPageSchema = z.object({
  items: z.array(PublicProjectSchema),
  next_cursor: z.string().nullable(),
  has_more: z.boolean(),
});
export const PublicCatalogTagSuggestionsSchema = z.strictObject({ items: z.array(z.string()) });
export const SchemaTargetSchema = z.object({
  projectId: z.string(),
  name: z.string(),
  namespace: z.string().nullable(),
});
export const SchemaTargetPageSchema = z.object({
  items: z.array(SchemaTargetSchema),
  next_cursor: z.string().nullable(),
  has_more: z.boolean(),
});
export const ExploreSchemaReleaseSchema = z.object({
  item: SchemaCatalogItemSchema,
  artifactHash: z.string(),
  readme: z.string().nullable(),
  manifest: z.record(z.string(), z.unknown()),
  nodeProvenance: SchemaNodeProvenanceSchema.optional(),
  contentCases: z
    .array(
      PublicContentSummarySchema.extend({
        sourceProject: z.strictObject({ projectId: z.string(), name: z.string() }).nullable(),
      })
    )
    .default([]),
});
export type ExploreSchemaRelease = z.infer<typeof ExploreSchemaReleaseSchema>;
export type PublicProject = z.infer<typeof PublicProjectSchema>;
export type PublicProjectDetail = z.infer<typeof PublicProjectDetailSchema>;
