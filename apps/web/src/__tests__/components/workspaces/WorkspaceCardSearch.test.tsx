// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { WorkspaceCardSearch } from '@/components/workspaces/WorkspaceCardSearch';

const api = vi.hoisted(() => ({ listCommits: vi.fn(), getCommitChanges: vi.fn() }));
vi.mock('@/infrastructure/commits', () => api);

const date = '2026-12-11T10:00:00Z';
const commit = (hash: string) => ({
  hash,
  message: `Saved ${hash}`,
  project_id: 'project',
  committed_at: date,
});
const page = (hash: string, value: string) => ({
  projectId: 'project',
  commitDigest: hash,
  committedAt: date,
  source: 'commit_diff',
  base: {},
  current: { owner: value },
  netDiff: [{ nodeId: 'owner', path: 'owner', after: value }],
  schemaCards: [],
  schemaReview: null,
  nextBeforeSequence: null,
});

function search() {
  const onContent = vi.fn();
  render(
    <WorkspaceCardSearch
      projectId="project"
      draft={{
        content: [
          { nodeId: 'draft', path: 'plan/owner', before: '学习计划', after: 'Draft owner' },
        ],
        schema: [],
        onContent,
        onSchema: vi.fn(),
      }}
    >
      <span>Open</span>
    </WorkspaceCardSearch>
  );
  const input = screen.getByRole('searchbox', { name: 'Search change cards' });
  return {
    input,
    onContent,
    type: (value: string) => fireEvent.change(input, { target: { value } }),
  };
}

beforeEach(() => {
  api.listCommits.mockReset().mockResolvedValue([commit('first'), commit('second')]);
  api.getCommitChanges
    .mockReset()
    .mockImplementation(async (_project, hash) => page(hash, '学习报告'));
});

it('groups keyword matches by commit, keeps draft changes separate and refines without reloading', async () => {
  const { type, onContent, input } = search();
  type('  ');
  expect(screen.getByText('Open')).toBeVisible();
  expect(api.listCommits).not.toHaveBeenCalled();
  type('学习  OwNeR');
  expect(await screen.findByText('3 matching cards')).toBeVisible();
  expect(screen.queryByText('Open')).toBeNull();
  for (const name of ['Commit first', 'Commit second', 'Current draft']) {
    expect(within(screen.getByRole('region', { name })).getAllByRole('button')).toHaveLength(1);
  }
  type('计划 owner');
  expect(screen.getByText('1 matching card')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /Draft owner/ }));
  expect(onContent).toHaveBeenCalledWith(expect.objectContaining({ path: 'plan/owner' }));
  type('no such card');
  expect(screen.getByText('No matching cards')).toBeVisible();
  expect(api.listCommits).toHaveBeenCalledTimes(1);
  expect(api.getCommitChanges).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole('button', { name: 'Clear card search' }));
  expect(input).toHaveFocus();
  expect(screen.getByText('Open')).toBeVisible();
});

it('searches later commit and action pages and opens the exact archived action with a way back', async () => {
  api.listCommits.mockImplementation(async (_project, _branch, limit, offset) =>
    offset ? [commit('older')] : Array.from({ length: limit }, (_, index) => commit(String(index)))
  );
  api.getCommitChanges.mockImplementation(async (_project, hash, before) => {
    if (hash !== 'older') return page(hash, 'No match');
    const value = before ? 'Earlier reminder' : 'Latest value';
    return {
      ...page(hash, 'Latest value'),
      source: 'authoring',
      nextBeforeSequence: before ? null : 3,
      actions: [
        {
          action: {
            actionId: value,
            sequence: before ? 2 : 3,
            actor: { kind: 'human', id: 'sample' },
            channel: 'manual',
            publishedAt: date,
            reason: 'Update reminder',
          },
          cards: [{ nodeId: 'owner', path: 'owner', after: value }],
          before: {},
          after: { owner: value },
        },
      ],
      schemaCards: [
        {
          settingsId: 'schema-card',
          settings: {
            name: 'reminder',
            action: 'add_slot',
            nodePath: 'tasks',
            intent: 'Add a reminder',
          },
        },
      ],
    };
  });
  const { type } = search();
  type('reminder');
  const group = await screen.findByRole('region', { name: 'Commit older' });
  expect(within(group).getAllByRole('button')).toHaveLength(2);
  fireEvent.click(within(group).getByRole('button', { name: /Owner/ }));
  expect(await screen.findByText('Selected action · A2')).toBeVisible();
  expect(api.getCommitChanges).toHaveBeenLastCalledWith(
    'project',
    'older',
    3,
    expect.any(AbortSignal)
  );
  fireEvent.click(screen.getByRole('button', { name: 'Back to results' }));
  expect(screen.getByText('2 matching cards')).toBeVisible();
  expect(api.listCommits).toHaveBeenCalledTimes(2);
});

it('rejects mismatched histories, keeps partial results and cancels outstanding reads on clear', async () => {
  api.getCommitChanges.mockResolvedValueOnce(page('wrong', 'Other owner'));
  const { type } = search();
  type('owner');
  expect(await screen.findByRole('alert')).toHaveTextContent('Some commits');
  expect(screen.queryByText('Saved first')).toBeNull();
  expect(screen.getByText('Saved second')).toBeVisible();
  api.getCommitChanges.mockImplementation(() => new Promise(() => {}));
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(api.getCommitChanges).toHaveBeenCalledTimes(4));
  const signal = api.getCommitChanges.mock.calls[3][3];
  type('');
  expect(signal.aborted).toBe(true);
  expect(screen.getByText('Open')).toBeVisible();
});

it('matches the changed fields of a nested object without attributing its children to the parent', async () => {
  const trees = [
    {
      key: 'course',
      slots: { title: 'Course' },
      children: [
        { key: 'report', slots: { title: '学习报告', description: '发送给家长' }, children: [] },
      ],
    },
  ];
  api.listCommits.mockResolvedValue([commit('first')]);
  api.getCommitChanges.mockResolvedValue({
    ...page('first', ''),
    base: { trees: [] },
    current: { trees },
    netDiff: [{ nodeId: 'content', path: 'trees', before: [], after: trees }],
  });
  const { type } = search();
  type('家长');
  expect(await screen.findByText('1 matching card')).toBeVisible();
  const group = within(screen.getByRole('region', { name: 'Commit first' }));
  expect(group.getByRole('button', { name: /学习报告/ })).toBeVisible();
  expect(group.queryByText('Course')).toBeNull();
  type('report 家长');
  expect(screen.getByText('1 matching card')).toBeVisible();
});
