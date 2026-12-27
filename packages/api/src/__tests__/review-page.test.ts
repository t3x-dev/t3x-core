import { describe, expect, it } from 'vitest';
import { reviewPage } from '../lib/review-page';

describe('Review page address', () => {
  const page = (env: NodeJS.ProcessEnv, path: string | null = '/dana/launch plan', n = '3') =>
    reviewPage(path, n, env);

  it('uses only the configured Web origin', () => {
    const review_path = '/dana/launch%20plan/reviews/3';
    expect(page({ T3X_WEB_URL: 'http://localhost:3000/' })).toEqual({
      review_path,
      review_url: `http://localhost:3000${review_path}`,
    });
    expect(page({ T3X_MCP_OAUTH_ISSUER: 'https://t3x.example.test' }).review_url).toBe(
      `https://t3x.example.test${review_path}`
    );
  });

  it.each([
    {},
    { T3X_WEB_URL: 'not a url' },
    { T3X_WEB_URL: 'javascript:alert(1)' },
  ])('returns the path alone without a usable origin', (env) =>
    expect(page(env)).toEqual({ review_path: '/dana/launch%20plan/reviews/3' }));

  it('returns nothing before the repository or review has an address', () => {
    expect(page({ T3X_WEB_URL: 'https://t3x.example.test' }, null)).toEqual({});
    expect(reviewPage('/dana/launch', undefined, {})).toEqual({});
  });
});
