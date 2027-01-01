import * as z from 'zod';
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
    /** The one address of this project, for every reader. */
    path: z.string().nullable(),
    /** Only when the owner shares values. Null when main is empty or too large to count. */
    fields: z.number().int().nonnegative().nullable(),
    updatedAt: z.string().nullable(),
  })
  .strict();
export const PublicProjectDetailSchema = PublicProjectSchema.extend({
  readme: z.string(),
  access: z
    .object({
      readable: z.array(z.enum(['overview', 'published-schemas', 'state', 'branches', 'history'])),
      actions: z.array(z.enum(['edit-repository', 'open-settings'])),
    })
    .strict(),
});
export type PublicTreeNode = {
  key: string;
  slots: Record<string, unknown>;
  children: PublicTreeNode[];
};
const publicTree: z.ZodType<PublicTreeNode> = z.lazy(() =>
  z.object({
    key: z.string(),
    slots: z.record(z.string(), z.unknown()),
    children: z.array(publicTree),
  })
);
const PublicCommitSchema = z.strictObject({
  hash: z.string(),
  message: z.string().nullable(),
  operations: z.number().int().nonnegative(),
  changed_paths: z.array(z.string()).optional(),
  who: z.string().nullable(),
  at: z.string(),
});
/** What a public project shows at its own address to people without access. */
export const PublicRepositorySchema = z.strictObject({
  project: PublicProjectSchema,
  readme: z.string(),
  /** Null when the owner shares only the introduction. */
  values: z
    .strictObject({
      content: z
        .strictObject({
          trees: z.array(publicTree),
          rootValues: z.record(z.string(), z.unknown()).optional(),
          schemaRoot: z.string().optional(),
        })
        .nullable(),
      schema: z
        .strictObject({
          name: z.string().nullable(),
          version: z.string().nullable(),
          definition: z.record(z.string(), z.unknown()),
        })
        .nullable(),
      commits: z.array(PublicCommitSchema),
      moreCommits: z.boolean(),
    })
    .nullable(),
  /** The branch that `values` shows. */
  branch: z.string(),
  /** The branches a visitor can choose. Null when only main is shared, and then also no pull requests. */
  branches: z.array(z.string()).nullable(),
  /** Visitors read the issues unless this is off. With `everyone` a signed-in visitor writes too. */
  issues: z.enum(['off', 'members', 'everyone']),
  /** What someone gets when they use this for a project of their own. Null when nothing is shared. */
  use: z
    .discriminatedUnion('kind', [
      z.strictObject({
        kind: z.literal('project'),
        projectId: z.string(),
        content: z.boolean(),
        structure: z.boolean(),
      }),
      z.strictObject({
        kind: z.literal('template'),
        name: z.string(),
        version: z.string(),
        hash: z.string(),
        title: z.string(),
        content: z.boolean(),
        structure: z.boolean(),
      }),
    ])
    .nullable(),
});
export type PublicRepository = z.infer<typeof PublicRepositorySchema>;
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
});
export type ExploreSchemaRelease = z.infer<typeof ExploreSchemaReleaseSchema>;
export type PublicProject = z.infer<typeof PublicProjectSchema>;
export type PublicProjectDetail = z.infer<typeof PublicProjectDetailSchema>;
