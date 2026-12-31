// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PublicProjectWorks } from '@/components/explore/PublicProjectWorks';

const schema = (version: string) => ({
  identity: {
    artifactId: 'guide',
    canonicalName: 'team/guide',
    displayName: 'Guide',
    description: null,
    tags: [],
    family: 'open',
    publisher: 'team',
    ownerProjectId: null,
    visibility: 'community',
    metadataRevision: 0,
  },
  release: {
    artifactVersionId: `guide-${version}`,
    version,
    hash: 'sha256:' + 'a'.repeat(64),
    kind: 'schema',
    status: 'published',
    publishedAt: '2026-12-01',
  },
  definition: { pathCount: 2, provides: [], requires: [] },
  contentKind: 'definition',
  formats: ['json'],
  validation: 'not-run',
  license: null,
});
const reply = (items: unknown[], next: string | null = null) =>
  Response.json({ success: true, data: { items, has_more: !!next, next_cursor: next } });

afterEach(() => vi.unstubAllGlobals());

it('pages exact Schema links exclusively through guest reads', async () => {
  const fetch = vi.fn(async (path: string, options: RequestInit) => {
    const url = new URL(path, 'http://localhost');
    expect(options.credentials).toBe('omit');
    switch (url.pathname) {
      case '/api/v1/public/explore/catalog':
        expect(url.searchParams.get('publicSourceProjectId')).toBe('repo');
        return url.searchParams.has('cursor')
          ? reply([schema('1.0')])
          : reply([schema('2.0')], 'next-schema');
      default:
        throw new Error(`Unexpected request: ${path}`);
    }
  });
  vi.stubGlobal('fetch', fetch);
  render(<PublicProjectWorks projectId="repo" />);
  const schemas = within(await screen.findByRole('region', { name: 'Schema versions' }));
  expect(await schemas.findByRole('link', { name: /Guide 2.0/ })).toHaveAttribute(
    'href',
    '/explore/schemas/team/guide/2.0'
  );
  fireEvent.click(schemas.getByRole('button', { name: 'Load more' }));
  expect(await schemas.findByRole('link', { name: /Guide 1.0/ })).toHaveAttribute(
    'href',
    '/explore/schemas/team/guide/1.0'
  );
  expect(schemas.getAllByRole('link')).toHaveLength(2);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('retries the failed section and says nothing when nothing is published', async () => {
  let failed = false;
  const fetch = vi.fn(async (url: string) => {
    if (url.includes('explore/catalog') && !failed) {
      failed = true;
      return Response.json(
        { success: false, error: { code: 'UNAVAILABLE', message: 'Directory unavailable' } },
        { status: 500 }
      );
    }
    return reply([]);
  });
  vi.stubGlobal('fetch', fetch);
  const view = render(<PublicProjectWorks projectId="empty" />);
  fireEvent.click(
    within(await screen.findByRole('alert')).getByRole('button', { name: 'Try again' })
  );
  await waitFor(() => expect(view.container).toBeEmptyDOMElement());
});
