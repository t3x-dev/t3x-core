// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { PublicRepositoryPage } from '@/components/project/PublicRepositoryPage';

const mocks = vi.hoisted(() => ({
  path: '',
  replace: vi.fn(),
  refresh: vi.fn(),
  read: vi.fn(),
  viewer: 'guest',
}));
vi.mock('next/navigation', () => ({
  usePathname: () => mocks.path,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: mocks.replace, refresh: mocks.refresh, push: vi.fn() }),
}));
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
  mocks.viewer = 'guest';
  mocks.path = '/dana/kyoto';
  mocks.read.mockResolvedValue(repository);
});

it('shows a visitor the values, with only the parts that everyone may open', async () => {
  render(page());
  // A visitor has no Structure view, so the file opens in place.
  expect(await screen.findByText('$3,200')).toBeVisible();
  const file = screen.getByRole('button', { name: /^trip\.yaml/ });
  fireEvent.click(file);
  expect(screen.queryByText('$3,200')).toBeNull();
  fireEvent.click(file);
  fireEvent.click(screen.getByRole('treeitem', { name: /budget/ }));
  // The value shows once, open or not.
  expect(screen.getAllByText('$3,200')).toHaveLength(1);
  expect(screen.getByRole('treeitem', { name: /budget/ })).toHaveAttribute('aria-selected', 'true');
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
