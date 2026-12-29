/** A slot with this `format` holds a file that is stored beside the content. */
export const FILE_FORMAT = 't3x-file';

const START = `${FILE_FORMAT}:`;
const REFERENCE_RE = /^t3x-file:([0-9a-f]{64})\/([A-Za-z0-9%!'()*._~-]{1,768})$/;

export interface FileReference {
  /** SHA-256 of the stored bytes, so a different file is always a different value. */
  sha256: string;
  name: string;
}

/** One line of text. Separate fields could be merged into a mix of two files. */
export function formatFileReference({ sha256, name }: FileReference): string {
  return `${START}${sha256}/${encodeURIComponent(name)}`;
}

/** Whether a value claims to be a file, even one that cannot be read. */
export function looksLikeFileReference(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith(START);
}

export function parseFileReference(value: unknown): FileReference | null {
  if (typeof value !== 'string') return null;
  const [, sha256, encoded] = REFERENCE_RE.exec(value) ?? [];
  if (!sha256 || !encoded) return null;
  try {
    return { sha256, name: decodeURIComponent(encoded) };
  } catch {
    return null;
  }
}
