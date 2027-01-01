// @vitest-environment jsdom

import '@testing-library/jest-dom';
import type { ProjectIssueDetail } from '@t3x-dev/api-client';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { IssueList } from '@/components/issues/IssueList';
import { IssuePage } from '@/components/issues/IssuePage';
import { NewIssue } from '@/components/issues/NewIssue';
import { clearQueryCache } from '@/hooks/shared/useQuery';

const nav = vi.hoisted(() => ({ query: '', replace: vi.fn() }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/team/trip/community',
  useSearchParams: () => new URLSearchParams(nav.query),
  useRouter: () => nav,
}));
const api = vi.hoisted(() => ({
  listProjectIssues: vi.fn(),
  getProjectIssue: vi.fn(),
  createProjectIssue: vi.fn(),
  addProjectIssueEvent: vi.fn(),
}));
vi.mock('@/queries/issues', () => api);
const pullRequest = vi.hoisted(() => vi.fn());
vi.mock('@/queries/projectPullRequests', () => ({ fetchProjectPullRequest: pullRequest }));

const issue: ProjectIssueDetail = {
  number: 5,
  title: 'Is this too far?',
  body: 'See #2.',
  status: 'open',
  about: { path: 'bookings.yaml/hotel', branch: 'main', commit: 'c1', value: 'Near Gion' },
  author_id: 'human:local-user',
  created_at: '2026-12-30T00:00:00.000Z',
  updated_at: '2026-12-30T00:00:00.000Z',
  now: { path: null, commit: 'c2' },
  events: [],
  fixed_by: [],
  can_answer: true,
  can_change_status: true,
};
const place = { projectId: 'p1', repositoryPath: '/team/trip' };

beforeEach(() => {
  nav.query = '';
  for (const mock of [nav.replace, pullRequest, ...Object.values(api)]) mock.mockReset();
  clearQueryCache();
});
afterEach(cleanup);

it('lists what an issue is about, with its number and a link', async () => {
  api.listProjectIssues.mockResolvedValue({
    issues: [issue],
    counts: { open: 1, closed: 2 },
    next_before: 5,
  });
  render(<IssueList {...place} />);
  const row = await screen.findByRole('link', { name: /Is this too far\? #5/ });
  expect(row).toHaveAttribute('href', '/team/trip/issues/5');
  expect(row).toHaveTextContent('bookings.yaml › Hotel, Near Gion');
  expect(screen.getByRole('link', { name: 'Done 2' })).toHaveAttribute(
    'href',
    '/team/trip/community?state=done'
  );
  expect(screen.getByRole('link', { name: 'Older issues' })).toHaveAttribute(
    'href',
    '/team/trip/community?before=5'
  );
});

it('raises an issue about the value it was opened from, and keeps the words when that fails', async () => {
  nav.query = 'new=1&about=bookings.yaml%2Fhotel&on=plan';
  api.createProjectIssue.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(issue);
  render(<NewIssue {...place} />);
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Too far?' } });
  fireEvent.click(screen.getByRole('button', { name: 'Raise issue' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('The issue was not raised.');
  expect(screen.getByLabelText('Title')).toHaveValue('Too far?');
  fireEvent.click(screen.getByRole('button', { name: 'Raise issue' }));
  await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/team/trip/issues/5'));
  expect(api.createProjectIssue).toHaveBeenLastCalledWith(
    'p1',
    {
      title: 'Too far?',
      body: '',
      about: { path: 'bookings.yaml/hotel', branch: 'plan' },
    },
    'team'
  );
});

it('says when the value is gone and closes only with a reason', async () => {
  api.getProjectIssue.mockResolvedValue(issue);
  api.addProjectIssueEvent.mockResolvedValue({ ...issue, status: 'closed' });
  render(<IssuePage {...place} number="5" />);
  expect(await screen.findByLabelText('About')).toHaveTextContent(
    'This is no longer on main. It was Near Gion when this was raised.'
  );
  expect(screen.getByRole('link', { name: '#2' })).toHaveAttribute('href', '/team/trip/issues/2');
  const close = screen.getByRole('button', { name: 'Close with this reason' });
  expect(close).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Your answer'), { target: { value: 'Fine as it is' } });
  fireEvent.click(close);
  await waitFor(() =>
    expect(api.addProjectIssueEvent).toHaveBeenCalledWith(
      'p1',
      5,
      {
        kind: 'closed',
        body: 'Fine as it is',
      },
      'team'
    )
  );
  await waitFor(() => expect(screen.getByLabelText('Your answer')).toHaveValue(''));
});

it('shows a reader the answers without a form', async () => {
  api.getProjectIssue.mockResolvedValue({
    ...issue,
    status: 'closed',
    can_answer: false,
    can_change_status: false,
    events: [
      {
        id: 'e1',
        kind: 'closed',
        body: '',
        pull_request_number: 6,
        actor_id: 'human:local-user',
        created_at: issue.created_at,
      },
    ],
  });
  render(<IssuePage {...place} number="5" />);
  expect(await screen.findByLabelText('Answers')).toHaveTextContent('Fixed in #6');
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
});

it('opens the pull request when the number belongs to one', async () => {
  api.getProjectIssue.mockRejectedValue(Object.assign(new Error('no'), { code: 'NOT_FOUND' }));
  pullRequest.mockResolvedValue({ number: 2 });
  render(<IssuePage {...place} number="2" />);
  await waitFor(() =>
    expect(nav.replace).toHaveBeenCalledWith(
      expect.stringMatching(/^\/team\/trip\/pull-requests\?pr=2/)
    )
  );
});
