export class StudioError extends Error {
  constructor(
    public code: 'NOT_FOUND' | 'INVALID_REQUEST' | 'CONFLICT' | 'FORBIDDEN' | 'REVIEW_REQUIRED',
    message: string,
    public details?: Record<string, unknown>
  ) {
    super(message);
  }
}
