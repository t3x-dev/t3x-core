/**
 * Turns API + Turn Context + Cache
 */

import {
  API_V1,
  buildQueryString,
  DEFAULT_TIMEOUT,
  fetchWithTimeout,
  handleResponse,
} from './core';
import type { Turn, TurnDetail, TurnListData } from './types';

// ============================================================================
// Turns CRUD
// ============================================================================

export async function listTurns(
  projectId: string,
  conversationId: string,
  limit = 100,
  offset = 0,
  options?: {
    signal?: AbortSignal;
    /** Sort order: 'asc' (oldest first) or 'desc' (newest first). Default: 'asc' */
    order?: 'asc' | 'desc';
  }
): Promise<TurnListData> {
  const query = buildQueryString({
    project_id: projectId,
    conversation_id: conversationId,
    limit,
    offset,
    order: options?.order,
  });
  const res = await fetchWithTimeout(
    `${API_V1}/turns?${query}`,
    undefined,
    DEFAULT_TIMEOUT,
    options?.signal
  );
  return handleResponse<TurnListData>(res);
}

export async function getTurn(turnHash: string): Promise<TurnDetail> {
  // Validate turnHash to prevent /api/v1/turns/undefined errors
  if (!turnHash || turnHash === 'undefined') {
    throw new Error('getTurn: turnHash is required');
  }
  // Don't encode the colon in sha256:xxx - backend expects raw format
  const res = await fetchWithTimeout(`${API_V1}/turns/${turnHash}`);
  return handleResponse<TurnDetail>(res);
}

export async function createTurn(
  projectId: string,
  conversationId: string,
  role: 'user' | 'assistant' | 'system' | 'tool',
  content: string,
  language?: 'zh' | 'en' | 'auto',
  options?: { rings?: Record<string, unknown>; content_blocks?: unknown[] }
): Promise<Turn> {
  const res = await fetchWithTimeout(`${API_V1}/turns`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      project_id: projectId,
      conversation_id: conversationId,
      role,
      content,
      language,
      ...(options?.rings ? { rings: options.rings } : {}),
      ...(options?.content_blocks ? { content_blocks: options.content_blocks } : {}),
    }),
  });
  return handleResponse<Turn>(res);
}
