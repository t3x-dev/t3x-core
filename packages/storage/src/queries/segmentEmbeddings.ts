/**
 * Segment Embeddings Queries
 *
 * CRUD operations for segment embeddings using Drizzle ORM.
 */

export interface CreateSegmentEmbeddingInput {
  turnHash: string;
  segmentIndex: number;
  segmentText: string;
  embeddingModel: string;
  embeddingDim: number;
  embedding: number[];
}

export interface CreateSegmentEmbeddingsBatchInput {
  turnHash: string;
  embeddingModel: string;
  embeddingDim: number;
  segments: Array<{
    index: number;
    text: string;
    embedding: number[];
  }>;
}

/**
 * Convert Buffer to number array
 */
export function bufferToFloat32Array(buf: Buffer): number[] {
  const aligned = Buffer.from(buf);
  const float32 = new Float32Array(aligned.buffer, aligned.byteOffset, aligned.byteLength / 4);
  return Array.from(float32);
}
