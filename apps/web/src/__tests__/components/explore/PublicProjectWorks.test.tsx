// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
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
const snapshot = (id: string) => ({
  title: `Handbook ${id}`,
  snapshotId: id,
  summary: '',
  tags: [],
  publisher: { namespaceId: 'space', slug: 'team' },
  publishedAt: '2026-12-02T00:00:00Z',
});
const reply = (items: unknown[], next: string | null = null) =>
  Response.json({ success: true, data: { items, has_more: !!next, next_cursor: next } });

afterEach(() => vi.unstubAllGlobals());

it('independently pages exact Schema and Content links exclusively through guest reads', async () => {
  const fetch = vi.fn(async (path: string, options: RequestInit) => {
    const url = new URL(path, 'http://localhost');
    expect(options.credentials).toBe('omit');
    switch (url.pathname) {
      case '/api/v1/public/explore/catalog':
        expect(url.searchParams.get('publicSourceProjectId')).toBe('repo');
        return url.searchParams.has('cursor')
          ? reply([schema('1.0')])
          : reply([schema('2.0')], 'next-schema');
      case '/api/v1/public/explore/content':
        expect(url.searchParams.get('projectId')).toBe('repo');
        return url.searchParams.has('cursor')
          ? reply([snapshot('older')])
          : reply([snapshot('newer')], 'next-content');
      default:
        throw new Error(`Unexpected request: ${path}`);
    }
  });
  vi.stubGlobal('fetch', fetch);
  render(<PublicProjectWorks projectId="repo" />);
  const schemas = within(screen.getByRole('region', { name: 'Schema versions' }));
  const content = within(screen.getByRole('region', { name: 'Content snapshots' }));
  expect(await schemas.findByRole('link', { name: /Guide 2.0/ })).toHaveAttribute(
    'href',
    '/explore/schemas/team/guide/2.0'
  );
  expect(await content.findByRole('link', { name: /Handbook newer/ })).toHaveAttribute(
    'href',
    '/explore/content/newer'
  );
  fireEvent.click(schemas.getByRole('button', { name: 'Load more' }));
  expect(await schemas.findByRole('link', { name: /Guide 1.0/ })).toHaveAttribute(
    'href',
    '/explore/schemas/team/guide/1.0'
  );
  expect(content.getAllByRole('link')).toHaveLength(1);
  fireEvent.click(content.getByRole('button', { name: 'Load more' }));
  expect(await content.findByRole('link', { name: /Handbook older/ })).toHaveAttribute(
    'href',
    '/explore/content/older'
  );
  expect(schemas.getAllByRole('link')).toHaveLength(2);
  expect(fetch).toHaveBeenCalledTimes(4);
});

it('retries the failed section and shows separate empty results', async () => {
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
  render(<PublicProjectWorks projectId="empty" />);
  expect(
    await screen.findByText('No public Content snapshots linked to this project.')
  ).toBeInTheDocument();
  fireEvent.click(
    within(await screen.findByRole('alert')).getByRole('button', { name: 'Try again' })
  );
  expect(
    await screen.findByText('No public Schema versions linked to this project.')
  ).toBeInTheDocument();
  expect(fetch.mock.calls.filter(([url]) => url.includes('explore/content'))).toHaveLength(1);
});
