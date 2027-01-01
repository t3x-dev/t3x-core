/**
 * Materials Routes (OpenAPI)
 *
 * Raw project source materials used by the chat Sources > Materials panel.
 */

import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { estimateTokens, type Material } from '@t3x-dev/core';
import {
  type AnyDB,
  archiveMaterial,
  createMaterial,
  findMaterialById,
  findMaterialByProjectHash,
  findMaterialFile,
  findMaterialsByProject,
  hasMaterialFile,
  restoreArchivedMaterial,
  saveMaterialFile,
} from '@t3x-dev/storage';
import type { Context } from 'hono';
import { getDB } from '../lib/db';
import { errorResponse, zodErrorHook } from '../lib/errors';
import { readMaterialPages } from '../lib/material-pages';
import { assertProjectAccess } from '../lib/project-access';
import { locateQuote } from '../lib/reported-source';
import { parseSourceAttachment, type SourceAttachment } from '../lib/source-attachments';
import { hasReadableText } from '../lib/source-quote';
import { ErrorResponseSchema, SuccessResponseSchema } from '../schemas/common';

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const EXCERPT_CHARS = 600;
const SEGMENT_MAX_CHARS = 1200;
export const materialsRoutes = new OpenAPIHono({
  defaultHook: zodErrorHook,
});

const MaterialResponseSchema = z.object({
  id: z.string(),
  project_id: z.string(),
  source_type: z.enum(['document', 'url', 'platform', 'image']),
  title: z.string(),
  filename: z.string().nullable(),
  mime_type: z.string().nullable(),
  content_hash: z.string(),
  content_excerpt: z.string(),
  token_estimate: z.number(),
  metadata: z.record(z.string(), z.unknown()),
  created_at: z.string(),
  archived_at: z.string().nullable(),
  created_by: z.string().nullable(),
});

const MaterialSegmentSchema = z.object({
  id: z.string(),
  index: z.number(),
  label: z.string(),
  text: z.string(),
  char_start: z.number(),
  char_end: z.number(),
  token_estimate: z.number(),
});

const MaterialParseQualitySchema = z.object({
  status: z.enum(['ready', 'partial', 'poor', 'empty']),
  score: z.number(),
  message: z.string(),
});

const MaterialDetailResponseSchema = MaterialResponseSchema.extend({
  content_text: z.string(),
  page_count: z.number().nullable(),
  /** Whether the original file was kept. Files added before T3X kept originals have none. */
  has_file: z.boolean(),
  segment_count: z.number(),
  segments: z.array(MaterialSegmentSchema),
  parse_quality: MaterialParseQualitySchema,
});

const listMaterialsRoute = createRoute({
  method: 'get',
  path: '/v1/projects/{projectId}/materials',
  tags: ['Materials'],
  summary: 'List project materials',
  request: {
    params: z.object({
      projectId: z.string(),
    }),
  },
  responses: {
    200: {
      description: 'Project materials',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(z.array(MaterialResponseSchema)),
        },
      },
    },
  },
});

// @ts-expect-error - OpenAPI handler return type
materialsRoutes.openapi(listMaterialsRoute, async (c) => {
  const { projectId } = c.req.valid('param');
  const db = await getDB();
  const accessResult = await assertProjectAccess(c, db, projectId);
  if (accessResult instanceof Response) return accessResult;
  const materials = await findMaterialsByProject(db, projectId, { limit: 500 });
  return c.json({
    success: true as const,
    data: materials.filter((material) => material.source_type !== 'image').map(toMaterialResponse),
  });
});

const getMaterialRoute = createRoute({
  method: 'get',
  path: '/v1/projects/{projectId}/materials/{materialId}',
  tags: ['Materials'],
  summary: 'Get project material detail',
  description: 'Returns parsed material text and deterministic segments for the Material Reader.',
  request: {
    params: z.object({
      projectId: z.string(),
      materialId: z.string(),
    }),
  },
  responses: {
    200: {
      description: 'Material detail',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(MaterialDetailResponseSchema),
        },
      },
    },
    404: {
      description: 'Material not found',
      content: {
        'application/json': { schema: ErrorResponseSchema },
      },
    },
  },
});

// @ts-expect-error - OpenAPI handler return type
materialsRoutes.openapi(getMaterialRoute, async (c) => {
  const { projectId, materialId } = c.req.valid('param');
  const db = await getDB();
  const material = await findMaterialById(db, materialId);

  if (!material || material.project_id !== projectId) {
    return c.json(
      {
        success: false as const,
        error: { code: 'MATERIAL_NOT_FOUND', message: 'Material not found' },
      },
      404
    );
  }
  const accessResult = await assertProjectAccess(c, db, projectId);
  if (accessResult instanceof Response) return accessResult;

  return c.json({
    success: true as const,
    data: toMaterialDetailResponse(material, await hasMaterialFile(db, material.id)),
  });
});

const materialParams = z.object({ projectId: z.string(), materialId: z.string() });
const notFound = {
  description: 'Material, file or page not found',
  content: { 'application/json': { schema: ErrorResponseSchema } },
};
const getMaterialFileRoute = createRoute({
  method: 'get',
  path: '/v1/projects/{projectId}/materials/{materialId}/file',
  tags: ['Materials'],
  summary: 'Open the original file of a material',
  request: { params: materialParams },
  responses: {
    200: {
      description: 'The unchanged file. A PDF opens in the browser. Other files download.',
      content: { 'application/octet-stream': { schema: z.any() } },
    },
    404: notFound,
  },
});

/** The project's material, or the response that refuses it. */
async function readableMaterial(c: Context, projectId: string, materialId: string) {
  const db = await getDB();
  const access = await assertProjectAccess(c, db, projectId);
  if (access instanceof Response) return access;
  const material = await findMaterialById(db, materialId);
  return material?.project_id === projectId
    ? { db, material }
    : errorResponse(c, 'NOT_FOUND', 'Material not found');
}

materialsRoutes.openapi(getMaterialFileRoute, async (c) => {
  const { projectId, materialId } = c.req.valid('param');
  const found = await readableMaterial(c, projectId, materialId);
  if (found instanceof Response) return found;
  const file = await findMaterialFile(found.db, materialId);
  if (!file) return errorResponse(c, 'NOT_FOUND', 'The original of this file was not kept.');
  // Only bytes that really are a PDF may open in the browser. The uploader chose the MIME type.
  const pdf = file.bytes.subarray(0, 5).toString('latin1') === '%PDF-';
  const name = encodeURIComponent(found.material.filename ?? 'file').replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return c.body(new Uint8Array(file.bytes), 200, {
    'Content-Type': pdf ? 'application/pdf' : 'application/octet-stream',
    'Content-Disposition': `${pdf ? 'inline' : 'attachment'}; filename*=UTF-8''${name}`,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, no-store',
  });
});

const getMaterialPageRoute = createRoute({
  method: 'get',
  path: '/v1/projects/{projectId}/materials/{materialId}/pages/{page}',
  tags: ['Materials'],
  summary: 'Read the text of one page of a material',
  request: { params: materialParams.extend({ page: z.coerce.number().int().positive() }) },
  responses: {
    200: {
      description: 'Page text. `readable` is false for a scan or a picture.',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(
            z.object({
              material_id: z.string(),
              page: z.number(),
              page_count: z.number(),
              text: z.string(),
              readable: z.boolean(),
            })
          ),
        },
      },
    },
    404: notFound,
  },
});

materialsRoutes.openapi(getMaterialPageRoute, async (c) => {
  const { projectId, materialId, page } = c.req.valid('param');
  const found = await readableMaterial(c, projectId, materialId);
  if (found instanceof Response) return found;
  const pages = await readMaterialPages(found.db, found.material);
  const text = pages[page - 1];
  if (text === undefined) return errorResponse(c, 'NOT_FOUND', 'This file has no such page.');
  return c.json(
    {
      success: true as const,
      data: {
        material_id: materialId,
        page,
        page_count: pages.length,
        text,
        readable: hasReadableText(text),
      },
    },
    200
  );
});

const locateQuoteRoute = createRoute({
  method: 'post',
  path: '/v1/projects/{projectId}/materials/{materialId}/quote-location',
  tags: ['Materials'],
  summary: 'Find where exact words are in a material',
  description: 'Reads the original again. It changes nothing.',
  request: {
    params: materialParams,
    body: {
      required: true,
      content: {
        'application/json': {
          schema: z.strictObject({ quote: z.string().trim().min(1).max(20_000) }),
        },
      },
    },
  },
  responses: {
    200: {
      description: 'The pages with these words, and the text around the first one.',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(
            z.object({
              material_id: z.string(),
              name: z.string(),
              has_file: z.boolean(),
              source_url: z.string().optional(),
              saved_at: z.string().optional(),
              found: z.boolean(),
              pages: z.array(z.number()),
              before: z.string().optional(),
              after: z.string().optional(),
            })
          ),
        },
      },
    },
    404: notFound,
  },
});

materialsRoutes.openapi(locateQuoteRoute, async (c) => {
  const { projectId, materialId } = c.req.valid('param');
  const found = await readableMaterial(c, projectId, materialId);
  // An error response has no route type, as in errorResponse.
  if (found instanceof Response) return found as never;
  const { db, material } = found;
  const { quote } = c.req.valid('json');
  const location = await locateQuote(db, material, quote);
  return c.json(
    {
      success: true as const,
      data: {
        material_id: materialId,
        name: material.filename ?? material.title ?? materialId,
        has_file: await hasMaterialFile(db, materialId),
        ...(material.source_type === 'url' && typeof material.metadata.source_url === 'string'
          ? { source_url: material.metadata.source_url, saved_at: material.created_at }
          : {}),
        ...location,
      },
    },
    200
  );
});

const archiveMaterialRoute = createRoute({
  method: 'delete',
  path: '/v1/projects/{projectId}/materials/{materialId}',
  tags: ['Materials'],
  summary: 'Archive a project material',
  description:
    'Archives a material so it no longer appears as an available source candidate. Direct detail lookups remain available for audit trails.',
  request: {
    params: z.object({
      projectId: z.string(),
      materialId: z.string(),
    }),
  },
  responses: {
    200: {
      description: 'Material archived',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(MaterialDetailResponseSchema),
        },
      },
    },
    404: {
      description: 'Material not found',
      content: {
        'application/json': { schema: ErrorResponseSchema },
      },
    },
  },
});

// @ts-expect-error - OpenAPI handler return type
materialsRoutes.openapi(archiveMaterialRoute, async (c) => {
  const { projectId, materialId } = c.req.valid('param');
  const db = await getDB();
  const material = await findMaterialById(db, materialId);

  if (!material || material.project_id !== projectId) {
    return c.json(
      {
        success: false as const,
        error: { code: 'MATERIAL_NOT_FOUND', message: 'Material not found' },
      },
      404
    );
  }
  const accessResult = await assertProjectAccess(c, db, projectId);
  if (accessResult instanceof Response) return accessResult;

  const archived = await archiveMaterial(db, materialId);
  if (!archived) {
    return c.json(
      {
        success: false as const,
        error: { code: 'MATERIAL_NOT_FOUND', message: 'Material not found' },
      },
      404
    );
  }

  return c.json({
    success: true as const,
    data: toMaterialDetailResponse(archived, await hasMaterialFile(db, archived.id)),
  });
});

const uploadDocumentMaterialRoute = createRoute({
  method: 'post',
  path: '/v1/projects/{projectId}/materials/document',
  tags: ['Materials'],
  summary: 'Upload a document or image as a source material',
  description:
    'Upload and store a PDF, DOCX, Markdown, HTML, text, XLSX, or CSV file as a raw material, or a PNG, JPEG, GIF, or WebP image as a chat attachment. Chat materials are limited to 5MB files and 20,000 parsed text characters. Image materials are omitted from the material list.',
  request: {
    params: z.object({
      projectId: z.string(),
    }),
    body: {
      content: {
        'multipart/form-data': {
          schema: z.object({
            file: z.any(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Material created',
      content: {
        'application/json': {
          schema: SuccessResponseSchema(MaterialResponseSchema),
        },
      },
    },
    400: {
      description: 'Upload failed',
      content: {
        'application/json': { schema: ErrorResponseSchema },
      },
    },
  },
});

// @ts-expect-error - OpenAPI handler return type
materialsRoutes.openapi(uploadDocumentMaterialRoute, async (c) => {
  try {
    const { projectId } = c.req.valid('param');
    const db = await getDB();
    const accessResult = await assertProjectAccess(c, db, projectId);
    if (accessResult instanceof Response) return accessResult;

    const body = await c.req.parseBody();
    const file = body.file;

    if (!file || !(file instanceof File)) {
      return c.json(
        {
          success: false as const,
          error: { code: 'NO_FILE', message: 'No file uploaded' },
        },
        400
      );
    }

    if (file.size > MAX_FILE_SIZE) {
      return c.json(
        {
          success: false as const,
          error: {
            code: 'FILE_TOO_LARGE',
            message: `File too large (max: ${MAX_FILE_SIZE / 1024 / 1024}MB)`,
          },
        },
        400
      );
    }

    const attachment = await parseSourceAttachment(
      Buffer.from(await file.arrayBuffer()),
      file.name,
      file.type
    );
    const material = await db.transaction((tx) => storeMaterial(tx, projectId, attachment));
    return c.json({ success: true as const, data: toMaterialResponse(material) });
  } catch (err) {
    return c.json(
      {
        success: false as const,
        error: {
          code: 'MATERIAL_UPLOAD_FAILED',
          message: err instanceof Error ? err.message : 'Material upload failed',
        },
      },
      400
    );
  }
});

async function storeMaterial(
  tx: AnyDB,
  projectId: string,
  { material: input, file }: SourceAttachment
): Promise<Material> {
  const existing = await findMaterialByProjectHash(tx, projectId, input.content_hash);
  const material = existing ?? (await createMaterial(tx, { ...input, project_id: projectId }));
  // Adding a file again also keeps the original of one added before T3X kept originals.
  if (file) await saveMaterialFile(tx, material.id, file);
  const restored =
    typeof material.archived_at === 'string'
      ? await restoreArchivedMaterial(tx, material.id)
      : null;
  return restored ?? material;
}

function toMaterialResponse(material: Material) {
  const title = material.title ?? material.filename ?? material.id;
  return {
    id: material.id,
    project_id: material.project_id,
    source_type: material.source_type,
    title,
    filename: material.filename ?? null,
    mime_type: material.mime_type ?? null,
    content_hash: material.content_hash,
    content_excerpt: material.source_type === 'image' ? '' : excerpt(material.content_text),
    token_estimate: material.token_estimate,
    metadata: material.metadata,
    created_at: material.created_at,
    archived_at: material.archived_at ?? null,
    created_by: material.created_by ?? null,
  };
}

function toMaterialDetailResponse(material: Material, hasFile: boolean) {
  const segments = segmentMaterialText(material);
  const pageCount = numberMetadata(material.metadata.page_count);

  return {
    ...toMaterialResponse(material),
    content_text: material.content_text,
    page_count: pageCount,
    has_file: hasFile,
    segment_count: segments.length,
    segments,
    parse_quality: parseQuality(material),
  };
}

function segmentMaterialText(material: Material) {
  if (material.source_type === 'image') return [];
  const text = material.content_text.trim();
  if (!text) return [];

  const blocks = text
    .split(/\n\s*\n+/)
    .map((block) => block.trim())
    .filter(Boolean);
  const sourceBlocks = blocks.length > 0 ? blocks : [text];
  const grouped: Array<{ text: string; char_start: number; char_end: number }> = [];
  let currentText = '';
  let currentStart = -1;
  let currentEnd = -1;
  let cursor = 0;

  for (const block of sourceBlocks) {
    const blockStart = Math.max(0, material.content_text.indexOf(block, cursor));
    const blockEnd = blockStart + block.length;
    cursor = blockEnd;

    if (!currentText) {
      currentText = block;
      currentStart = blockStart;
      currentEnd = blockEnd;
      continue;
    }

    if (currentText.length + block.length + 2 > SEGMENT_MAX_CHARS) {
      grouped.push({ text: currentText, char_start: currentStart, char_end: currentEnd });
      currentText = block;
      currentStart = blockStart;
      currentEnd = blockEnd;
      continue;
    }

    currentText = `${currentText}\n\n${block}`;
    currentEnd = blockEnd;
  }

  if (currentText) {
    grouped.push({ text: currentText, char_start: currentStart, char_end: currentEnd });
  }

  return grouped.map((segment, index) => ({
    id: `${material.id}:seg_${String(index + 1).padStart(3, '0')}`,
    index: index + 1,
    label: `Section ${index + 1}`,
    text: segment.text,
    char_start: segment.char_start,
    char_end: segment.char_end,
    token_estimate: estimateTokens(segment.text),
  }));
}

function parseQuality(material: Material) {
  if (!material.content_text.trim()) {
    return {
      status: 'empty' as const,
      score: 0,
      message: 'No parsed text was extracted from this material.',
    };
  }
  const readPages = numberMetadata(material.metadata.text_page_count);
  if (readPages !== null)
    return {
      status: 'partial' as const,
      score: 0.55,
      message: `Chat reads pages 1 to ${readPages} of ${material.metadata.page_count}. Quotes can come from any page.`,
    };

  if (numberMetadata(material.metadata.part_count) !== null)
    return {
      status: 'partial' as const,
      score: 0.55,
      message:
        'Chat starts with the beginning and searches the rest. Quotes can come from anywhere.',
    };

  const quality = material.metadata.extraction_quality;
  if (quality === 'poor') {
    return {
      status: 'poor' as const,
      score: 0.25,
      message: 'Parsed text is sparse. Inspect the source before relying on it.',
    };
  }
  if (quality === 'partial') {
    return {
      status: 'partial' as const,
      score: 0.55,
      message: 'Parsed text is partial. Original layout is not shown here.',
    };
  }

  return {
    status: 'ready' as const,
    score: 0.84,
    message: 'Parsed text is available. Original layout is not preserved in this MVP.',
  };
}

function numberMetadata(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function excerpt(text: string): string {
  if (text.length <= EXCERPT_CHARS) return text;
  return `${text.slice(0, EXCERPT_CHARS)}...`;
}
