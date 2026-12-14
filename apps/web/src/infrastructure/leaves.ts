import type { ApiAnchorCandidate } from '@/types/anchors';
import { API_V1, fetchWithTimeout, handleResponse } from './core';

export type BridgeTemplate =
  | 'prose'
  | 'plan'
  | 'story'
  | 'summary'
  | 'refine'
  | 'explain'
  | 'clarify';

export interface CurateChunk {
  id: string;
  start: number;
  end: number;
  text: string;
  score: number;
  selected: boolean;
  cos_intent?: number;
  /** v1.3: Turn hash this chunk belongs to (for source context display) */
  turn_hash?: string;
  /** v1.3: Start position relative to turn.content (without [role]: prefix) */
  turn_start?: number;
  /** v1.3: End position relative to turn.content (without [role]: prefix) */
  turn_end?: number;
}

/** Anchor candidate in API response (snake_case) */
// Anchor parsers and the ApiAnchorCandidate type have moved:
//   - Api types  -> @/types/anchors
//   - Pure parsers -> @/domain/commitAnchors  (per v2 §2.2)
// The ApiAnchorCandidate import above is kept because CuratePreviewResponse
// (below) uses it. If you need a parser (e.g. parseApiCommitAnchors),
// import from @/domain/commitAnchors directly.

export interface CuratePreviewResponse {
  algorithm_version: string;
  keep_ratio: number;
  chunks: CurateChunk[];
  selected_spans: Array<{ start: number; end: number }>;
  /** The source text used for chunking - frontend should use this for tokenization */
  source_text: string;
  /** v1.1: SHA-256 hash of source_text for CommitAnchors.input_text_hash */
  input_text_hash: string;
  /** v1.1: All anchor candidates from Ring1 (global positions, snake_case) */
  anchor_candidates?: ApiAnchorCandidate[];
  /** v1.2: Warnings about data quality issues (e.g., skipped anchors, hash mismatches, fallback mode) */
  warnings?: string[];
}

export interface CuratePreviewRequest {
  project_id: string;
  /** Either source_conversation_id or source_text is required */
  source_conversation_id?: string;
  bridge_id: BridgeTemplate;
  intent: string;
  cosine: number;
  unit_title?: string;
  user_message?: string;
  /** Fallback mode: if provided without source_conversation_id, uses regex splitting (no Ring3/anchors) */
  source_text?: string;
}

/**
 * Get curated preview based on cosine similarity
 *
 * This endpoint calculates which text chunks to select based on:
 * - Bridge template queries (task/schema)
 * - User intent
 * - Cosine similarity threshold (controlled by slider)
 *
 * @param params - Curate preview parameters
 * @param signal - Optional AbortSignal for cancellation (e.g., debounce)
 */
export async function curatePreview(
  params: CuratePreviewRequest,
  signal?: AbortSignal
): Promise<CuratePreviewResponse> {
  const res = await fetchWithTimeout(
    `${API_V1}/curate/preview`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    },
    30000, // 30s timeout for embedding computation
    signal
  );
  return handleResponse<CuratePreviewResponse>(res);
}
