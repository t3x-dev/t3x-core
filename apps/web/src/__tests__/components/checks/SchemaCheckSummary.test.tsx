// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectChecksPage } from '@/components/checks/ProjectChecksPage';
import type { CheckRecord } from '@/domain/project/checks';
import { clearQueryCache } from '@/hooks/shared/useQuery';

const mocks = vi.hoisted(() => ({
  branches: vi.fn(),
  list: vi.fn(),
  detail: vi.fn(),
  view: vi.fn(),
  query: '',
}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/owner/repo/checks',
  useSearchParams: () => new URLSearchParams(mocks.query),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock('@/infrastructure/branches', async (original) => ({
  ...(await original<typeof import('@/infrastructure/branches')>()),
  listBranches: mocks.branches,
}));
vi.mock('@/queries/checks', () => ({
  fetchProjectChecks: mocks.list,
  fetchProjectCheck: mocks.detail,
}));

vi.mock('@/queries/commitByHash', () => ({
  fetchCommitByHash: async () => ({ branch: 'main' }),
}));
vi.mock('@/infrastructure/commits', async (original) => ({
  ...(await original<typeof import('@/infrastructure/commits')>()),
  getCommitTransitionView: mocks.view,
}));

const HEAD = `sha256:${'a'.repeat(64)}`;

function review(
  validation: Record<string, unknown>,
  { commit = HEAD, decision = 'accepted', payload = {} } = {}
): CheckRecord {
  return {
    id: 'review:r2',
    address: 'review-2',
    kind: 'review',
    created_at: '2026-12-28T00:00:00Z',
    payload: {
      ...payload,
      snapshot: {
        objects: { commit: { digest: commit } },
        transition: { decision: { outcome: decision }, checks: { validation } },
      },
    },
  };
}
const observed = (outcome: string, predicate = {}) => ({
  observation: 'observed',
  outcomes: [outcome],
  runs: [{ predicate }],
});

function serve(records: CheckRecord[]) {
  mocks.list.mockImplementation(async (_project: string, query: string) => ({
    records: new URLSearchParams(query).has('commit') ? records : [],
    next_cursor: null,
  }));
}
const summary = () => screen.findByRole('region', { name: 'Schema check' });

describe('Schema check in Run', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.resetAllMocks();
    clearQueryCache();
    mocks.query = '';
    mocks.branches.mockResolvedValue({
      branches: [{ name: 'main', head_commit_hash: HEAD, project_id: 'p' }],
      limit: 50,
      offset: 0,
    });
  });

  it('answers for the newest version and opens the saved evidence', async () => {
    serve([review(observed('passed'))]);
    render(<ProjectChecksPage projectId="p" />);
    const region = await summary();
    expect(await within(region).findByText('Passed')).toBeVisible();
    expect(region).toHaveTextContent('Newest version of main');
    expect(within(region).getByRole('link', { name: 'View result' })).toHaveAttribute(
      'href',
      '/owner/repo/checks/review-2?check=validation'
    );
    expect(mocks.detail).not.toHaveBeenCalled();
    // The check above is the whole answer, so nothing points away from it.
    expect(screen.queryByRole('link', { name: 'Open Workspace' })).toBeNull();
  });

  it('finds the check that a merge saved with its commit', async () => {
    serve([]);
    mocks.view.mockResolvedValue({
      mode: 'transition',
      checks: {
        validation: observed('passed', { run: { recordedAt: '2026-12-30T00:00:00Z' } }),
      },
    });
    render(<ProjectChecksPage projectId="p" />);
    const region = await screen.findByRole('region', { name: 'Schema check' });
    await waitFor(() => expect(region).toHaveTextContent('The content follows its schema.'));
    expect(region).toHaveTextContent('Checked');
    expect(within(region).queryByRole('link', { name: 'View result' })).toBeNull();
    expect(mocks.view).toHaveBeenCalledWith('p', 'main', HEAD, expect.anything());
  });

  it('shows the first problems of a failure and keeps an override visible', async () => {
    const gaps = ['one', 'two', 'three', 'four'].map((path) => ({
      path,
      code: 'REQUIRED_SLOT_MISSING',
      message: `${path} is required.`,
    }));
    const failed = review(observed('failed', { gaps }), { decision: 'overridden' });
    serve([review(observed('failed'), { decision: 'overridden' })]);
    mocks.detail.mockResolvedValue(failed);
    render(<ProjectChecksPage projectId="p" />);
    const region = await summary();
    expect(await within(region).findByText('Failed')).toBeVisible();
    expect(region).toHaveTextContent('4 problems found. Committed anyway with a recorded reason.');
    expect(region).toHaveTextContent('three is required.');
    expect(region).not.toHaveTextContent('four is required.');
    expect(region).toHaveTextContent('1 more in the full result');
  });

  it.each([
    ['nothing was saved', []],
    ['only another version was checked', [review(observed('passed'), { commit: 'sha256:old' })]],
    ['the review recorded no schema check', [review({ observation: 'no_statement_observed' })]],
  ])('never shows a pass when %s', async (_name, records) => {
    serve(records);
    render(<ProjectChecksPage projectId="p" />);
    const region = await summary();
    expect(await within(region).findByText('Not checked')).toBeVisible();
    expect(region).not.toHaveTextContent('Passed');
    expect(within(region).queryByRole('link')).not.toBeInTheDocument();
  });

  it('explains a change that touched only the schema', async () => {
    serve([
      review(
        { observation: 'no_statement_observed', outcomes: [], runs: [] },
        { payload: { content_validation: 'not_applicable' } }
      ),
    ]);
    render(<ProjectChecksPage projectId="p" />);
    expect(await within(await summary()).findByText('Not applicable')).toBeVisible();
  });

  it('reads the result again on Refresh and says when it cannot be loaded', async () => {
    serve([review(observed('passed'))]);
    render(<ProjectChecksPage projectId="p" />);
    const region = await summary();
    expect(await within(region).findByText('Passed')).toBeVisible();
    mocks.list.mockRejectedValue(new Error('offline'));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(region).toHaveTextContent('could not be loaded'));
    expect(region).not.toHaveTextContent('Passed');
  });

  it('stays out of filtered lists and repositories without a version', async () => {
    serve([review(observed('passed'))]);
    mocks.query = 'kind=schema';
    const filtered = render(<ProjectChecksPage projectId="p" />);
    expect(await screen.findByRole('heading', { name: 'No runs match this scope' })).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Schema check' })).not.toBeInTheDocument();
    expect(mocks.branches).not.toHaveBeenCalled();
    filtered.unmount();
    mocks.query = '';
    localStorage.clear();
    mocks.branches.mockResolvedValue({ branches: [], limit: 50, offset: 0 });
    render(<ProjectChecksPage projectId="p" />);
    expect(await screen.findByRole('heading', { name: 'No checks or runs yet' })).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Schema check' })).not.toBeInTheDocument();
  });
});
