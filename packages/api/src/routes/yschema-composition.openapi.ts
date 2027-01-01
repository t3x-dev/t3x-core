import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import {
  SchemaCatalogCollectionsSchema,
  SchemaCatalogPageSchema,
  SchemaEvolutionImpactSchema,
  SchemaReleasePresentationReferenceSchema,
  StatePresentationSchema,
  WorkspaceSchemaPendingSchema,
} from '@t3x-dev/api-client';
import { createStatePresentation, normalizeCatalogTags } from '@t3x-dev/application';
import {
  type AnyDB,
  ConflictError,
  decodeCursor,
  findNamespaceById,
  findProjectById,
  findStatePresentation,
  findWorkspaceDraft,
  getVerifiedTransitionCommitGraph,
  listProjectYSchemaVersionHistory,
  listYSchemaArtifactVersions,
  listYSchemaCatalogReleases,
  publishYSchemaArtifactVersion,
  saveWorkspaceSchemaPreparation,
  updateYSchemaArtifactIdentity,
} from '@t3x-dev/storage';
import {
  builtInYSchemaModules,
  compileYSchemaComposition,
  compileYSchemaCompositionV2,
  diffYSchemas,
  type NodeSchema,
  normalizeYSchemaObject,
  type PublishedYSchemaBlueprintV1,
  sha256CompositionValue,
  type YSchemaCompositionDraft,
  type YSchemaCompositionDraftV2,
  type YSchemaCoreArtifact,
} from '@t3x-dev/yschema';
import type { Context } from 'hono';
import { getDB } from '../lib/db';
import { errorResponse, zodErrorHook } from '../lib/errors';
import { assertNamespaceAccess } from '../lib/namespace-access';
import { assertProjectAccess } from '../lib/project-access';
import { timeRepositoryRead } from '../lib/repository-read-timing';
import { libraryOnlyNames, retiredStarterNames } from '../lib/schema-ecosystem-starters';
import { readSchemaEditorPicks } from '../lib/schema-editor-picks';
import { assessWorkspaceSchemaImpact } from '../lib/schema-evolution-impact';
import {
  compositionPublicationSources,
  publicSchemaOrigins,
  publicSchemaRenderPlan,
} from '../lib/schema-node-provenance';
import { resolveSchemaPublisher } from '../lib/schema-publisher';
import { SchemaSourceUnavailableError } from '../lib/schema-studio';
import { StudioError } from '../lib/studio-error';
import { savePendingWorkspaceSchema } from '../lib/workspace-schema-pending';
import {
  artifactViewToManifest,
  resolveCompositionArtifacts,
  resolveCompositionArtifactsV2,
} from '../lib/yschema-artifact-registry';
import { pinoLogger } from '../middleware/logger';
import { ErrorResponseSchema, SuccessResponseSchema } from '../schemas/common';

const ArtifactReferenceSchema = z.object({
  canonicalName: z.string().min(1),
  version: z.string().min(1),
  hash: z.string().optional(),
});

const CompositionModuleReferenceSchema = ArtifactReferenceSchema.extend({
  order: z.number().int().positive(),
  slot: z.string().min(1).optional(),
});

const YSchemaFamilySchema = z.enum(['esphome-device', 'prd', 'prompt', 'skill']);

const YSchemaCompositionV1Schema = z
  .strictObject({
    apiVersion: z.literal('t3x.dev/yschema-composition/v1'),
    id: z.string().min(1),
    revision: z.number().int().nonnegative(),
    family: YSchemaFamilySchema,
    status: z.literal('draft'),
    core: ArtifactReferenceSchema,
    modules: z.array(CompositionModuleReferenceSchema),
  })
  .superRefine((composition, context) => {
    const moduleNames = new Set<string>();
    const orders = new Set<number>();
    composition.modules.forEach((module, index) => {
      if (moduleNames.has(module.canonicalName)) {
        context.addIssue({
          code: 'custom',
          path: ['modules', index, 'canonicalName'],
          message: `Module ${module.canonicalName} is selected more than once.`,
        });
      }
      moduleNames.add(module.canonicalName);
      if (orders.has(module.order)) {
        context.addIssue({
          code: 'custom',
          path: ['modules', index, 'order'],
          message: `Order ${module.order} is assigned more than once.`,
        });
      }
      orders.add(module.order);
    });
  })
  .openapi('YSchemaCompositionV1');

const CompositionModuleReferenceV2Schema = ArtifactReferenceSchema.extend({
  presentationOrder: z.number().int().nonnegative(),
});

const YSchemaCompositionV2Schema = z
  .strictObject({
    apiVersion: z.literal('t3x.dev/yschema-composition/v2'),
    id: z.string().min(1),
    revision: z.number().int().nonnegative(),
    status: z.literal('draft'),
    modules: z.array(CompositionModuleReferenceV2Schema),
  })
  .superRefine((composition, context) => {
    const moduleNames = new Set<string>();
    const orders = new Set<number>();
    composition.modules.forEach((module, index) => {
      const identity = `${module.canonicalName}@${module.version}`;
      if (moduleNames.has(identity)) {
        context.addIssue({
          code: 'custom',
          path: ['modules', index, 'canonicalName'],
          message: `Module ${identity} is selected more than once.`,
        });
      }
      moduleNames.add(identity);
      if (orders.has(module.presentationOrder)) {
        context.addIssue({
          code: 'custom',
          path: ['modules', index, 'presentationOrder'],
          message: `Presentation order ${module.presentationOrder} is assigned more than once.`,
        });
      }
      orders.add(module.presentationOrder);
    });
  })
  .openapi('YSchemaCompositionV2');

export const YSchemaCompositionPreviewRequestSchema = z
  .union([YSchemaCompositionV1Schema, YSchemaCompositionV2Schema])
  .openapi('YSchemaCompositionPreviewRequest');

const WorkspaceCompositionParamsSchema = z.object({
  projectId: z.string().min(1),
  workspaceId: z.string().min(1),
});

const ArtifactRegistryQuerySchema = z.object({
  family: YSchemaFamilySchema.optional(),
  kind: z.enum(['core', 'module']).optional(),
  visibility: z.enum(['official', 'team', 'community', 'private']).optional(),
  search: z.string().max(120).optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(24),
});

const SaveWorkspaceCompositionRequestSchema = z
  .object({
    composition: YSchemaCompositionPreviewRequestSchema,
    if_revision: z.number().int().min(1),
  })
  .strict()
  .openapi('SaveWorkspaceYSchemaCompositionRequest');

const ApplyWorkspaceCompositionRequestSchema = z
  .object({
    if_revision: z.number().int().min(1),
    composition_revision: z.number().int().positive(),
    composition_hash: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  })
  .strict()
  .openapi('ApplyWorkspaceYSchemaCompositionRequest');

const PublishPresentationReferenceSchema = SchemaReleasePresentationReferenceSchema.omit({
  projectId: true,
});

const PublishWorkspaceCompositionRequestSchema = z
  .object({
    composition_revision: z.number().int().positive(),
    composition_hash: z.string().regex(/^sha256:[a-f0-9]{64}$/),
    canonical_name: z
      .string()
      .min(3)
      .max(160)
      .regex(/^[a-z0-9][a-z0-9._/-]*[a-z0-9]$/),
    version: z.string().regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?$/),
    title: z.string().trim().min(1).max(80),
    description: z.string().trim().max(500).optional(),
    release_notes: z.string().trim().max(1000).optional(),
    visibility: z.literal('community'),
    license: z
      .enum(['Apache-2.0', 'MIT', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', 'CC0-1.0'])
      .optional(),
    presentation_ref: PublishPresentationReferenceSchema.optional(),
    tags: z.array(z.string().trim().max(80)).max(40).optional(),
  })
  .strict()
  .openapi('PublishWorkspaceYSchemaCompositionRequest');

const CompositionIssueSchema = z
  .object({
    code: z.string(),
    message: z.string(),
    blocking: z.boolean(),
    module: z.string().optional(),
    path: z.string().optional(),
    policy: z.string().optional(),
    capability: z.string().optional(),
    details: z.record(z.string(), z.any()).optional(),
  })
  .openapi('YSchemaCompositionIssue');

const CompositionSourceOriginSchema = z.union([
  z.object({
    artifact: z.string(),
    version: z.string(),
    kind: z.enum(['core', 'module']),
  }),
  z.object({
    kind: z.literal('local'),
    contributionId: z.string(),
    revision: z.number().int().nonnegative(),
  }),
]);

const CompositionOriginSchema = z.union([
  CompositionSourceOriginSchema,
  z.object({
    kind: z.literal('derived'),
    sources: z.array(CompositionSourceOriginSchema),
  }),
]);

const CompositionPreviewResponseSchema = z
  .object({
    schema: z.any(),
    renderPlan: z.array(
      z.object({
        artifact: z.string(),
        version: z.string(),
        order: z.number().int().nonnegative(),
        slot: z.string(),
        nodePaths: z.array(z.string()),
      })
    ),
    originsByPath: z.record(z.string(), CompositionOriginSchema),
    report: z.object({
      valid: z.boolean(),
      mode: z.enum(['open', 'governed']).optional(),
      issues: z.array(CompositionIssueSchema),
    }),
    compiledSchemaHash: z.string(),
    compositionHash: z.string(),
    reportHash: z.string().optional(),
    impact: SchemaEvolutionImpactSchema.optional(),
  })
  .openapi('YSchemaCompositionPreviewResponse');

const WorkspaceCompositionResponseSchema = z
  .object({
    composition: YSchemaCompositionPreviewRequestSchema.nullable(),
    workspaceRevision: z.number().int().min(1),
    preview: CompositionPreviewResponseSchema.optional(),
    binding: z.record(z.string(), z.unknown()).optional(),
    pending: WorkspaceSchemaPendingSchema.optional(),
  })
  .openapi('WorkspaceYSchemaCompositionResponse');

const ArtifactRegistryResponseSchema = z
  .object({
    items: z.array(z.any()),
    next_cursor: z.string().nullable(),
    has_more: z.boolean(),
  })
  .openapi('YSchemaArtifactRegistryResponse');

const ProjectYSchemaVersionHistoryResponseSchema = z
  .object({ items: z.array(z.any()) })
  .openapi('ProjectYSchemaVersionHistoryResponse');

// Editorial collections are loose discovery aliases, never schema types or runtime authority.
const catalogCollections = [
  { id: 'infrastructure', title: 'Infrastructure', tags: ['infrastructure', 'devops', 'homelab'] },
  { id: 'ai-agents', title: 'AI & Agents', tags: ['ai', 'agents', 'evaluation'] },
  { id: 'science', title: 'Science & Research', tags: ['science', 'research'] },
  { id: 'security', title: 'Security', tags: ['security', 'detection'] },
  { id: 'devices', title: 'Devices & Automation', tags: ['devices', 'iot', 'automation'] },
  { id: 'data', title: 'Data & Visualization', tags: ['data', 'visualization'] },
  { id: 'work-life', title: 'Work & Life', tags: ['planning', 'work', 'care'] },
];
const CatalogQuerySchema = z
  .object({
    selection: z.literal('editor-picks').optional(),
    q: z.string().trim().max(200).optional(),
    canonical_name: z.string().trim().min(1).max(200).optional(),
    tags: z
      .string()
      .max(1600)
      .transform((value) =>
        value
          .split(',')
          .map((tag) => tag.trim())
          .filter(Boolean)
      )
      .pipe(z.array(z.string().max(80)).max(16))
      .optional(),
    ecosystem: z.string().trim().min(1).max(80).optional(),
    publisher: z.string().trim().min(1).max(120).optional(),
    family: z.string().trim().min(1).max(80).optional(),
    kind: z.enum(['core', 'module', 'schema']).optional(),
    format: z.enum(['json', 'yaml']).optional(),
    capability: z.string().trim().min(1).max(160).optional(),
    collection: z
      .string()
      .refine((value) => catalogCollections.some((item) => item.id === value), 'Unknown collection')
      .optional(),
    cursor: z
      .string()
      .max(2048)
      .refine((value) => {
        try {
          decodeCursor(value);
          return true;
        } catch {
          return false;
        }
      }, 'Invalid cursor')
      .optional(),
    limit: z.coerce.number().int().min(1).max(100).default(24),
  })
  .strict();
const catalogResponses = {
  200: {
    description: 'Visible published definitions, with immutable release references',
    content: {
      'application/json': { schema: SuccessResponseSchema(SchemaCatalogPageSchema) },
    },
  },
  400: {
    description: 'Invalid query or cursor',
    content: { 'application/json': { schema: ErrorResponseSchema } },
  },
  403: {
    description: 'Project access denied',
    content: { 'application/json': { schema: ErrorResponseSchema } },
  },
  404: {
    description: 'Project not found',
    content: { 'application/json': { schema: ErrorResponseSchema } },
  },
};
const catalogRoute = createRoute({
  method: 'get',
  path: '/v1/yschema/catalog',
  tags: ['YSchema'],
  summary: 'Search public published definitions without exposing manifests or draft versions',
  request: { query: CatalogQuerySchema },
  responses: catalogResponses,
});
const visitorCatalogRoute = createRoute({
  ...catalogRoute,
  path: '/v1/public/explore/catalog',
  request: {
    query: CatalogQuerySchema.extend({
      publicSourceProjectId: z.string().trim().min(1).max(256).optional(),
      group: z.literal('artifact').optional(),
      /** The Schema library also offers the building blocks that Discover leaves out. */
      view: z.literal('library').optional(),
    }),
  },
  summary: 'Read registry-published definitions available to visitors',
});
const projectCatalogRoute = createRoute({
  method: 'get',
  path: '/v1/projects/{projectId}/yschema/catalog',
  tags: ['YSchema'],
  summary: 'Search public and authorized project-owned published definitions',
  request: { params: z.object({ projectId: z.string().min(1) }), query: CatalogQuerySchema },
  responses: catalogResponses,
});
const catalogCollectionsRoute = createRoute({
  method: 'get',
  path: '/v1/yschema/catalog/collections',
  tags: ['YSchema'],
  summary: 'List official editorial tag collections; not compatibility declarations',
  responses: {
    200: {
      description: 'Editorial discovery filters',
      content: {
        'application/json': { schema: SuccessResponseSchema(SchemaCatalogCollectionsSchema) },
      },
    },
  },
});
const visitorCollectionsRoute = createRoute({
  ...catalogCollectionsRoute,
  path: '/v1/public/explore/collections',
});

const listArtifactsRoute = createRoute({
  method: 'get',
  path: '/v1/yschema/artifacts',
  tags: ['YSchema'],
  summary: 'List built-in YSchema Core and Module artifacts',
  request: { query: ArtifactRegistryQuerySchema },
  responses: {
    200: {
      description: 'Built-in artifacts available to the composition preview',
      content: {
        'application/json': { schema: SuccessResponseSchema(ArtifactRegistryResponseSchema) },
      },
    },
  },
});

const listProjectArtifactsRoute = createRoute({
  method: 'get',
  path: '/v1/projects/{projectId}/yschema/artifacts',
  tags: ['YSchema'],
  summary: 'List visible YSchema Registry artifacts for a project',
  request: {
    params: z.object({ projectId: z.string().min(1) }),
    query: ArtifactRegistryQuerySchema,
  },
  responses: {
    200: {
      description: 'Paginated official, community, team, and private Artifacts visible to project',
      content: {
        'application/json': { schema: SuccessResponseSchema(ArtifactRegistryResponseSchema) },
      },
    },
    403: {
      description: 'Project access denied',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

const listProjectVersionsRoute = createRoute({
  method: 'get',
  path: '/v1/projects/{projectId}/yschema/versions',
  tags: ['YSchema'],
  summary: 'List immutable YSchema versions published by a project',
  request: {
    params: z.object({ projectId: z.string().min(1) }),
    query: z.object({ family: YSchemaFamilySchema.optional() }),
  },
  responses: {
    200: {
      description: 'Project-owned Schema version history, newest first',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(ProjectYSchemaVersionHistoryResponseSchema),
        },
      },
    },
    403: {
      description: 'Project access denied',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

const SchemaIdentityParamsSchema = z.object({
  projectId: z.string().min(1),
  artifactId: z.string().min(1),
});

const UpdateSchemaIdentityRequestSchema = z
  .object({
    if_revision: z.number().int().positive(),
    display_name: z.string().trim().min(1).max(80).optional(),
    description: z.string().trim().max(500).optional(),
    tags: z.array(z.string().trim().max(80)).max(40).optional(),
  })
  .strict();

const updateSchemaIdentityRoute = createRoute({
  method: 'patch',
  path: '/v1/projects/{projectId}/yschemas/{artifactId}',
  tags: ['YSchema'],
  summary: 'Update mutable Schema identity metadata',
  request: {
    params: SchemaIdentityParamsSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: UpdateSchemaIdentityRequestSchema } },
    },
  },
  responses: {
    200: {
      description: 'Updated Schema identity without modifying immutable versions',
      content: { 'application/json': { schema: SuccessResponseSchema(z.any()) } },
    },
    403: {
      description: 'Project access denied',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    409: {
      description: 'Metadata revision conflict',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

const setSchemaLifecycleRoute = createRoute({
  method: 'post',
  path: '/v1/projects/{projectId}/yschemas/{artifactId}/{action}',
  tags: ['YSchema'],
  summary: 'Archive or restore a Schema identity',
  request: {
    params: SchemaIdentityParamsSchema.extend({ action: z.enum(['archive', 'restore']) }),
    body: {
      required: true,
      content: {
        'application/json': {
          schema: z.object({ if_revision: z.number().int().positive() }).strict(),
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Updated Schema lifecycle; immutable versions remain addressable',
      content: { 'application/json': { schema: SuccessResponseSchema(z.any()) } },
    },
    403: {
      description: 'Project access denied',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    409: {
      description: 'Metadata revision conflict',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

const PublicSchemaIdentityParamsSchema = z.object({
  namespaceId: z.string().min(1),
  artifactId: z.string().min(1),
});

const updatePublicSchemaIdentityRoute = createRoute({
  method: 'patch',
  path: '/v1/namespaces/{namespaceId}/yschemas/{artifactId}',
  tags: ['YSchema'],
  summary: 'Manage the catalog metadata of a namespace-owned public Schema',
  request: {
    params: PublicSchemaIdentityParamsSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: UpdateSchemaIdentityRequestSchema } },
    },
  },
  responses: {
    200: {
      description: 'Updated public Schema identity',
      content: { 'application/json': { schema: SuccessResponseSchema(z.any()) } },
    },
    403: {
      description: 'Namespace management denied',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Namespace unavailable',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    409: {
      description: 'Metadata revision conflict',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

const setPublicSchemaLifecycleRoute = createRoute({
  method: 'post',
  path: '/v1/namespaces/{namespaceId}/yschemas/{artifactId}/{action}',
  tags: ['YSchema'],
  summary: 'Archive or restore a namespace-owned public Schema',
  request: {
    params: PublicSchemaIdentityParamsSchema.extend({ action: z.enum(['archive', 'restore']) }),
    body: {
      required: true,
      content: {
        'application/json': {
          schema: z.object({ if_revision: z.number().int().positive() }).strict(),
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Updated public Schema lifecycle',
      content: { 'application/json': { schema: SuccessResponseSchema(z.any()) } },
    },
    403: {
      description: 'Namespace management denied',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Namespace unavailable',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    409: {
      description: 'Metadata revision conflict',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

const previewCompositionRoute = createRoute({
  method: 'post',
  path: '/v1/yschema/compositions/preview',
  tags: ['YSchema'],
  summary: 'Deterministically compile a YSchema Composition draft',
  request: {
    body: {
      required: true,
      content: {
        'application/json': { schema: YSchemaCompositionPreviewRequestSchema },
      },
    },
  },
  responses: {
    200: {
      description: 'Compiled schema preview and deterministic verification report',
      content: {
        'application/json': { schema: SuccessResponseSchema(CompositionPreviewResponseSchema) },
      },
    },
  },
});

const previewProjectCompositionRoute = createRoute({
  ...previewCompositionRoute,
  path: '/v1/projects/{projectId}/yschema/compositions/preview',
  summary: 'Compile a Composition using Artifacts visible to a project',
  request: {
    params: z.object({ projectId: z.string().min(1) }),
    body: previewCompositionRoute.request.body,
  },
});

const getWorkspaceCompositionRoute = createRoute({
  method: 'get',
  path: '/v1/projects/{projectId}/workspaces/{workspaceId}/schema-composition',
  tags: ['YSchema'],
  summary: 'Read a Workspace YSchema Composition draft',
  request: { params: WorkspaceCompositionParamsSchema },
  responses: {
    200: {
      description: 'Persisted Composition draft and Workspace revision',
      content: {
        'application/json': { schema: SuccessResponseSchema(WorkspaceCompositionResponseSchema) },
      },
    },
    403: {
      description: 'Project access denied',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Workspace not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    500: {
      description: 'Persisted Composition is corrupt',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

const saveWorkspaceCompositionRoute = createRoute({
  method: 'put',
  path: '/v1/projects/{projectId}/workspaces/{workspaceId}/schema-composition',
  tags: ['YSchema'],
  summary: 'Save a Workspace YSchema Composition draft',
  request: {
    params: WorkspaceCompositionParamsSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: SaveWorkspaceCompositionRequestSchema } },
    },
  },
  responses: {
    200: {
      description: 'Saved normalized Composition draft; no Commit is created',
      content: {
        'application/json': { schema: SuccessResponseSchema(WorkspaceCompositionResponseSchema) },
      },
    },
    400: {
      description: 'Composition contains an unavailable Core, Module, or slot reference',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    403: {
      description: 'Project access denied',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Workspace not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    409: {
      description: 'Workspace or Composition revision conflict',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    500: {
      description: 'Persisted Composition is corrupt',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

const applyWorkspaceCompositionRoute = createRoute({
  method: 'post',
  path: '/v1/projects/{projectId}/workspaces/{workspaceId}/schema-composition/apply',
  tags: ['YSchema'],
  summary: 'Adopt a verified Composition for Workspace preparation',
  request: {
    params: WorkspaceCompositionParamsSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: ApplyWorkspaceCompositionRequestSchema } },
    },
  },
  responses: {
    200: {
      description: 'Pending preparation saved; effective Schema and content unchanged',
      content: {
        'application/json': { schema: SuccessResponseSchema(WorkspaceCompositionResponseSchema) },
      },
    },
    403: {
      description: 'Project access denied',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Workspace or Composition not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    409: {
      description: 'Workspace revision, Composition revision, or preview hash conflict',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

const publishWorkspaceCompositionRoute = createRoute({
  method: 'post',
  path: '/v1/projects/{projectId}/workspaces/{workspaceId}/schema-composition/publish',
  tags: ['YSchema'],
  summary: 'Publish a saved Composition as a public, repository-independent Schema version',
  request: {
    params: WorkspaceCompositionParamsSchema,
    body: {
      required: true,
      content: { 'application/json': { schema: PublishWorkspaceCompositionRequestSchema } },
    },
  },
  responses: {
    200: {
      description: 'Published immutable Schema version',
      content: { 'application/json': { schema: SuccessResponseSchema(z.any()) } },
    },
    403: {
      description: 'Project access denied',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    404: {
      description: 'Workspace or Composition not found',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
    409: {
      description: 'Composition hash or immutable version conflict',
      content: { 'application/json': { schema: ErrorResponseSchema } },
    },
  },
});

export const yschemaCompositionRoutes = new OpenAPIHono({ defaultHook: zodErrorHook });
yschemaCompositionRoutes.onError((error, c) => {
  if (error instanceof SchemaSourceUnavailableError)
    return errorResponse(c, 'FORBIDDEN', error.message);
  throw error;
});

yschemaCompositionRoutes.openapi(catalogCollectionsRoute, async (c) => {
  return c.json({ success: true as const, data: { items: catalogCollections } }, 200);
});
yschemaCompositionRoutes.openapi(visitorCollectionsRoute, (c) =>
  c.json({ success: true as const, data: { items: catalogCollections } }, 200)
);
yschemaCompositionRoutes.openapi(visitorCatalogRoute, async (c) =>
  readSchemaCatalog(c, await getDB(), c.req.valid('query'), 'visitor')
);
yschemaCompositionRoutes.openapi(catalogRoute, async (c) => {
  const db = await getDB();
  return timeRepositoryRead(c, 'public_schema_catalog', () =>
    readSchemaCatalog(c, db, c.req.valid('query'))
  );
});

yschemaCompositionRoutes.openapi(projectCatalogRoute, async (c) => {
  const { projectId } = c.req.valid('param');
  const db = await getDB();
  const startedAt = performance.now();
  const access = await assertProjectAccess(c, db, projectId);
  const permissionMs = performance.now() - startedAt;
  if (access instanceof Response) {
    pinoLogger.info(
      {
        req_id: (c.var as { requestId?: string }).requestId,
        permission_ms: permissionMs,
      },
      'YSchema catalog access denied'
    );
    return access;
  }
  return readSchemaCatalog(c, db, c.req.valid('query'), { projectId, permissionMs });
});

async function readSchemaCatalog(
  c: Context,
  db: AnyDB,
  query: z.infer<typeof CatalogQuerySchema> & {
    publicSourceProjectId?: string;
    group?: 'artifact';
    view?: 'library';
  },
  scope?: 'visitor' | { projectId: string; permissionMs: number }
) {
  const project = typeof scope === 'object' ? scope : undefined;
  const registryOnly = scope === 'visitor';
  const editorPicks = query.selection === 'editor-picks';
  if (editorPicks && Object.keys(query).some((key) => !['selection', 'limit'].includes(key))) {
    return c.json(
      {
        success: false as const,
        error: { code: 'INVALID_EDITORIAL_QUERY', message: 'Use Browse to filter releases.' },
      },
      400
    );
  }

  const startedAt = performance.now();
  try {
    const data = editorPicks
      ? await readSchemaEditorPicks(db, query.limit, registryOnly)
      : SchemaCatalogPageSchema.parse(
          await listYSchemaCatalogReleases(db, {
            ...query,
            registry_only: registryOnly,
            latest_per_artifact: registryOnly && query.group === 'artifact',
            public_source_project_id: query.publicSourceProjectId,
            exclude_names: query.canonical_name
              ? undefined
              : registryOnly && query.view !== 'library'
                ? [...libraryOnlyNames, ...retiredStarterNames]
                : retiredStarterNames,
            project_id: project?.projectId,
            any_tags: catalogCollections.find((item) => item.id === query.collection)?.tags,
          })
        );
    c.header('Cache-Control', 'private, no-store');
    return c.json({ success: true as const, data }, 200);
  } finally {
    pinoLogger.info(
      {
        req_id: c.get('requestId'),
        scope: project ? 'project' : (scope ?? 'public'),
        selection: query.selection,
        permission_ms: project?.permissionMs,
        query_ms: performance.now() - startedAt,
      },
      'YSchema catalog read'
    );
  }
}

yschemaCompositionRoutes.openapi(listArtifactsRoute, async (c) => {
  const query = c.req.valid('query');
  const db = await getDB();
  const page = await listYSchemaArtifactVersions(db, {
    ...query,
    cursor: query.cursor ?? '',
  });
  return c.json(
    {
      success: true as const,
      data: {
        ...page,
        items: page.items.filter((item) => item.kind !== 'schema').map(artifactViewToManifest),
      },
    },
    200
  );
});

// @ts-expect-error - OpenAPI handler return type
yschemaCompositionRoutes.openapi(listProjectArtifactsRoute, async (c) => {
  const { projectId } = c.req.valid('param');
  const query = c.req.valid('query');
  const db = await getDB();
  const access = await assertProjectAccess(c, db, projectId);
  if (access instanceof Response) return access;
  const page = await listYSchemaArtifactVersions(db, {
    ...query,
    project_id: projectId,
    cursor: query.cursor ?? '',
  });
  return c.json(
    {
      success: true as const,
      data: {
        ...page,
        items: page.items.filter((item) => item.kind !== 'schema').map(artifactViewToManifest),
      },
    },
    200
  );
});

// @ts-expect-error - OpenAPI handler return type
yschemaCompositionRoutes.openapi(listProjectVersionsRoute, async (c) => {
  const { projectId } = c.req.valid('param');
  const { family } = c.req.valid('query');
  const db = await getDB();
  const access = await assertProjectAccess(c, db, projectId);
  if (access instanceof Response) return access;
  const [legacyItems, schemaItems] = await Promise.all([
    listProjectYSchemaVersionHistory(db, {
      project_id: projectId,
      family,
      kind: 'core',
    }),
    family
      ? Promise.resolve([])
      : listProjectYSchemaVersionHistory(db, {
          project_id: projectId,
          kind: 'schema',
        }),
  ]);
  const items = [...schemaItems, ...legacyItems].sort(
    (left, right) => right.createdAt.getTime() - left.createdAt.getTime()
  );
  return c.json(
    { success: true as const, data: { items: items.map(artifactViewToManifest) } },
    200
  );
});

yschemaCompositionRoutes.openapi(updateSchemaIdentityRoute, async (c) => {
  const { projectId, artifactId } = c.req.valid('param');
  const input = c.req.valid('json');
  const db = await getDB();
  const access = await assertProjectAccess(c, db, projectId, 'project:edit');
  if (access instanceof Response) return access;
  const updated = await updateYSchemaArtifactIdentity(db, {
    artifact_id: artifactId,
    project_id: projectId,
    if_revision: input.if_revision,
    display_name: input.display_name,
    description: input.description,
    tags: input.tags ? projectSchemaTags(input.tags) : undefined,
  });
  if (!updated) {
    return errorResponse(c, 'CONFLICT', 'Schema metadata changed or the Schema is unavailable.');
  }
  return c.json({ success: true as const, data: artifactViewToManifest(updated) }, 200);
});

yschemaCompositionRoutes.openapi(setSchemaLifecycleRoute, async (c) => {
  const { projectId, artifactId, action } = c.req.valid('param');
  const input = c.req.valid('json');
  const db = await getDB();
  const access = await assertProjectAccess(c, db, projectId, 'project:edit');
  if (access instanceof Response) return access;
  const updated = await updateYSchemaArtifactIdentity(db, {
    artifact_id: artifactId,
    project_id: projectId,
    if_revision: input.if_revision,
    lifecycle_status: action === 'archive' ? 'archived' : 'active',
  });
  if (!updated) {
    return errorResponse(c, 'CONFLICT', 'Schema metadata changed or the Schema is unavailable.');
  }
  return c.json({ success: true as const, data: artifactViewToManifest(updated) }, 200);
});

yschemaCompositionRoutes.openapi(updatePublicSchemaIdentityRoute, async (c) => {
  const { namespaceId, artifactId } = c.req.valid('param');
  const input = c.req.valid('json');
  const db = await getDB();
  const namespace = await findNamespaceById(db, namespaceId);
  if (!namespace) return errorResponse(c, 'NOT_FOUND', 'Namespace unavailable.');
  const access = await assertNamespaceAccess(c, db, namespace, 'namespace:update');
  if (access instanceof Response) return access;
  const updated = await updateYSchemaArtifactIdentity(db, {
    artifact_id: artifactId,
    publisher_namespace_id: namespaceId,
    if_revision: input.if_revision,
    display_name: input.display_name,
    description: input.description,
    tags: input.tags ? normalizeCatalogTags(input.tags) : undefined,
  });
  if (!updated)
    return errorResponse(c, 'CONFLICT', 'Schema metadata changed or the Schema is unavailable.');
  return c.json({ success: true as const, data: artifactViewToManifest(updated) }, 200);
});

yschemaCompositionRoutes.openapi(setPublicSchemaLifecycleRoute, async (c) => {
  const { namespaceId, artifactId, action } = c.req.valid('param');
  const input = c.req.valid('json');
  const db = await getDB();
  const namespace = await findNamespaceById(db, namespaceId);
  if (!namespace) return errorResponse(c, 'NOT_FOUND', 'Namespace unavailable.');
  const access = await assertNamespaceAccess(c, db, namespace, 'namespace:update');
  if (access instanceof Response) return access;
  const updated = await updateYSchemaArtifactIdentity(db, {
    artifact_id: artifactId,
    publisher_namespace_id: namespaceId,
    if_revision: input.if_revision,
    lifecycle_status: action === 'archive' ? 'archived' : 'active',
  });
  if (!updated)
    return errorResponse(c, 'CONFLICT', 'Schema metadata changed or the Schema is unavailable.');
  return c.json({ success: true as const, data: artifactViewToManifest(updated) }, 200);
});

yschemaCompositionRoutes.openapi(previewCompositionRoute, async (c) => {
  const composition = c.req.valid('json');
  const db = await getDB();
  if (composition.apiVersion === 't3x.dev/yschema-composition/v2') {
    const modules = await resolveCompositionArtifactsV2(
      db,
      composition as YSchemaCompositionDraftV2,
      undefined,
      c
    );
    const result = await compileYSchemaCompositionV2({
      composition: composition as YSchemaCompositionDraftV2,
      modules,
    });
    return c.json({ success: true as const, data: result }, 200);
  }
  const artifacts = await resolveCompositionArtifacts(db, composition, undefined, c);
  const result = await compileYSchemaComposition({
    composition,
    ...artifacts,
  });
  return c.json({ success: true as const, data: result }, 200);
});

// @ts-expect-error - OpenAPI handler return type
yschemaCompositionRoutes.openapi(previewProjectCompositionRoute, async (c) => {
  const { projectId } = c.req.valid('param');
  const composition = c.req.valid('json');
  const db = await getDB();
  const access = await assertProjectAccess(c, db, projectId);
  if (access instanceof Response) return access;
  if (composition.apiVersion === 't3x.dev/yschema-composition/v2') {
    const modules = await resolveCompositionArtifactsV2(
      db,
      composition as YSchemaCompositionDraftV2,
      projectId,
      c
    );
    const result = await compileYSchemaCompositionV2({
      composition: composition as YSchemaCompositionDraftV2,
      modules,
    });
    return c.json({ success: true as const, data: result }, 200);
  }
  const artifacts = await resolveCompositionArtifacts(db, composition, projectId, c);
  const result = await compileYSchemaComposition({ composition, ...artifacts });
  return c.json({ success: true as const, data: result }, 200);
});

yschemaCompositionRoutes.openapi(getWorkspaceCompositionRoute, async (c) => {
  const { projectId, workspaceId } = c.req.valid('param');
  const db = await getDB();
  const access = await assertProjectAccess(c, db, projectId);
  if (access instanceof Response) return access;

  const draft = await findWorkspaceDraft(db, projectId, workspaceId);
  if (!draft?.workspace_state) {
    return errorResponse(c, 'WORKSPACE_NOT_FOUND', `Workspace not found: ${workspaceId}`);
  }

  const parsed = parsePersistedComposition(draft.workspace_state.schemaComposition);
  if (!parsed.ok) {
    return errorResponse(
      c,
      'DATABASE_ERROR',
      `Workspace ${workspaceId} contains an invalid YSchema Composition draft.`,
      { issues: parsed.issues }
    );
  }

  return c.json(
    {
      success: true as const,
      data: {
        composition: parsed.composition,
        workspaceRevision: draft.revision,
      },
    },
    200
  );
});

yschemaCompositionRoutes.openapi(saveWorkspaceCompositionRoute, async (c) => {
  const { projectId, workspaceId } = c.req.valid('param');
  const { composition, if_revision: ifRevision } = c.req.valid('json');
  const db = await getDB();
  const access = await assertProjectAccess(c, db, projectId, 'project:edit');
  if (access instanceof Response) return access;

  const draft = await findWorkspaceDraft(db, projectId, workspaceId);
  if (!draft?.workspace_state) {
    return errorResponse(c, 'WORKSPACE_NOT_FOUND', `Workspace not found: ${workspaceId}`);
  }

  const current = parsePersistedComposition(draft.workspace_state.schemaComposition);
  if (!current.ok) {
    return errorResponse(
      c,
      'DATABASE_ERROR',
      `Workspace ${workspaceId} contains an invalid YSchema Composition draft.`,
      { issues: current.issues }
    );
  }

  const expectedCompositionRevision = current.composition?.revision ?? 0;
  if (composition.revision !== expectedCompositionRevision) {
    return errorResponse(
      c,
      'CONFLICT',
      `Composition revision conflict: expected ${expectedCompositionRevision}, received ${composition.revision}.`,
      { expectedRevision: expectedCompositionRevision }
    );
  }

  const openModules =
    composition.apiVersion === 't3x.dev/yschema-composition/v2'
      ? await resolveCompositionArtifactsV2(
          db,
          composition as YSchemaCompositionDraftV2,
          projectId,
          c
        )
      : undefined;
  const artifacts =
    composition.apiVersion === 't3x.dev/yschema-composition/v1'
      ? await resolveCompositionArtifacts(db, composition as YSchemaCompositionDraft, projectId, c)
      : undefined;
  const normalized = normalizeComposition(
    composition as YSchemaCompositionDraft | YSchemaCompositionDraftV2,
    expectedCompositionRevision + 1,
    artifacts?.modules
  );
  const preview =
    normalized.apiVersion === 't3x.dev/yschema-composition/v2'
      ? await compileYSchemaCompositionV2({ composition: normalized, modules: openModules ?? [] })
      : await compileYSchemaComposition({
          composition: normalized,
          ...(artifacts as NonNullable<typeof artifacts>),
        });
  const invalidReference = preview.report.issues.find((issue) =>
    ['ARTIFACT_HASH_MISMATCH', 'CORE_INCOMPATIBLE', 'MODULE_NOT_FOUND', 'SLOT_NOT_FOUND'].includes(
      issue.code
    )
  );
  if (invalidReference) {
    return errorResponse(c, 'VALIDATION_FAILED', invalidReference.message, {
      issueCode: invalidReference.code,
    });
  }

  const impact = await assessWorkspaceSchemaImpact(
    db,
    projectId,
    workspaceId,
    draft.workspace_state,
    preview.schema,
    preview.report.valid
  );

  try {
    const saved = await saveWorkspaceSchemaPreparation(db, {
      projectId,
      workspaceId,
      expectedRevision: ifRevision,
      schemaComposition: normalized,
    });
    return c.json(
      {
        success: true as const,
        data: {
          composition: normalized,
          workspaceRevision: saved.revision,
          preview: { ...preview, impact },
        },
      },
      200
    );
  } catch (error) {
    if (error instanceof StudioError) return errorResponse(c, error.code, error.message);
    if (error instanceof ConflictError) {
      return errorResponse(c, 'CONFLICT', error.message, { expectedRevision: ifRevision });
    }
    throw error;
  }
});

yschemaCompositionRoutes.openapi(publishWorkspaceCompositionRoute, async (c) => {
  const { projectId, workspaceId } = c.req.valid('param');
  const input = c.req.valid('json');
  const db = await getDB();
  const access = await assertProjectAccess(c, db, projectId, 'project:edit');
  if (access instanceof Response) return access;
  let publisherNamespaceId: string;
  try {
    publisherNamespaceId = await resolveSchemaPublisher(c, db, projectId);
  } catch (error) {
    if (error instanceof StudioError) return errorResponse(c, error.code, error.message);
    throw error;
  }

  let presentationRef: z.infer<typeof SchemaReleasePresentationReferenceSchema> | undefined;
  const publicProject = (await findProjectById(db, projectId))?.visibility === 'public';
  if (input.presentation_ref) {
    const reference = input.presentation_ref;
    const graph = await getVerifiedTransitionCommitGraph(db, projectId, reference.commitDigest);
    if (!graph)
      return errorResponse(c, 'COMMIT_NOT_FOUND', 'Introduction commit not found in this project');
    const row = await findStatePresentation(db, projectId, reference.commitDigest);
    if (!row) return errorResponse(c, 'NOT_FOUND', 'No introduction is published for this commit');
    try {
      const saved = StatePresentationSchema.parse({
        digest: row.presentationDigest,
        document: row.document,
      });
      const verified = createStatePresentation({
        ...saved.document,
        avatarPath: saved.document.avatarPath ?? undefined,
      });
      if (
        verified.digest !== row.presentationDigest ||
        verified.digest !== reference.presentationDigest
      ) {
        throw new Error('Introduction digest mismatch');
      }
      if (
        reference.coverPath &&
        !verified.document.resources.some((resource) => resource.path === reference.coverPath)
      ) {
        return errorResponse(
          c,
          'INVALID_REQUEST',
          'Cover must reference an image in this introduction'
        );
      }
    } catch {
      return errorResponse(c, 'HASH_CONFLICT', 'Introduction failed integrity verification');
    }
    presentationRef = { projectId, ...reference };
  }

  const draft = await findWorkspaceDraft(db, projectId, workspaceId);
  if (!draft?.workspace_state) {
    return errorResponse(c, 'WORKSPACE_NOT_FOUND', `Workspace not found: ${workspaceId}`);
  }
  const persisted = parsePersistedComposition(draft.workspace_state.schemaComposition);
  if (!persisted.ok) {
    return errorResponse(
      c,
      'DATABASE_ERROR',
      `Workspace ${workspaceId} contains an invalid YSchema Composition draft.`,
      { issues: persisted.issues }
    );
  }
  if (!persisted.composition) {
    return errorResponse(c, 'NOT_FOUND', `Workspace ${workspaceId} has no saved Composition.`);
  }
  if (persisted.composition.apiVersion === 't3x.dev/yschema-composition/v2') {
    if (persisted.composition.revision !== input.composition_revision) {
      return errorResponse(
        c,
        'CONFLICT',
        `Composition revision conflict: expected ${persisted.composition.revision}, received ${input.composition_revision}.`,
        { expectedRevision: persisted.composition.revision }
      );
    }
    const modules = await resolveCompositionArtifactsV2(db, persisted.composition, projectId, c);
    const preview = await compileYSchemaCompositionV2({
      composition: persisted.composition,
      modules,
    });
    if (preview.compositionHash !== input.composition_hash) {
      return errorResponse(
        c,
        'CONFLICT',
        'Composition preview is stale. Compile the saved revision again before publishing it.',
        { expectedCompositionHash: preview.compositionHash }
      );
    }
    if (!preview.report.valid) {
      return errorResponse(
        c,
        'REVIEW_REQUIRED',
        'Composition has blocking verification issues and cannot be published.',
        { issues: preview.report.issues }
      );
    }
    const impact = await assessWorkspaceSchemaImpact(
      db,
      projectId,
      workspaceId,
      draft.workspace_state,
      preview.schema
    );
    if (!impact.canPublish)
      return errorResponse(
        c,
        'REVIEW_REQUIRED',
        'Resolve the Schema content impact before publishing.',
        { impact }
      );
    const modulesByIdentity = new Map(
      modules.map((module) => [`${module.canonicalName}@${module.version}`, module])
    );
    const pinnedModules = await Promise.all(
      persisted.composition.modules.map(async (reference) => {
        const module = modulesByIdentity.get(`${reference.canonicalName}@${reference.version}`);
        if (!module) throw new Error(`Resolved Module is missing: ${reference.canonicalName}`);
        return {
          ...reference,
          hash: reference.hash ?? (await sha256CompositionValue(module)),
        };
      })
    );
    const schema = normalizeYSchemaObject({
      ...preview.schema,
      name: input.canonical_name,
      version: input.version,
      description: input.description || preview.schema.description,
    });
    const schemaHash = await sha256CompositionValue(schema);
    const attribution = await compositionPublicationSources(
      c,
      db,
      projectId,
      draft.workspace_state,
      preview.schema,
      preview.originsByPath,
      persisted.composition.modules
    );
    const schemaTags = projectSchemaTags(input.tags, 'community');
    const comparison = await findCompositionComparison({
      canonicalName: input.canonical_name,
      compositionId: persisted.composition.id,
      compositionRevision: persisted.composition.revision,
      db,
      projectId,
      schema,
    });
    const manifest: Omit<PublishedYSchemaBlueprintV1, 'registry'> & {
      registry: Record<string, unknown>;
    } = {
      apiVersion: 't3x.dev/yschema-blueprint/v1',
      canonicalName: input.canonical_name,
      version: input.version,
      title: input.title,
      description: input.description || `Published from ${persisted.composition.id}.`,
      status: 'published',
      source: 'community',
      license: input.license ?? 'Apache-2.0',
      tags: schemaTags,
      blueprint: {
        compositionApiVersion: persisted.composition.apiVersion,
        compositionId: persisted.composition.id,
        compositionRevision: persisted.composition.revision,
        modules: pinnedModules.filter((ref) =>
          attribution.sources.some(
            (source) => source.canonicalName === ref.canonicalName && source.version === ref.version
          )
        ),
      },
      schema,
      registry: {
        origin: 'composition',
        publisherNamespaceId,
        ...(publicProject ? { sourceProjectId: projectId } : {}),
        ...(publicProject && presentationRef ? { presentationRef } : {}),
        compilerVersion: 'yschema-v2',
        compositionHash: preview.compositionHash,
        compiledSchemaHash: preview.compiledSchemaHash,
        reportHash: preview.reportHash,
        schemaHash,
        renderPlan: publicSchemaRenderPlan(preview.renderPlan, attribution.sources),
        originsByPath: publicSchemaOrigins(preview.originsByPath, attribution.sources),
        nodeProvenance: attribution.nodeProvenance,
        releaseNotes: input.release_notes ?? '',
        ...(comparison ? { comparison } : {}),
      },
    };
    const artifactHash = await sha256CompositionValue(manifest);
    try {
      const published = await publishYSchemaArtifactVersion(db, {
        artifact_id: yschemaArtifactId(input.canonical_name),
        artifact_version_id: yschemaArtifactVersionId(input.canonical_name, input.version),
        canonical_name: input.canonical_name,
        family: 'open',
        kind: 'schema',
        display_name: input.title,
        description: input.description ?? '',
        tags: schemaTags,
        publisher_namespace_id: publisherNamespaceId,
        visibility: 'community',
        version: input.version,
        status: 'published',
        manifest_json: manifest as unknown as Record<string, unknown>,
        artifact_hash: artifactHash,
        path_count: countSchemaNodePaths(schema.nodes),
        created_by: `project:${projectId}`,
        provides: [],
        requires: [],
      });
      return c.json({ success: true as const, data: artifactViewToManifest(published) }, 200);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Schema version could not be published.';
      if (message.includes('immutable') || message.includes('identity conflict')) {
        return errorResponse(c, 'CONFLICT', message);
      }
      throw error;
    }
  }
  if (persisted.composition.revision !== input.composition_revision) {
    return errorResponse(
      c,
      'CONFLICT',
      `Composition revision conflict: expected ${persisted.composition.revision}, received ${input.composition_revision}.`,
      { expectedRevision: persisted.composition.revision }
    );
  }

  const artifacts = await resolveCompositionArtifacts(db, persisted.composition, projectId, c);
  const preview = await compileYSchemaComposition({
    composition: persisted.composition,
    ...artifacts,
  });
  if (preview.compositionHash !== input.composition_hash) {
    return errorResponse(
      c,
      'CONFLICT',
      'Composition preview is stale. Compile the saved revision again before publishing it.',
      { expectedCompositionHash: preview.compositionHash }
    );
  }
  if (!preview.report.valid) {
    return errorResponse(
      c,
      'REVIEW_REQUIRED',
      'Composition has blocking verification issues and cannot be published.',
      { issues: preview.report.issues }
    );
  }

  const impact = await assessWorkspaceSchemaImpact(
    db,
    projectId,
    workspaceId,
    draft.workspace_state,
    preview.schema
  );
  if (!impact.canPublish)
    return errorResponse(
      c,
      'REVIEW_REQUIRED',
      'Resolve the Schema content impact before publishing.',
      { impact }
    );

  const schema = normalizeYSchemaObject({
    ...preview.schema,
    name: input.canonical_name,
    version: input.version,
    description: input.description || preview.schema.description,
  });
  const schemaHash = await sha256CompositionValue(schema);
  const attribution = await compositionPublicationSources(
    c,
    db,
    projectId,
    draft.workspace_state,
    preview.schema,
    preview.originsByPath,
    [persisted.composition.core, ...persisted.composition.modules]
  );
  const schemaTags = projectSchemaTags(input.tags, 'community');
  const comparison = await findCompositionComparison({
    canonicalName: input.canonical_name,
    compositionId: persisted.composition.id,
    compositionRevision: persisted.composition.revision,
    db,
    projectId,
    schema,
  });
  const provides = Array.from(
    new Set([...artifacts.core.provides, ...artifacts.modules.flatMap((module) => module.provides)])
  ).sort();
  const manifest: YSchemaCoreArtifact & {
    license: string;
    tags: string[];
    registry: Record<string, unknown>;
  } = {
    apiVersion: 't3x.dev/yschema-core/v1',
    canonicalName: input.canonical_name,
    version: input.version,
    family: persisted.composition.family,
    title: input.title,
    description: input.description || `Published from ${persisted.composition.id}.`,
    status: 'published',
    source: 'community',
    license: input.license ?? 'Apache-2.0',
    tags: schemaTags,
    provides,
    extensionSlots: artifacts.core.extensionSlots,
    render: artifacts.core.render,
    schema,
    registry: {
      origin: 'composition',
      publisherNamespaceId,
      ...(publicProject ? { sourceProjectId: projectId } : {}),
      ...(publicProject && presentationRef ? { presentationRef } : {}),
      compositionId: persisted.composition.id,
      compositionRevision: persisted.composition.revision,
      compositionHash: preview.compositionHash,
      sourceCompiledSchemaHash: preview.compiledSchemaHash,
      schemaHash,
      renderPlan: publicSchemaRenderPlan(preview.renderPlan, attribution.sources),
      originsByPath: publicSchemaOrigins(preview.originsByPath, attribution.sources),
      nodeProvenance: attribution.nodeProvenance,
      modules: persisted.composition.modules.filter((ref) =>
        attribution.sources.some(
          (source) => source.canonicalName === ref.canonicalName && source.version === ref.version
        )
      ),
      releaseNotes: input.release_notes ?? '',
      ...(comparison ? { comparison } : {}),
    },
  };
  const artifactHash = await sha256CompositionValue(manifest);

  try {
    const published = await publishYSchemaArtifactVersion(db, {
      artifact_id: yschemaArtifactId(input.canonical_name),
      artifact_version_id: yschemaArtifactVersionId(input.canonical_name, input.version),
      canonical_name: input.canonical_name,
      family: persisted.composition.family,
      kind: 'core',
      display_name: input.title,
      description: input.description ?? '',
      tags: schemaTags,
      publisher_namespace_id: publisherNamespaceId,
      visibility: 'community',
      version: input.version,
      status: 'published',
      manifest_json: manifest as unknown as Record<string, unknown>,
      artifact_hash: artifactHash,
      path_count: countSchemaNodePaths(schema.nodes),
      created_by: `project:${projectId}`,
      provides,
      requires: [],
    });
    return c.json({ success: true as const, data: artifactViewToManifest(published) }, 200);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Schema version could not be published.';
    if (message.includes('immutable') || message.includes('identity conflict')) {
      return errorResponse(c, 'CONFLICT', message);
    }
    throw error;
  }
});

yschemaCompositionRoutes.openapi(applyWorkspaceCompositionRoute, async (c) => {
  const { projectId, workspaceId } = c.req.valid('param');
  const {
    if_revision: ifRevision,
    composition_revision: compositionRevision,
    composition_hash: expectedCompositionHash,
  } = c.req.valid('json');
  const db = await getDB();
  const access = await assertProjectAccess(c, db, projectId, 'project:edit');
  if (access instanceof Response) return access;

  const draft = await findWorkspaceDraft(db, projectId, workspaceId);
  if (!draft?.workspace_state) {
    return errorResponse(c, 'WORKSPACE_NOT_FOUND', `Workspace not found: ${workspaceId}`);
  }

  const persisted = parsePersistedComposition(draft.workspace_state.schemaComposition);
  if (!persisted.ok) {
    return errorResponse(
      c,
      'DATABASE_ERROR',
      `Workspace ${workspaceId} contains an invalid YSchema Composition draft.`,
      { issues: persisted.issues }
    );
  }
  if (!persisted.composition) {
    return errorResponse(c, 'NOT_FOUND', `Workspace ${workspaceId} has no saved Composition.`);
  }
  if (persisted.composition.revision !== compositionRevision) {
    return errorResponse(
      c,
      'CONFLICT',
      `Composition revision conflict: expected ${persisted.composition.revision}, received ${compositionRevision}.`,
      { expectedRevision: persisted.composition.revision }
    );
  }

  const openModules =
    persisted.composition.apiVersion === 't3x.dev/yschema-composition/v2'
      ? await resolveCompositionArtifactsV2(db, persisted.composition, projectId, c)
      : undefined;
  const artifacts =
    persisted.composition.apiVersion === 't3x.dev/yschema-composition/v1'
      ? await resolveCompositionArtifacts(db, persisted.composition, projectId, c)
      : undefined;
  const preview =
    persisted.composition.apiVersion === 't3x.dev/yschema-composition/v2'
      ? await compileYSchemaCompositionV2({
          composition: persisted.composition,
          modules: openModules ?? [],
        })
      : await compileYSchemaComposition({
          composition: persisted.composition,
          ...(artifacts as NonNullable<typeof artifacts>),
        });
  if (preview.compositionHash !== expectedCompositionHash) {
    return errorResponse(
      c,
      'CONFLICT',
      'Composition preview is stale. Compile the saved revision again before applying it.',
      { expectedCompositionHash: preview.compositionHash }
    );
  }
  if (!preview.report.valid) {
    return errorResponse(
      c,
      'REVIEW_REQUIRED',
      'Composition has blocking verification issues and cannot be applied.',
      { issues: preview.report.issues }
    );
  }

  const impact = await assessWorkspaceSchemaImpact(
    db,
    projectId,
    workspaceId,
    draft.workspace_state,
    preview.schema
  );
  if (!impact.canAdopt)
    return errorResponse(
      c,
      'REVIEW_REQUIRED',
      'Resolve the Schema content impact before applying.',
      { impact }
    );

  try {
    const saved = await savePendingWorkspaceSchema(db, projectId, draft, {
      workspaceId,
      ifRevision,
      reviewHash: await sha256CompositionValue({
        compositionHash: preview.compositionHash,
        schemaHash: preview.compiledSchemaHash,
        workspaceRevision: ifRevision,
        contentHash: impact.content.hash,
      }),
      selectionHash: preview.compositionHash,
      schemaHash: preview.compiledSchemaHash,
      contentHash: impact.content.hash,
      source: {
        kind: 'composition',
        compositionId: persisted.composition.id,
        revision: persisted.composition.revision,
        compositionHash: preview.compositionHash,
      },
    });
    return c.json(
      {
        success: true as const,
        data: {
          composition: persisted.composition,
          workspaceRevision: saved.workspaceRevision,
          preview,
          pending: saved.pending,
        },
      },
      200
    );
  } catch (error) {
    if (error instanceof StudioError) return errorResponse(c, error.code, error.message);
    if (error instanceof ConflictError) {
      return errorResponse(c, 'CONFLICT', error.message, { expectedRevision: ifRevision });
    }
    throw error;
  }
});

function parsePersistedComposition(
  value: unknown
):
  | { ok: true; composition: YSchemaCompositionDraft | YSchemaCompositionDraftV2 | null }
  | { ok: false; issues: string[] } {
  if (value === undefined || value === null) return { ok: true, composition: null };
  const parsed = YSchemaCompositionPreviewRequestSchema.safeParse(value);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map(
        (issue) => `${issue.path.join('.') || 'composition'}: ${issue.message}`
      ),
    };
  }
  return {
    ok: true,
    composition: parsed.data as YSchemaCompositionDraft | YSchemaCompositionDraftV2,
  };
}

function normalizeComposition(
  composition: YSchemaCompositionDraft | YSchemaCompositionDraftV2,
  revision: number,
  availableModules = builtInYSchemaModules
): YSchemaCompositionDraft | YSchemaCompositionDraftV2 {
  if (composition.apiVersion === 't3x.dev/yschema-composition/v2') {
    return {
      ...composition,
      revision,
      modules: [...composition.modules]
        .sort(
          (left, right) =>
            left.presentationOrder - right.presentationOrder ||
            left.canonicalName.localeCompare(right.canonicalName)
        )
        .map((reference, index) => ({ ...reference, presentationOrder: (index + 1) * 10 })),
    };
  }
  const moduleByKey = new Map(
    availableModules.map((module) => [`${module.canonicalName}@${module.version}`, module])
  );
  return {
    ...composition,
    revision,
    modules: [...composition.modules]
      .sort(
        (left, right) =>
          left.order - right.order || left.canonicalName.localeCompare(right.canonicalName)
      )
      .map((reference, index) => {
        const manifest = moduleByKey.get(`${reference.canonicalName}@${reference.version}`);
        return {
          ...reference,
          order: (index + 1) * 10,
          ...((reference.slot ?? manifest?.defaultPlacement.slot)
            ? { slot: reference.slot ?? manifest?.defaultPlacement.slot }
            : {}),
        };
      }),
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function projectSchemaTags(tags: string[] | undefined, source = 'team'): string[] {
  return normalizeCatalogTags([
    ...(tags ?? []).filter((tag) => !tag.toLowerCase().startsWith('source:')),
    `source:${source}`,
  ]).sort();
}

async function findCompositionComparison({
  canonicalName,
  compositionId,
  compositionRevision,
  db,
  projectId,
  schema,
}: {
  canonicalName: string;
  compositionId: string;
  compositionRevision: number;
  db: Parameters<typeof listProjectYSchemaVersionHistory>[0];
  projectId: string;
  schema: ReturnType<typeof normalizeYSchemaObject>;
}) {
  const history = await listProjectYSchemaVersionHistory(db, {
    project_id: projectId,
    kind: 'schema',
  });
  const candidates = history
    .filter((item) => item.canonicalName === canonicalName)
    .map((item) => {
      const manifest = asRecord(item.manifest);
      const lineage = publishedCompositionLineage(manifest);
      const baseSchema = asRecord(manifest?.schema);
      const registry = asRecord(manifest?.registry);
      return { item, lineage, baseSchema, registry };
    })
    .filter(
      (candidate) =>
        candidate.lineage?.compositionId === compositionId &&
        candidate.lineage.compositionRevision < compositionRevision &&
        candidate.baseSchema !== null
    )
    .sort(
      (left, right) =>
        (right.lineage?.compositionRevision ?? 0) - (left.lineage?.compositionRevision ?? 0) ||
        right.item.createdAt.getTime() - left.item.createdAt.getTime()
    );
  const base = candidates[0];
  if (!base?.baseSchema) return null;
  const baseSchema = normalizeYSchemaObject(base.baseSchema);
  const recordedSchemaHash = base.registry?.schemaHash;
  return {
    baseVersion: base.item.version,
    baseSchemaHash:
      typeof recordedSchemaHash === 'string' ? recordedSchemaHash : base.item.artifactHash,
    changes: diffYSchemas(baseSchema, schema),
  };
}

function publishedCompositionLineage(manifest: Record<string, unknown> | null):
  | {
      compositionId: string;
      compositionRevision: number;
    }
  | undefined {
  if (!manifest) return undefined;
  const source =
    manifest.apiVersion === 't3x.dev/yschema-blueprint/v1'
      ? asRecord(manifest.blueprint)
      : asRecord(manifest.registry);
  const compositionId = source?.compositionId;
  const compositionRevision = source?.compositionRevision;
  if (typeof compositionId !== 'string' || typeof compositionRevision !== 'number') {
    return undefined;
  }
  return { compositionId, compositionRevision };
}

function yschemaArtifactId(canonicalName: string): string {
  return `ysa_${canonicalName.replace(/[^a-zA-Z0-9]+/g, '_')}`;
}

function yschemaArtifactVersionId(canonicalName: string, version: string): string {
  return `${yschemaArtifactId(canonicalName)}_${version.replace(/[^a-zA-Z0-9]+/g, '_')}`;
}

function countSchemaNodePaths(nodes: Record<string, NodeSchema>): number {
  let count = 0;
  for (const node of Object.values(nodes)) {
    count += 1 + Object.keys(node.slots ?? {}).length;
    if (node.children && node.children !== 'any') count += countSchemaNodePaths(node.children);
  }
  return count;
}
