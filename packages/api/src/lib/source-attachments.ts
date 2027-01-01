import { type CreateMaterialInput, estimateTokens, sha256 } from '@t3x-dev/core';
import { parseDocument } from './import';
import { splitIntoParts } from './material-pages';

const MAX_MATERIAL_TEXT_CHARS = 20_000;
const IMAGE_TOKEN_ESTIMATE = 1600;
export function isMachineIngestedMaterial(material: Pick<CreateMaterialInput, 'created_by'>) {
  return material.created_by?.startsWith('agent:api-key:') ?? false;
}

const IMAGE_SIGNATURES: Array<{ mimeType: string; matches: (bytes: Buffer) => boolean }> = [
  {
    mimeType: 'image/png',
    matches: (b) =>
      b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  { mimeType: 'image/jpeg', matches: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mimeType: 'image/gif', matches: (b) => b.subarray(0, 6).toString('latin1').startsWith('GIF8') },
  {
    mimeType: 'image/webp',
    matches: (b) =>
      b.subarray(0, 4).toString('latin1') === 'RIFF' &&
      b.subarray(8, 12).toString('latin1') === 'WEBP',
  },
];

export interface SourceAttachment {
  material: Omit<CreateMaterialInput, 'project_id' | 'created_by'>;
  /** The original to keep. An image has none, because its material already holds every byte. */
  file?: { bytes: Buffer };
}

/** As many whole pages as fit in chat context. Any other page is read from the original. */
function leadingPages(pages: string[], between: string): { text: string; count: number } {
  let text = '';
  for (const [index, page] of pages.entries()) {
    const next = `${text}${between}${page}`;
    if (next.length > MAX_MATERIAL_TEXT_CHARS)
      return index
        ? { text, count: index }
        : { text: next.slice(0, MAX_MATERIAL_TEXT_CHARS), count: 1 };
    text = next;
  }
  return { text, count: pages.length };
}

export async function parseSourceAttachment(
  buffer: Buffer,
  filename: string,
  mimeType: string
): Promise<SourceAttachment> {
  const imageMimeType = IMAGE_SIGNATURES.find((signature) => signature.matches(buffer))?.mimeType;
  if (imageMimeType) {
    const data = buffer.toString('base64');
    return {
      material: {
        source_type: 'image',
        title: filename,
        filename: filename,
        mime_type: imageMimeType,
        content_text: data,
        content_hash: sha256(data),
        metadata: { byte_length: buffer.length },
        token_estimate: IMAGE_TOKEN_ESTIMATE,
      },
    };
  }
  if (mimeType.startsWith('image/')) {
    throw new Error('Unsupported image. Use PNG, JPEG, GIF, or WebP.');
  }

  const parsed = await parseDocument(buffer, filename, mimeType);
  const { pages } = parsed;
  const parsedTextLength = parsed.raw_text.trim().length;
  // A scan or a long file with pages is still useful: a quote can point to a page of the original.
  if (parsedTextLength === 0 && !pages?.length) {
    throw new Error('No readable text was extracted from this file.');
  }
  const long = parsedTextLength > MAX_MATERIAL_TEXT_CHARS;
  const parts = long && !pages ? splitIntoParts(parsed.raw_text) : undefined;
  const partial = parts
    ? leadingPages(parts, '')
    : long && pages
      ? leadingPages(pages, '\n\n')
      : undefined;
  const text = partial?.text ?? parsed.raw_text;
  return {
    material: {
      source_type: 'document',
      title: parsed.metadata.title ?? filename,
      filename: filename,
      mime_type: mimeType || undefined,
      content_text: text,
      content_hash: parsed.metadata.content_hash,
      metadata: {
        ...(parsed.metadata as unknown as Record<string, unknown>),
        ...(parts
          ? { part_count: parts.length }
          : partial
            ? { text_page_count: partial.count }
            : {}),
      },
      token_estimate: estimateTokens(text),
    },
    file: { bytes: buffer },
  };
}

/** Tell a model, in the title it reads, when T3X can only give it part of the file. */
export function sourceTitle(
  material: Pick<CreateMaterialInput, 'title' | 'metadata' | 'content_text'>
): string | undefined {
  const { title, metadata, content_text } = material;
  if (title === undefined) return title;
  const { text_page_count: read, page_count: total } = metadata ?? {};
  if (typeof read === 'number' && typeof total === 'number')
    return `${title} (only pages 1 to ${read} of ${total} are shown here)`;
  if (typeof metadata?.part_count === 'number')
    return `${title} (only the beginning is shown here)`;
  return content_text.trim() ? title : `${title} (no readable text: scanned pages or images)`;
}
