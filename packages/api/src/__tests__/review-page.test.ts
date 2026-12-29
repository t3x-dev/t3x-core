import type { DraftActionLedger } from '@t3x-dev/application';
import { describe, expect, it } from 'vitest';
import { reviewedDraftActions, reviewPage } from '../lib/review-page';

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

it('names the conversation turn behind a generated edit only within its project', () => {
  const action = (uri?: string) => ({
    actionId: 'a',
    channel: 'assistant',
    actor: { kind: 'human', id: 'user:dana' },
    publishedAt: '2026-12-28T00:00:00.000Z',
    operations: [{ set: { path: 'a/b', value: 1 } }, { set: { path: 'a/b', value: 2 } }],
    ...(uri ? { generation: { preparation: { context: { sources: [{ uri }] } } } } : {}),
  });
  const ledger = {
    actions: [
      action('t3x://projects/p%201/conversations/c%2F1/turns/sha256%3Aabc'),
      action('t3x://projects/other/conversations/c/turns/sha256%3Aabc'),
      action('t3x://projects/p%201/materials/m'),
      action(),
    ],
  } as unknown as DraftActionLedger;
  expect(reviewedDraftActions('p 1', ledger)?.map((item) => item.source)).toEqual([
    { conversation_id: 'c/1', turn_hash: 'sha256:abc' },
    undefined,
    undefined,
    undefined,
  ]);
  expect(reviewedDraftActions('p 1', ledger)?.[0]?.paths).toEqual(['a/b']);
});

it('gives the words of the requesting turn that an edit rests on, and no others', () => {
  const uri = 't3x://projects/p/conversations/c/turns/sha256%3Aabc';
  const cite = (from: string, quote: unknown) => ({
    resource: { uri: from },
    locator: { scheme: 't3x.text-quote/v1', value: { quote, occurrence: 0 } },
  });
  const ledger = {
    actions: [
      {
        actionId: 'a',
        channel: 'assistant',
        actor: { kind: 'human', id: 'user:dana' },
        publishedAt: '2026-12-28T00:00:00.000Z',
        operations: [{ set: { path: 'a', value: 1 } }],
        generation: {
          preparation: {
            context: { sources: [{ uri }] },
            bindings: [
              { evidence: [cite(uri, 'on 12 March'), cite('t3x://projects/p/materials/m', 'Fee')] },
              { evidence: [cite(uri, 'on 12 March'), cite(uri, 7)] },
              {},
            ],
          },
        },
      },
    ],
  } as unknown as DraftActionLedger;
  expect(reviewedDraftActions('p', ledger)?.[0]?.source?.quotes).toEqual(['on 12 March']);
});

it('names only what an edit wrote, not the rest of the list or object around it', () => {
  const ledger = {
    actions: [
      {
        actionId: 'a',
        channel: 'mcp',
        actor: { kind: 'agent', id: 'agent:1' },
        publishedAt: '2026-12-28T00:00:00.000Z',
        operations: [
          { append: { path: 'list', value: { key: 'undo', slots: {} } } },
          { append: { path: 'tags', value: 'new' } },
          { populate: { path: 'terms', values: { fee: 1, 'due date': 2 } } },
          { clone: { from: 'old', to: 'copy' } },
          { move: { from: 'here', to: 'there' } },
        ],
      },
    ],
  } as unknown as DraftActionLedger;
  expect(reviewedDraftActions('p', ledger)?.[0]?.paths).toEqual([
    'list/[key="undo"]',
    'tags',
    'terms/"fee"',
    'terms/"due date"',
    'copy',
    'here',
    'there',
  ]);
});
