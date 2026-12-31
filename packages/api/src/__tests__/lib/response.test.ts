/**
 * Response Helpers Tests
 */

import { describe, expect, it, vi } from 'vitest';
import { errorResponse, jsonError } from '../../lib/response';

describe('errorResponse', () => {
  it('creates error wrapper', () => {
    const result = errorResponse('NOT_FOUND', 'Resource not found');
    expect(result).toEqual({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Resource not found' },
    });
  });
});

describe('jsonError', () => {
  it('calls c.json with error response and default 500', () => {
    const mockJson = vi.fn();
    const c = { json: mockJson } as unknown as Parameters<typeof jsonError>[0];
    jsonError(c, 'INTERNAL', 'Something broke');
    expect(mockJson).toHaveBeenCalledWith(
      { success: false, error: { code: 'INTERNAL', message: 'Something broke' } },
      500
    );
  });

  it('accepts custom status code', () => {
    const mockJson = vi.fn();
    const c = { json: mockJson } as unknown as Parameters<typeof jsonError>[0];
    jsonError(c, 'NOT_FOUND', 'Not found', 404);
    expect(mockJson).toHaveBeenCalledWith(
      { success: false, error: { code: 'NOT_FOUND', message: 'Not found' } },
      404
    );
  });
});
