// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { PublicRepositoryPage } from '@/components/project/PublicRepositoryPage';
import { clearQueryCache } from '@/hooks/shared/useQuery';

const mocks = vi.hoisted(() => ({
  path: '',
  replace: vi.fn(),
  refresh: vi.fn(),
  read: vi.fn(),
  viewer: 'guest',
  search: '',
  listIssues: vi.fn(),
  getIssue: vi.fn(),
  push: vi.fn(),
  listPulls: vi.fn(),
  getPull: vi.fn(),
  comment: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => mocks.path,
  useSearchParams: () => new URLSearchParams(mocks.search),
  useRouter: () => ({ replace: mocks.replace, refresh: mocks.refresh, push: mocks.push }),
}));
vi.mock('@/infrastructure/explore', () => ({ fetchPublicRepository: mocks.read }));
vi.mock('@/queries/publicPullRequests', () => ({
  fetchPublicPullRequests: mocks.listPulls,
  fetchPublicPullRequest: mocks.getPull,
  commentOnPublicPullRequest: mocks.comment,
}));
vi.mock('@/queries/issues', () => ({
  listProjectIssues: mocks.listIssues,
  getProjectIssue: mocks.getIssue,
}));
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
  issues: 'off',
  branch: 'main',
  branches: null as string[] | null,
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
const issue = {
  number: 3,
  title: 'Is this too far?',
  body: '',
  status: 'open',
  about: { path: 'trip/hotel', branch: 'main', commit: 'c1', value: 'Near Gion' },
  now: { path: 'trip/hotel', commit: 'c1', value: 'Near Gion' },
  author_id: '@ben_k',
  created_at: '2026-12-30T00:00:00.000Z',
  updated_at: '2026-12-30T00:00:00.000Z',
  events: [],
  fixed_by: [],
  can_answer: false,
  can_change_status: false,
};
const page = (viewer: 'guest' | 'member' = 'guest') => (
  <PublicRepositoryPage viewer={viewer} unavailable={<p>Repository unavailable</p>} />
);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.viewer = 'guest';
  mocks.path = '/dana/kyoto';
  mocks.search = '';
  clearQueryCache();
  mocks.listIssues.mockResolvedValue({
    issues: [issue],
    counts: { open: 1, closed: 0 },
    next_before: null,
  });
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

const signInTarget = (link: HTMLElement) =>
  new URL(link.getAttribute('href')!, 'http://local').searchParams.get('callbackUrl');

it('lets a guest read issues and asks for a sign-in to write', async () => {
  mocks.read.mockResolvedValue({ ...repository, issues: 'everyone' });
  mocks.path = '/dana/kyoto/community';
  const list = render(page());
  const row = await screen.findByRole('link', { name: /Is this too far/ });
  expect(row).toHaveAttribute('href', '/dana/kyoto/issues/3');
  expect(row).toHaveTextContent('@ben_k');
  expect(mocks.listIssues.mock.calls[0]![2]).toBe('guest');
  expect(signInTarget(screen.getByRole('link', { name: 'New issue' }))).toBe(
    '/dana/kyoto/community?new=1'
  );
  list.unmount();
  mocks.path = '/dana/kyoto/issues/3';
  mocks.getIssue.mockResolvedValue(issue);
  render(page());
  expect(signInTarget(await screen.findByRole('link', { name: 'Sign in to answer' }))).toBe(
    '/dana/kyoto/issues/3'
  );
  expect(screen.queryByLabelText('Your answer')).toBeNull();
});

it('lets a signed-in visitor answer, and close only their own issue', async () => {
  mocks.read.mockResolvedValue({ ...repository, issues: 'everyone' });
  mocks.path = '/dana/kyoto/issues/3';
  mocks.getIssue.mockResolvedValue({ ...issue, can_answer: true });
  render(page('member'));
  expect(await screen.findByLabelText('Your answer')).toBeVisible();
  expect(mocks.getIssue.mock.calls[0]![2]).toBe('visitor');
  expect(screen.queryByRole('button', { name: /Close/ })).toBeNull();
  // The advice about pull requests is for people who can merge one.
  expect(screen.queryByText(/Fixes #3/)).toBeNull();
});

it('opens the form for a new issue after signing in', async () => {
  mocks.read.mockResolvedValue({ ...repository, issues: 'everyone' });
  mocks.path = '/dana/kyoto/community';
  mocks.search = 'new=1';
  render(page('member'));
  expect(await screen.findByLabelText('Title')).toBeVisible();
});

it('says who writes when only collaborators do, and hides issues that are not public', async () => {
  mocks.read.mockResolvedValue({ ...repository, issues: 'members' });
  mocks.path = '/dana/kyoto/community';
  mocks.search = 'new=1';
  const members = render(page('member'));
  expect(await screen.findByText('Only collaborators can write here.')).toBeVisible();
  expect(screen.queryByLabelText('Title')).toBeNull();
  members.unmount();
  mocks.listIssues.mockClear();
  mocks.read.mockResolvedValue(repository);
  render(page());
  expect(await screen.findByText('The issues of this project are not public')).toBeVisible();
  expect(screen.queryByRole('link', { name: 'Community' })).toBeNull();
  expect(mocks.listIssues).not.toHaveBeenCalled();
});

const pull = {
  number: 4,
  title: 'A quieter hotel',
  status: 'ready',
  source_branch: 'hotels',
  target_branch: 'main',
  author: '@dana',
  updated_at: '2026-12-31T00:00:00.000Z',
  created_at: '2026-12-31T00:00:00.000Z',
  description: 'The first one is loud',
  schema_changes: 0,
  review: {
    nodes: [],
    changes: [
      {
        id: 'c1',
        node: 'trip',
        path: '/hotel',
        kind: 'updated',
        from: 'source',
        conflict: false,
        source: 'Near the river',
        target: 'Near Gion',
      },
    ],
  },
  comments: [],
  can_comment: false,
};
const open = { ...repository, issues: 'everyone', branches: ['main', 'hotels'] };

it('lets a guest read pull requests and asks for a sign-in to comment', async () => {
  mocks.read.mockResolvedValue(open);
  mocks.listPulls.mockResolvedValue({
    pull_requests: [pull],
    counts: { open: 1, done: 0 },
    next_before: null,
  });
  mocks.path = '/dana/kyoto/reviews';
  const list = render(page());
  const row = await screen.findByRole('link', { name: /A quieter hotel/ });
  expect(row).toHaveAttribute('href', expect.stringContaining('/dana/kyoto/pull-requests?pr=4'));
  expect(row).toHaveTextContent('@dana');
  expect(screen.getByRole('link', { name: 'Reviews' })).toHaveAttribute('aria-current', 'page');
  list.unmount();

  mocks.path = '/dana/kyoto/pull-requests';
  mocks.search = 'pr=4&prTab=overview';
  mocks.getPull.mockResolvedValue(pull);
  render(page());
  expect(await screen.findByText('Near the river')).toBeVisible();
  expect(mocks.getPull.mock.calls[0]!.slice(0, 3)).toEqual(['p1', '4', false]);
  expect(screen.queryByLabelText('Add a comment')).toBeNull();
  expect(screen.queryByRole('button', { name: /merge|close/i })).toBeNull();
  expect(signInTarget(screen.getByRole('link', { name: 'Sign in to comment' }))).toBe(
    '/dana/kyoto/pull-requests?pr=4&prTab=overview'
  );
});

it('lets a signed-in visitor comment, and resolve nothing', async () => {
  mocks.read.mockResolvedValue(open);
  mocks.path = '/dana/kyoto/pull-requests';
  mocks.search = 'pr=4';
  mocks.getPull.mockResolvedValue({
    ...pull,
    can_comment: true,
    comments: [
      {
        id: 'a',
        pull_request_number: 4,
        body: 'Is breakfast included?',
        author_id: '@ben_k',
        created_at: '2026-12-31T10:00:00.000Z',
        from_visitor: true,
        about: null,
        resolved: null,
        answered: null,
      },
    ],
  });
  mocks.comment.mockResolvedValue(pull);
  render(page('member'));
  expect(await screen.findByText('Is breakfast included?')).toBeVisible();
  expect(screen.queryByRole('button', { name: /Resolve/ })).toBeNull();
  fireEvent.change(screen.getByLabelText('Add a comment'), { target: { value: 'Yes' } });
  fireEvent.click(screen.getByRole('button', { name: 'Comment' }));
  await waitFor(() => expect(mocks.comment).toHaveBeenCalledWith('p1', '4', 'Yes'));
});

it('stays on the chosen branch, which the other parts do not have', async () => {
  mocks.read.mockResolvedValue({ ...open, branch: 'hotels' });
  mocks.path = '/dana/kyoto/branches/hotels';
  render(page());
  expect(await screen.findByText('$3,200')).toBeVisible();
  expect(JSON.parse(mocks.read.mock.calls[0]![0])).toEqual(['dana', 'kyoto', 'hotels']);
  const tabs = screen.getByRole('navigation', { name: 'Project views' });
  expect([...tabs.querySelectorAll('a')].map((link) => link.getAttribute('href'))).toEqual([
    '/dana/kyoto/branches/hotels',
    '/dana/kyoto/branches/hotels/schemas',
    '/dana/kyoto/branches/hotels/history',
    '/dana/kyoto/reviews',
    '/dana/kyoto/community',
  ]);
});

it('says so when the pull requests are not public', async () => {
  mocks.path = '/dana/kyoto/reviews';
  render(page());
  expect(await screen.findByText('The pull requests of this project are not public')).toBeVisible();
  expect(screen.queryByRole('link', { name: 'Reviews' })).toBeNull();
  expect(mocks.listPulls).not.toHaveBeenCalled();
});
