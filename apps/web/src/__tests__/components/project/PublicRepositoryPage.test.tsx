// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { PublicRepositoryPage } from '@/components/project/PublicRepositoryPage';

const mocks = vi.hoisted(() => ({
  path: '',
  query: '',
  copy: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
  read: vi.fn(),
  viewer: 'guest',
}));
vi.mock('next/navigation', () => ({
  usePathname: () => mocks.path,
  useSearchParams: () => new URLSearchParams(mocks.query),
  useRouter: () => ({ replace: mocks.replace, refresh: mocks.refresh, push: vi.fn() }),
}));
vi.mock('@/hooks/shared/useClipboard', () => ({ useClipboard: () => ({ copy: mocks.copy }) }));
vi.mock('@/infrastructure/explore', () => ({ fetchPublicRepository: mocks.read }));
vi.mock('@/hooks/explore/useExploreSession', () => ({
  useExploreSession: () => ({ viewer: mocks.viewer }),
}));
vi.mock('@/components/explore/PublicProjectWorks', () => ({
  PublicProjectWorks: () => null,
  usePublishedSchemas: () => ({}),
  publicReleaseHref: () => '',
}));

const repository = {
  project: {
    projectId: 'p1',
    name: 'kyoto',
    namespace: 'dana',
    path: '/dana/kyoto',
    description: 'Family trip',
    tags: [],
    icon: null,
    fields: 2,
  },
  readme: null,
  values: {
    content: { trees: [{ key: 'trip', slots: { budget: '$3,200', days: 'Three' }, children: [] }] },
    schema: null,
    commits: [
      {
        hash: 'sha256:abc',
        message: 'Plan the trip',
        operations: 2,
        who: 'dana',
        at: '2026-12-01T00:00:00Z',
      },
    ],
    moreCommits: false,
  },
};
const page = (viewer: 'guest' | 'member' = 'guest') => (
  <PublicRepositoryPage viewer={viewer} unavailable={<p>Repository unavailable</p>} />
);

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mocks.viewer = 'guest';
  mocks.path = '/dana/kyoto';
  mocks.query = '';
  mocks.copy.mockResolvedValue(true);
  mocks.read.mockReset().mockResolvedValue(repository);
});

it('shows a visitor the values, with only the parts that everyone may open', async () => {
  render(page());
  expect(await screen.findByText('$3,200')).toBeVisible();
  const group = screen.getByText('$3,200').closest('details')!;
  const summary = group.querySelector('summary')!;
  fireEvent.click(summary);
  expect(group.open).toBe(false);
  fireEvent.click(summary);
  expect(group.open).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Show trip / budget in structure' }));
  expect(screen.getByRole('button', { name: 'budget' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByLabelText('Selected field')).toHaveTextContent('$3,200');
  expect(screen.getAllByText('$3,200')).toHaveLength(1);
  expect(screen.getByRole('heading', { level: 1, name: 'kyoto' })).toBeVisible();
  const tabs = screen.getByRole('navigation', { name: 'Project views' });
  expect([...tabs.querySelectorAll('a')].map((link) => link.getAttribute('href'))).toEqual([
    '/dana/kyoto',
    '/dana/kyoto/schemas',
    '/dana/kyoto/history',
  ]);
  expect(screen.queryByText(/README/)).toBeNull();
  expect(screen.queryByText('Branches')).toBeNull();
});

it('returns a visitor to the same page after signing in', async () => {
  mocks.path = '/dana/kyoto/history';
  render(page());
  expect(await screen.findByText('Plan the trip')).toBeVisible();
  const link = screen.getByRole('link', { name: 'Sign in' });
  expect(new URL(link.getAttribute('href')!, 'http://local').searchParams.get('callbackUrl')).toBe(
    '/dana/kyoto/history'
  );
});

it('says so when the owner shares only the introduction', async () => {
  mocks.path = '/dana/kyoto/history';
  mocks.read.mockResolvedValue({ ...repository, values: null });
  render(page());
  expect(await screen.findByText('The owner shares only the introduction')).toBeVisible();
  expect(screen.queryByRole('navigation', { name: 'Project views' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Structure' })).toBeNull();
});

it('looks the same for a private and a missing project', async () => {
  mocks.read.mockResolvedValue(null);
  render(page('member'));
  expect(await screen.findByText('Repository unavailable')).toBeVisible();
  expect(screen.queryByRole('navigation', { name: 'Project views' })).toBeNull();
});

it('moves an old address of a renamed project to its own', async () => {
  mocks.path = '/dana/old-name/schemas';
  render(page());
  await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/dana/kyoto/schemas'));
});

it('gives someone who signed in elsewhere their own access without leaving the page', async () => {
  mocks.viewer = 'member';
  render(page());
  await waitFor(() => expect(mocks.refresh).toHaveBeenCalled());
});

it.each([
  'member',
  'guest',
] as const)('shows the full nested document to a %s without a copy', async (viewer) => {
  const body = 'A long chapter. '.repeat(15) + 'UAT should cover the whole task.';
  mocks.read.mockResolvedValue({
    ...repository,
    values: {
      ...repository.values,
      schema: { name: 't3x/document', version: 'v1', definition: {} },
      content: {
        trees: [
          {
            key: 'document',
            slots: {},
            children: [
              {
                key: 'overview',
                slots: { title: 'Project notes', summary: 'Reading plan' },
                children: [],
              },
              {
                key: 'sections',
                slots: {},
                children: [
                  { key: 'setup', slots: { title: 'First', body: 'Opening.' }, children: [] },
                  { key: 'testing', slots: { title: 'Check the flow', body }, children: [] },
                ],
              },
            ],
          },
        ],
      },
    },
  });
  render(page(viewer));
  expect(await screen.findByRole('heading', { name: 'Project notes' })).toBeVisible();
  expect(screen.getByText(body)).toBeVisible();
  const input = screen.getByRole('searchbox', { name: 'Find public fields' });
  fireEvent.change(input, { target: { value: 'UAT' } });
  expect(screen.getByRole('button', { name: /Check the flow.*UAT/ })).toHaveTextContent(
    'document / sections / testing / body'
  );
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(document.activeElement).toHaveTextContent(body);
  fireEvent.click(screen.getByRole('button', { name: 'Structure' }));
  expect(screen.getByRole('button', { name: 'Tree' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByLabelText('Selected field')).toHaveTextContent(
    'document / sections / testing / body'
  );
  expect(screen.getByLabelText('Selected field')).toHaveTextContent(body);
  fireEvent.click(screen.getByRole('button', { name: 'Code' }));
  expect(screen.getByText('Public fields')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Copy JSON' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'Overview' }));
  expect(document.activeElement).toHaveTextContent(body);
  expect(screen.getByText('UAT').tagName).toBe('MARK');
  expect(screen.queryByRole('button', { name: 'Use this' })).toBeNull();
});

it('clears values and Use this when returning to a withdrawn project', async () => {
  mocks.read
    .mockResolvedValueOnce({
      ...repository,
      use: { kind: 'project', projectId: 'p1', content: true, structure: false },
    })
    .mockResolvedValue(null);
  render(page());
  expect(await screen.findByText('$3,200')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Use this' })).toBeVisible();
  act(() => {
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  });
  expect(await screen.findByText('Repository unavailable')).toBeVisible();
  expect(screen.queryByText('$3,200')).toBeNull();
  expect(screen.queryByText('Use this')).toBeNull();
});

it('keeps late entries readable and copies whitespace, false, zero and null as stored', async () => {
  const raw = '  heading\n\n    next line\n  ';
  const slots = Object.fromEntries(
    Array.from({ length: 12 }, (_, i) => ['field' + (i + 1), 'value ' + (i + 1)])
  );
  const rootValues = { version: 0 };
  mocks.read.mockResolvedValue({
    ...repository,
    values: {
      ...repository.values,
      content: {
        rootValues,
        trees: [
          {
            key: 'test',
            slots: {
              ...slots,
              'a.b': raw,
              empty: '',
              list: [],
              record: {},
              unset: null,
              enabled: false,
            },
            children: [],
          },
        ],
      },
    },
  });
  render(page());
  const more = await screen.findByRole('button', { name: 'Show 10 more' });
  expect(screen.queryByText('value 9')).toBeNull();
  more.focus();
  fireEvent.click(more);
  expect(screen.getByText('value 9').closest('[data-field]')).toHaveFocus();
  expect(screen.getByText('value 9')).toBeVisible();
  expect(screen.getByText('value 12')).toBeVisible();
  for (const text of ['Empty text', 'Empty list', 'Empty object'])
    expect(screen.getByText(text)).toBeVisible();
  for (const [path, expected] of [
    ['test / "a.b"', raw],
    ['test / empty', ''],
    ['test / list', '[]'],
    ['test / record', '{}'],
    ['test / unset', 'null'],
    ['test / enabled', 'false'],
    ['version', '0'],
  ]) {
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy ' + path }));
    });
    expect(mocks.copy).toHaveBeenLastCalledWith(expected);
  }
  fireEvent.click(screen.getByRole('button', { name: 'Show test / "a.b" in structure' }));
  expect(screen.getByLabelText('Selected field').textContent).toContain(raw);
  expect(localStorage.getItem('t3x.public.state')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Code' }));
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Copy JSON' }));
  });
  const json = JSON.parse(mocks.copy.mock.lastCall?.[0]);
  expect(json.test['a.b']).toBe(raw);
  expect(json.version).toBe(0);
  expect(json).not.toHaveProperty('commits');
  expect(json).not.toHaveProperty('relations');
});

it('locates a hit inside a collapsed list beyond item eight, including on return', async () => {
  const items = Array.from({ length: 12 }, (_, i) => ({ body: 'paragraph ' + (i + 1) }));
  mocks.read.mockResolvedValue({
    ...repository,
    values: { ...repository.values, content: { trees: [], rootValues: { data: { items } } } },
  });
  render(page());
  const input = await screen.findByRole('searchbox', { name: 'Find public fields' });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Copy data / items as JSON' }));
  });
  expect(JSON.parse(mocks.copy.mock.lastCall?.[0])).toEqual(items);
  fireEvent.change(input, { target: { value: 'paragraph 12' } });
  const result = screen.getByRole('button', { name: /data \/ items \/ \[11\] \/ body/ });
  expect(fireEvent.touchStart(result)).toBe(true);
  expect(fireEvent.touchEnd(result)).toBe(true);
  fireEvent.click(result);
  expect(document.activeElement).toHaveTextContent('paragraph 12');
  expect(document.activeElement?.closest('details')).toHaveAttribute('open');
  fireEvent.change(input, { target: { value: 'missing' } });
  expect(screen.getByText('No matching fields')).toBeVisible();
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(screen.queryByText('No matching fields')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Structure' }));
  expect(screen.getByLabelText('Selected field')).toHaveTextContent('paragraph 12');
  const parent = screen.getByRole('button', { name: 'body', pressed: true }).closest('details');
  if (!parent) throw new Error('Expected an open parent in the tree');
  parent.open = false;
  fireEvent.change(input, { target: { value: 'paragraph 12' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(parent).toHaveAttribute('open');
  fireEvent.click(screen.getByRole('button', { name: 'Back to overview' }));
  expect(document.activeElement).toHaveTextContent('paragraph 12');
  expect(localStorage.getItem('t3x.public.state')).toBe('structure');
});

it('returns no public fields for a selected branch, even during client navigation', () => {
  mocks.query = 'branch=private';
  render(page('member'));
  expect(screen.getByText('Repository unavailable')).toBeVisible();
  expect(mocks.read).not.toHaveBeenCalled();
});

it('waits for a new anonymous response on session change and ignores a late success', async () => {
  let release!: (data: typeof repository) => void;
  mocks.read
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        })
    )
    .mockResolvedValue(null);
  render(page('member'));
  const signal = mocks.read.mock.calls[0][1];
  act(() => {
    window.dispatchEvent(new Event('t3x:session-reads-invalidated'));
  });
  expect(await screen.findByText('Repository unavailable')).toBeVisible();
  expect(signal.aborted).toBe(true);
  await act(async () => release(repository));
  expect(screen.queryByText('$3,200')).toBeNull();
  expect(screen.getByText('Repository unavailable')).toBeVisible();
});

it('drops the selected field and search while a new route loads and supports retry', async () => {
  const { rerender } = render(page());
  fireEvent.click(await screen.findByRole('button', { name: 'Show trip / days in structure' }));
  const input = screen.getByRole('searchbox');
  fireEvent.change(input, { target: { value: 'budget' } });
  expect(screen.getByText('1 matching field')).toBeVisible();
  mocks.read.mockRejectedValueOnce(new Error('Unavailable')).mockResolvedValue(null);
  mocks.path = '/dana/other';
  rerender(page());
  expect(screen.queryByLabelText('Selected field')).toBeNull();
  expect(screen.queryByText('1 matching field')).toBeNull();
  expect(screen.queryByText('Three')).toBeNull();
  fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('Repository unavailable')).toBeVisible();
});

it('distinguishes an empty main from a withheld Schema', async () => {
  mocks.read.mockResolvedValue({
    ...repository,
    values: { content: null, schema: null, commits: [], moreCommits: false },
  });
  const { rerender } = render(page());
  expect(await screen.findByText('Nothing here yet')).toBeVisible();
  expect(screen.queryByRole('searchbox')).toBeNull();
  mocks.path = '/dana/kyoto/schemas';
  rerender(page());
  expect(await screen.findByText('No public Schema')).toBeVisible();
  expect(screen.queryByText(/has no Schema/)).toBeNull();
});

it('reads only the public definition and keeps member presentation choices separate', async () => {
  mocks.path = '/dana/kyoto/schemas';
  localStorage.setItem('t3x.schema.definition', 'yaml');
  mocks.read.mockResolvedValue({
    ...repository,
    values: {
      ...repository.values,
      schema: {
        name: 'trip',
        version: 'v3',
        definition: {
          nodes: {
            trip: {
              requiredSlots: ['days'],
              slots: { days: { type: 'string', description: 'Length of stay', maxLength: 9 } },
            },
          },
        },
      },
    },
  });
  render(page());
  const definition = await screen.findByLabelText('Schema definition v3');
  expect(definition).toHaveTextContent('Length of stay');
  expect(definition).toHaveTextContent(/required/i);
  expect(definition).toHaveTextContent('string');
  fireEvent.click(screen.getByRole('button', { name: 'YAML' }));
  expect(definition).toHaveTextContent('Public Schema definition');
  expect(definition).toHaveTextContent('maxLength: 9');
  fireEvent.click(screen.getByRole('button', { name: 'Structure' }));
  expect(localStorage.getItem('t3x.schema.definition')).toBe('yaml');
  expect(screen.queryByText(/exact version/)).toBeNull();
});

it('labels the recent history limit and exposes no protected detail links', async () => {
  mocks.path = '/dana/kyoto/history';
  const commits = Array.from({ length: 30 }, (_, i) => ({
    ...repository.values.commits[0],
    hash: String(i),
    message: 'Entry ' + i,
  }));
  mocks.read.mockResolvedValue({
    ...repository,
    values: { ...repository.values, commits, moreCommits: true },
  });
  render(page());
  expect(await screen.findByText('Latest 30 commits on main')).toBeVisible();
  expect(screen.getByText('Entry 29')).toBeVisible();
  expect(screen.getByRole('region', { name: 'History' }).querySelector('a')).toBeNull();
});
