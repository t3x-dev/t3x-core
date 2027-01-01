// @vitest-environment jsdom
import '@testing-library/jest-dom';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectChecksPage } from '@/components/checks/ProjectChecksPage';
import type { CheckRecord } from '@/domain/project/checks';
import { repositoryLocation } from '@/domain/project/repositoryLocation';
import { prefetchProjectCheckList, useProjectChecks } from '@/hooks/projects/useProjectChecks';
import { useRunLogSearch, useRunPagination } from '@/hooks/projects/useRunPagination';
import { clearQueryCache } from '@/hooks/shared/useQuery';

const mocks = vi.hoisted(() => ({
  address: vi.fn(),
  list: vi.fn(),
  detail: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
  query: '',
  pathname: '/owner/repo/checks',
}));
vi.mock('next/navigation', () => ({
  usePathname: () => mocks.pathname,
  useSearchParams: () => new URLSearchParams(mocks.query),
  useRouter: () => ({ push: mocks.push, replace: mocks.replace }),
}));
vi.mock('@/queries/repositoryObjectAddresses', () => ({
  getRepositoryObjectAddress: mocks.address,
}));
vi.mock('@/queries/checks', () => ({
  fetchProjectChecks: mocks.list,
  fetchProjectCheck: mocks.detail,
}));

const record: CheckRecord = {
  id: 'review:r12',
  kind: 'review',
  created_at: '2026-10-23T00:00:00Z',
  payload: {
    workspace_id: 'ws:main',
    snapshot_id: 'r12',
    snapshot: {
      review: { precondition: { workspaceRevision: 12, refName: 'main' } },
      transition: {
        checks: {
          objectIntegrity: 'verified',
          replay: { observation: 'observed', outcomes: ['verified'] },
          validation: {
            observation: 'observed',
            outcomes: ['failed'],
            runs: [
              {
                predicate: {
                  gaps: [
                    {
                      code: 'EVIDENCE_MISSING',
                      path: 'summary/audience',
                      message: 'Accepted evidence is required.',
                    },
                  ],
                },
              },
            ],
          },
        },
      },
    },
  },
};

describe('Repository Checks', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.resetAllMocks();
    clearQueryCache();
    window.history.replaceState(null, '', '/');
    mocks.query = '';
    mocks.pathname = '/owner/repo/checks';
    mocks.list.mockResolvedValue({ records: [record], next_cursor: 'older' });
    mocks.detail.mockResolvedValue(record);
  });
  it('reuses the in-flight Run navigation read and refetches on Refresh', async () => {
    let complete!: (result: { records: CheckRecord[]; next_cursor: null }) => void;
    mocks.list.mockReturnValueOnce(
      new Promise((resolve) => {
        complete = resolve;
      })
    );
    prefetchProjectCheckList('p');
    expect(mocks.list).toHaveBeenCalledWith('p', 'exclude=review', expect.any(AbortSignal));
    render(<ProjectChecksPage projectId="p" />);
    await act(async () => complete({ records: [record], next_cursor: null }));
    expect(await screen.findByRole('link', { name: /Snapshot r12/ })).toBeVisible();
    expect(mocks.list).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(2));
  });

  it('pauses selected validation tracking while hidden and stops at a terminal state', async () => {
    vi.useFakeTimers();
    let hidden = true;
    const visibility = vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
    const running = { ...record, kind: 'validation', payload: { status: 'running' } };
    mocks.detail
      .mockResolvedValueOnce(running)
      .mockResolvedValueOnce({ ...running, payload: { status: 'passed' } });
    const page = renderHook(() => useProjectChecks('p', 'validation-1', ''));
    try {
      await act(async () => {});
      await act(() => vi.advanceTimersByTimeAsync(10_000));
      expect(mocks.detail).toHaveBeenCalledTimes(1);
      hidden = false;
      await act(async () => document.dispatchEvent(new Event('visibilitychange')));
      expect(mocks.detail).toHaveBeenCalledTimes(2);
      await act(() => vi.advanceTimersByTimeAsync(10_000));
      expect(mocks.detail).toHaveBeenCalledTimes(2);
      expect(mocks.list).not.toHaveBeenCalled();
    } finally {
      page.unmount();
      visibility.mockRestore();
      vi.useRealTimers();
    }
  });

  it('restores Run filters on plain entry and leaves targeted PR results unconstrained', async () => {
    const page = <ProjectChecksPage projectId="p" />;
    const first = render(page);
    const type = () => screen.findByRole('combobox', { name: 'Record type' });
    fireEvent.change(await type(), { target: { value: 'review' } });
    first.unmount();
    mocks.query = 'pr=17';
    const scoped = render(page);
    expect(await type()).toHaveValue('');
    expect(mocks.list).toHaveBeenCalledWith('p', 'pr=17', expect.any(AbortSignal));
    scoped.unmount();
    mocks.query = '';
    const returned = render(page);
    expect(await type()).toHaveValue('review');
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    returned.unmount();
    render(page);
    expect(await type()).toHaveValue('');
  });

  it('clears the empty result scope and retains the Run tab and source navigation', async () => {
    mocks.pathname = '/project/p';
    mocks.query =
      'tab=checks&q=missing&kind=review&workspace=w&pr=p&commit=c&cursor=older&returnTo=%2Fsource';
    mocks.list.mockResolvedValue({ records: [], next_cursor: null });
    render(<ProjectChecksPage projectId="p" />);
    expect(await screen.findByRole('heading', { name: 'No runs match this scope' })).toBeVisible();
    expect(screen.queryByText(/Prepare a review/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(window.location.pathname + window.location.search).toBe(
      '/project/p?tab=checks&returnTo=%2Fsource'
    );
    expect(mocks.push).not.toHaveBeenCalled();
  });
  it('keeps search available when the unfiltered list has only reviews to find', async () => {
    mocks.query = 'q=&kind=';
    mocks.list.mockResolvedValue({ records: [], next_cursor: null });
    render(<ProjectChecksPage projectId="p" />);
    expect(await screen.findByRole('heading', { name: 'No checks or runs yet' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Open Workspace' })).toHaveAttribute(
      'href',
      '/owner/repo/workspace-shell'
    );
    // A short list needs no search, so one press opens it.
    expect(screen.queryByLabelText('Search run records')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Find a run' }));
    expect(screen.getByLabelText('Search run records')).toHaveFocus();
    expect(screen.getByRole('combobox', { name: 'Record type' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument();
  });
  it.each([
    [
      '/owner/repo/checks',
      'returnTo=%2Fowner%2Frepo%2Fbranches%2Fwork%252Fone%2Fworkspaces%3Fworkspace%3Dprivate',
      '/owner/repo/branches/work%2Fone/workspace-shell',
    ],
    [
      '/project/p',
      'tab=checks&branch=work%2Fone&candidate=private',
      '/project/p?tab=workspace-shell&branch=work%2Fone',
    ],
    [
      '/owner/repo/checks',
      'returnTo=%2Fowner%2Fother%2Fbranches%2Fdev%2Fworkspaces',
      '/owner/repo/workspace-shell',
    ],
  ])('opens the repository chat without passing private scope from %s?%s', async (path, query, href) => {
    mocks.pathname = path;
    mocks.query = query;
    mocks.list.mockResolvedValue({ records: [], next_cursor: null });
    render(<ProjectChecksPage projectId="p" />);
    expect(await screen.findByRole('link', { name: 'Open Workspace' })).toHaveAttribute(
      'href',
      href
    );
  });
  it('opens the exact record and preserves list filters in its return link', async () => {
    mocks.query = 'workspace=ws%3Amain&kind=review';
    render(<ProjectChecksPage projectId="p" />);
    const link = await screen.findByRole('link', { name: /Snapshot r12/ });
    const url = new URL(link.getAttribute('href') ?? '', 'http://localhost');
    expect(url.pathname).toBe('/owner/repo/checks/review%3Ar12');
    expect(url.searchParams.get('returnTo')).toBe(
      '/owner/repo/checks?workspace=ws%3Amain&kind=review'
    );
    fireEvent.click(screen.getByRole('button', { name: /Older records/ }));
    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith(
        'p',
        'kind=review&workspace=ws%3Amain&cursor=older',
        expect.any(AbortSignal)
      )
    );
    expect(window.location.pathname).toBe('/owner/repo/checks');
    expect(window.location.search).toBe('?workspace=ws%3Amain&kind=review');
    expect(mocks.push).not.toHaveBeenCalled();
  });
  it('consumes a legacy cursor and restores it only on the same browser entry', async () => {
    mocks.query = 'q=device&cursor=older';
    const view = render(<ProjectChecksPage projectId="p" />);
    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith(
        'p',
        'cursor=older&q=device',
        expect.any(AbortSignal)
      )
    );
    expect(window.location.search).toBe('?q=device');
    view.unmount();
    clearQueryCache();
    mocks.query = 'q=device';
    const refreshed = render(<ProjectChecksPage projectId="p" />);
    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith(
        'p',
        'cursor=older&q=device',
        expect.any(AbortSignal)
      )
    );
    refreshed.unmount();
    clearQueryCache();
    window.history.replaceState(null, '', '/owner/repo/checks?q=device');
    render(<ProjectChecksPage projectId="p" />);
    await waitFor(() =>
      expect(mocks.list).toHaveBeenLastCalledWith('p', 'q=device', expect.any(AbortSignal))
    );
  });

  it('returns from Run details to the previous same-tab page without a cursor in either address', () => {
    const list = '/owner/repo/checks';
    const detail = `${list}/review-12`;
    window.history.replaceState(null, '', list);
    const { result, rerender } = renderHook(
      ({ pathname }) => useRunPagination(pathname, '', pathname !== list),
      { initialProps: { pathname: list } }
    );
    act(() => result.current.openPage('older'));
    result.current.rememberDetail(detail);
    window.history.pushState(null, '', detail);
    rerender({ pathname: detail });
    expect(result.current.returnToPrevious).toBe(true);
    act(() => result.current.replaceDetail(detail + '?check=evidence'));
    expect(window.location.search).toBe('?check=evidence');
    expect(result.current.returnToPrevious).toBe(true);
  });
  it('keeps a log search in this tab and only on the same project, run and excerpt', () => {
    const open = (project = 'p', run = 'v1', excerpt = 'step:1') =>
      renderHook(() => useRunLogSearch(project, run, excerpt));
    const first = open();
    act(() => first.result.current[1]('a private query'));
    first.unmount();
    expect(open('elsewhere').result.current[0]).toBe('');
    expect(open('p', 'v2').result.current[0]).toBe('');
    expect(open('p', 'v1', 'step:2').result.current[0]).toBe('');
    const same = open();
    expect(same.result.current[0]).toBe('a private query');
    act(() => same.result.current[1](''));
    expect(open().result.current[0]).toBe('');
    expect(window.location.href).not.toContain('private');
  });
  it('opens an unfiltered Run record without encoding the default return path', async () => {
    const { rerender } = render(<ProjectChecksPage projectId="p" />);
    const path = '/owner/repo/checks/review%3Ar12';
    expect(await screen.findByRole('link', { name: /Snapshot r12/ })).toHaveAttribute('href', path);

    mocks.pathname = path;
    rerender(<ProjectChecksPage projectId="p" recordId="review%3Ar12" />);
    expect(screen.getByRole('link', { name: 'Run', exact: true })).toHaveAttribute(
      'href',
      '/owner/repo/checks'
    );
  });
  it('finds a matching outcome after an empty server page and preserves filters on return', async () => {
    mocks.query = 'kind=review&result=failed';
    const other = {
      ...record,
      id: 'review:passed',
      payload: { ...record.payload, snapshot: { transition: { checks: {} } } },
    };
    mocks.list
      .mockResolvedValueOnce({ records: [other], next_cursor: 'second' })
      .mockResolvedValueOnce({ records: [record], next_cursor: 'more' });
    render(<ProjectChecksPage projectId="p" />);
    const row = await screen.findByRole('link', { name: /Snapshot r12/ });
    expect(mocks.list.mock.calls.map(([, query]) => query)).toEqual([
      'kind=review',
      'kind=review&cursor=second',
    ]);
    expect(mocks.detail).not.toHaveBeenCalled();
    expect(
      new URL(row.getAttribute('href')!, 'http://localhost').searchParams.get('returnTo')
    ).toBe('/owner/repo/checks?kind=review&result=failed');
    expect(screen.getByRole('combobox', { name: 'Check result' })).toHaveValue('failed');
    expect(screen.getByRole('button', { name: 'Older records' })).toBeEnabled();
    fireEvent.change(screen.getByRole('combobox', { name: 'Check result' }), {
      target: { value: 'passed' },
    });
    expect(window.location.search).toBe('?kind=review&result=passed');
  });
  it('resolves a repository commit number after access and never drops an existing scope', async () => {
    mocks.query = 'q=Commit+%2310&workspace=ws%3Amain';
    mocks.address.mockResolvedValue({ id: 'sha256:recorded', number: '10' });
    render(<ProjectChecksPage projectId="p" />);
    await screen.findByRole('link', { name: /Snapshot r12/ });
    expect(mocks.address).toHaveBeenCalledWith('p', 'commit', '10');
    expect(mocks.list).toHaveBeenCalledWith(
      'p',
      'workspace=ws%3Amain&commit=sha256%3Arecorded',
      expect.any(AbortSignal)
    );
  });
  it('does not mistake an unsuccessful page read or a repeated cursor for no matches', async () => {
    mocks.query = 'result=passed';
    mocks.list.mockResolvedValue({ records: [record], next_cursor: 'loop' });
    render(<ProjectChecksPage projectId="p" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Runs did not load');
    expect(mocks.list).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('No runs match this scope')).not.toBeInTheDocument();
  });
  it('keeps distinct Transitions at the same revision in their original positions', async () => {
    const committed = {
      ...record,
      id: 'review:second',
      payload: {
        ...record.payload,
        snapshot_id: 'second',
        transition_id: 'trn_different',
        snapshot: {
          ...(record.payload.snapshot as object),
          objects: { commit: { digest: 'sha256:commit' } },
          review: { precondition: { workspaceRevision: 12, refName: 'main' } },
        },
      },
    };
    const other = {
      ...record,
      id: 'review:other',
      payload: { ...record.payload, workspace_id: 'ws:other', snapshot_id: 'other' },
    };
    mocks.list.mockResolvedValue({ records: [committed, other, record], next_cursor: 'older' });
    render(<ProjectChecksPage projectId="p" />);
    const rows = within(await screen.findByRole('list', { name: 'Check results' })).getAllByRole(
      'listitem'
    );
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('Snapshot second');
    expect(rows[0]).toHaveTextContent('Done');
    expect(rows[1]).toHaveTextContent('ws:other');
    expect(rows[2]).toHaveTextContent('Snapshot r12');
    expect(rows[2]).not.toHaveTextContent('Done');
    // Revision numbers stay out of the list. The title still has the exact version.
    expect(screen.getAllByTitle('ws:main · r12')).toHaveLength(2);
    expect(screen.queryByText(/Before the decision/)).not.toBeInTheDocument();
  });
  it('links both snapshots in one row and keeps a recorded override separate from the failure', async () => {
    const before = structuredClone(record);
    before.address = 'review-19';
    before.payload.transition_id = 'trn_same';
    before.payload.review_digest = 'fixed';
    before.payload.operation_preview = { name: 'set', path: 'list/title', total: 1 };
    const snapshot = before.payload.snapshot as {
      review: { precondition: object };
      transition: object;
    };
    Object.assign(snapshot.review.precondition, {
      proposalDigest: 'proposal',
      statementDigests: ['one'],
    });
    Object.assign(snapshot, { objects: { result: { digest: 'sha256:result' } } });
    Object.assign(snapshot.transition, { decision: { observation: 'not_supplied' } });
    const receipt = structuredClone(before);
    receipt.id = 'review:second';
    receipt.address = 'review-20';
    receipt.payload.snapshot_id = 'second';
    Object.assign((receipt.payload.snapshot as typeof snapshot).transition, {
      decision: { outcome: 'overridden' },
    });
    mocks.list.mockResolvedValue({ records: [receipt, before], next_cursor: null });
    render(<ProjectChecksPage projectId="p" />);
    const row = await screen.findByRole('listitem');
    expect(row).toHaveTextContent('Set Title in List');
    expect(row).toHaveTextContent('Blocked');
    expect(row).toHaveTextContent('Schema validation');
    expect(row).toHaveTextContent('Overridden');
    expect(screen.getByRole('link', { name: /Review #20/ })).toHaveAttribute(
      'href',
      '/owner/repo/checks/review-20'
    );
    expect(screen.getByRole('link', { name: /Review #19/ })).toHaveAttribute(
      'href',
      '/owner/repo/checks/review-19'
    );
  });
  it('opens the failing check with its findings and the explicit override reason', async () => {
    const receipt = structuredClone(record);
    Object.assign((receipt.payload.snapshot as { transition: object }).transition, {
      decision: { outcome: 'overridden', rationale: { value: 'Manual exception' } },
    });
    mocks.detail.mockResolvedValue(receipt);
    render(<ProjectChecksPage projectId="p" recordId="review:r12" />);
    const target = await screen.findByRole('region', { name: 'Checked target' });
    expect(target).toHaveTextContent('Failed');
    expect(target).toHaveTextContent('Overridden');
    expect(screen.getByText(/Manual exception/, { selector: 'p' })).toBeVisible();
    expect(screen.getByRole('region', { name: 'Selected check' })).toHaveTextContent(
      'Accepted evidence is required.'
    );
    expect(screen.getByRole('tab', { name: /Findings/ })).toBeVisible();
    expect(screen.queryByRole('tab', { name: /Trace|Logs/ })).toBeNull();
  });
  it('keeps a stale version and its original outcome visible together in the list', async () => {
    mocks.query = 'result=stale';
    mocks.list.mockResolvedValue({
      records: [
        {
          kind: 'validation',
          id: 'validation:v',
          address: 'validation-4',
          created_at: record.created_at,
          payload: {
            workflow_name: 'Checklist',
            workspace_id: 'workspace_branch:main',
            status: 'failed',
            gate_status: 'stale',
            draft_revision: { workspace_revision: 30, composition_revision: 12 },
          },
        },
      ],
      next_cursor: null,
    });
    render(<ProjectChecksPage projectId="p" />);
    const row = await screen.findByRole('link', { name: /Checklist/ });
    expect(row).toHaveTextContent('Failed, out of date');
    expect(row).toHaveTextContent('Validation #4, main');
    expect(within(row).getByTitle('main · r30 · Content r12')).toBeVisible();
  });
  it('opens a passed snapshot directly on evidence even if the last log tab is unavailable', async () => {
    localStorage.setItem('t3x.run.panel:p', 'logs');
    const passed = structuredClone(record);
    passed.address = 'review-12';
    passed.payload.operation_preview = { name: 'set', path: 'list/title', total: 1 };
    const snapshot = passed.payload.snapshot as { transition: object };
    Object.assign(snapshot.transition, {
      change: { operations: [{ set: { path: 'list/title' } }] },
      checks: {
        replay: {
          observation: 'observed',
          outcomes: ['verified'],
          runs: [
            {
              predicate: { result: { digest: 'sha256:c0ffee1234' }, tool: { name: 'Replay tool' } },
            },
          ],
        },
        validation: { observation: 'observed', outcomes: ['passed'] },
        objectIntegrity: 'verified',
      },
    });
    mocks.detail.mockResolvedValue(passed);
    render(<ProjectChecksPage projectId="p" recordId="review:r12" />);
    const detail = await screen.findByRole('region', { name: 'Selected check' });
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Set Title in List');
    expect(screen.getByRole('heading', { level: 1 }).parentElement).toHaveTextContent('Review #12');
    expect(detail).toHaveTextContent('Replayed State');
    expect(detail).toHaveTextContent('c0ffee1');
    expect(detail).toHaveTextContent('Replay tool');
    expect(screen.getByText('3 of 3 passed')).toBeVisible();
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.queryByRole('tabpanel')).toBeNull();
    expect(screen.queryByText(/No overall duration|Snapshot saved/)).toBeNull();
    expect(localStorage.getItem('t3x.run.panel:p')).toBe('logs');
  });
  it('still explains an empty trace when opened by an explicit older link', async () => {
    mocks.query = 'panel=trace';
    render(<ProjectChecksPage projectId="p" recordId="review:r12" />);
    expect(await screen.findByRole('tab', { name: 'Trace', selected: true })).toBeVisible();
    expect(screen.getByText(/No execution steps recorded/)).toBeVisible();
    expect(screen.getByRole('tab', { name: 'Overview' })).toBeVisible();
  });
  it('shows missing fields once in Overview and preserves the diagnostic in Findings', async () => {
    const path = 'items/reviewing_setup/done';
    const failed = {
      id: 'schema:test',
      address: 'schema-4',
      kind: 'schema',
      created_at: record.created_at,
      payload: {
        schema_name: 'Checklist',
        status: 'failed',
        commit_hash: 'sha256:abcdef00',
        gap_count: 1,
        result_json: {
          validation: {
            gaps: [
              {
                code: 'REQUIRED_SLOT_MISSING',
                path,
                message: path + ' is required before commit.',
              },
            ],
          },
        },
      },
    };
    mocks.detail.mockResolvedValue(failed);
    const page = render(<ProjectChecksPage projectId="p" recordId="schema-4" />);
    expect(await screen.findByText('Missing required field')).toBeVisible();
    expect(screen.getByText(path)).toBeVisible();
    expect(screen.queryByRole('navigation', { name: 'Checks in this record' })).toBeNull();
    expect(screen.queryByText('REQUIRED_SLOT_MISSING')).toBeNull();
    expect(screen.getByRole('link', { name: /View commit changes abcdef0/ })).toBeVisible();
    mocks.query = 'panel=findings';
    page.rerender(<ProjectChecksPage projectId="p" recordId="schema-4" />);
    expect(await screen.findByText('REQUIRED_SLOT_MISSING')).toBeVisible();
    expect(screen.getByRole('button', { name: /View check · Schema validation/ })).toBeVisible();
  });
  it('keeps available step traces and referenced logs even without a readable excerpt', async () => {
    const step = { id: 'step', name: 'Verify', status: 'failed', log_artifact_id: 'log-ref' };
    mocks.detail.mockResolvedValue({
      id: 'validation:test',
      address: 'validation-4',
      kind: 'validation',
      created_at: record.created_at,
      payload: { workflow_name: 'Checklist', status: 'failed', details: { steps: [step] } },
    });
    render(<ProjectChecksPage projectId="p" recordId="validation-4" />);
    expect(await screen.findByRole('tab', { name: /Trace/ })).toBeVisible();
    expect(screen.getByRole('tab', { name: 'Logs' })).toBeVisible();
    expect(screen.queryByRole('tab', { name: /Findings/ })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Verify' })).toBeVisible();
  });
  it('returns from the recorded result to the same Run and keeps its fixed snapshot distinct', async () => {
    mocks.pathname += '/review%3Ar12';
    mocks.query = 'check=replay&returnTo=%2Fowner%2Frepo%2Fhistory';
    mocks.detail.mockResolvedValue({
      ...record,
      payload: {
        ...record.payload,
        workspace_id: 'workspace_branch:main',
        snapshot: {
          ...(record.payload.snapshot as Record<string, unknown>),
          objects: { commit: { digest: 'sha256:actual' } },
        },
      },
    });
    render(<ProjectChecksPage projectId="p" recordId="review%3Ar12" />);
    const result = await screen.findByRole('link', { name: /Result commit actual/ });
    const target = new URL(result.getAttribute('href')!, location.href);
    expect(target.pathname).toBe('/owner/repo/branches/main/history');
    expect(target.searchParams.get('commit')).toBe('sha256:actual');
    expect(target.searchParams.get('returnTo')).toBe(mocks.pathname + '?check=replay');
    expect(screen.getByRole('link', { name: 'Open Review snapshot' })).toHaveAttribute(
      'href',
      expect.stringContaining('reviewSnapshot=r12')
    );
    fireEvent.click(screen.getByText('Version and evidence'));
    expect(screen.getByRole('link', { name: 'Open current Workspace' })).toHaveAttribute(
      'href',
      '/owner/repo/workspace-shell'
    );
    expect(screen.getByRole('link', { name: 'View result actual in State' })).toHaveAttribute(
      'href',
      expect.stringContaining('commit=sha256%3Aactual')
    );
  });
  it('reads immutable evidence, shows its gaps, and separates current editing from saved content', async () => {
    mocks.pathname += '/review%3Ar12';
    mocks.query = 'returnTo=%2Fowner%2Frepo%2Fworkspaces%3FworkspaceMode%3Dreview';
    render(<ProjectChecksPage projectId="p" recordId="review%3Ar12" />);
    expect(await screen.findByText('EVIDENCE_MISSING')).toBeInTheDocument();
    expect(screen.getByText('summary/audience')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Review snapshot' })).toHaveAttribute(
      'href',
      '/owner/repo/branches/main/workspaces?workspace=ws%3Amain&workspaceMode=review&reviewSnapshot=r12&returnTo=%2Fowner%2Frepo%2Fchecks%2Freview%253Ar12'
    );
    fireEvent.click(screen.getByText('Version and evidence'));
    expect(screen.getByRole('link', { name: 'Open current Workspace' })).toHaveAttribute(
      'href',
      '/owner/repo/workspace-shell?draft=ws%3Amain'
    );
    expect(mocks.detail).toHaveBeenCalledWith('p', 'review:r12', expect.any(AbortSignal));
    expect(mocks.list).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /Commit|Merge|Rerun/ })).not.toBeInTheDocument();
  });
  it('shows the saved non-applicability reason without claiming a missing validation run', async () => {
    const schemaOnly = structuredClone(record);
    schemaOnly.payload.content_validation = 'not_applicable';
    const snapshot = schemaOnly.payload.snapshot as {
      transition: { checks: { validation: unknown } };
    };
    snapshot.transition.checks.validation = { observation: 'not_observed', outcomes: [], runs: [] };
    mocks.detail.mockResolvedValue(schemaOnly);
    mocks.query = 'check=validation';
    render(<ProjectChecksPage projectId="p" recordId="review:r12" />);
    await screen.findByRole('button', { name: /Content validation/ });
    expect(screen.getByText(/no business content is being submitted/)).toBeInTheDocument();
    expect(screen.getAllByText('Not applicable').length).toBeGreaterThan(0);
    expect(screen.getByText('2 of 2 passed')).toBeVisible();
    expect(screen.queryByText('Not observed')).not.toBeInTheDocument();
  });

  it('never leaves a previous record visible when the requested record fails to load', async () => {
    const view = render(<ProjectChecksPage projectId="p" recordId="review:r12" />);
    await screen.findByText('EVIDENCE_MISSING');
    mocks.detail.mockRejectedValueOnce(new Error('Record unavailable'));
    view.rerender(<ProjectChecksPage projectId="p" recordId="review:missing" />);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Record unavailable'));
    expect(screen.queryByText('EVIDENCE_MISSING')).not.toBeInTheDocument();
  });
  it('returns to the originating PR check with one link and separates overall and item status', async () => {
    const source = '/owner/repo/pull-requests?pr=1&prTab=checks&prCheck=test';
    mocks.pathname = '/owner/repo/checks/pr-1';
    mocks.query = new URLSearchParams({ check: 'test', returnTo: source }).toString();
    mocks.detail.mockResolvedValue({
      id: 'pull-request:pr1',
      kind: 'pull-request',
      created_at: record.created_at,
      payload: {
        number: 1,
        title: 'Change',
        source_branch: 'dev',
        target_branch: 'main',
        checks: [
          { checkId: 'test', title: 'Source commit', status: 'passed', message: 'Matches' },
          { checkId: 'other', title: 'Other check', status: 'failed', message: 'Needs attention' },
        ],
      },
    });
    render(<ProjectChecksPage projectId="p" recordId="pr-1" repositoryPath="/owner/repo" />);
    expect(await screen.findByText('1 of 2 passed')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Back to PR #1 checks' })).toHaveAttribute(
      'href',
      source
    );
    expect(screen.queryByRole('link', { name: 'Open PR checks' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Source commit' })).toBeVisible();
    expect(screen.getByText('Overall check result')).toBeVisible();
  });

  it('never substitutes a new check for a replaced PR check ID', async () => {
    mocks.query = 'check=old';
    mocks.pathname = '/owner/repo/checks/pr-1';
    mocks.detail.mockResolvedValue({
      id: 'pull-request:pr1',
      kind: 'pull-request',
      created_at: record.created_at,
      payload: {
        number: 1,
        title: 'Change',
        source_branch: 'dev',
        target_branch: 'main',
        checks: [{ checkId: 'new', title: 'New check', status: 'passed', message: 'New result' }],
      },
    });
    render(<ProjectChecksPage projectId="p" recordId="pr-1" repositoryPath="/owner/repo" />);
    expect(await screen.findByText(/no longer in the saved PR summary/)).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'New check' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /New check/ })).not.toHaveAttribute('aria-current');
  });
  it('shows the result of every pull request check in the list', async () => {
    const pr = (number: number, checks: object[]) => ({
      id: `pull-request:${number}`,
      address: `pr-${number}`,
      kind: 'pull-request',
      created_at: record.created_at,
      payload: {
        number,
        title: `Change ${number}`,
        source_branch: 'dev',
        target_branch: 'main',
        checks,
      },
    });
    const check = (checkId: string, status: string) => ({ checkId, title: checkId, status });
    mocks.list.mockResolvedValue({
      records: [
        pr(1, [check('Conflict resolution', 'blocked'), check('Source commit', 'passed')]),
        pr(2, [check('a', 'passed'), check('b', 'passed')]),
        pr(3, []),
        {
          ...pr(4, []),
          payload: {
            ...pr(4, [check('a', 'passed'), check('b', 'passed')]).payload,
            readiness_current: false,
          },
        },
      ],
      next_cursor: null,
    });
    render(<ProjectChecksPage projectId="p" />);
    const [blocked, ready, none, moved] = within(
      await screen.findByRole('list', { name: 'Check results' })
    ).getAllByRole('listitem');
    expect(blocked).toHaveTextContent('1 of 2 passed · Conflict resolution');
    expect(blocked).toHaveTextContent('Blocked');
    expect(
      Array.from(blocked!.querySelectorAll('[data-check]'), (block) =>
        block.getAttribute('data-check')
      )
    ).toEqual(['blocked', 'passed']);
    expect(ready).toHaveTextContent('2 of 2 passed');
    expect(ready).toHaveTextContent('Ready');
    expect(none).toHaveTextContent('Not run yet');
    // A branch moved, so the passes no longer count.
    expect(moved).toHaveTextContent('2 of 2 passed, out of date');
    expect(moved).toHaveTextContent('Blocked');
  });

  it('says that a PR without results has not run, and leads back to it', async () => {
    mocks.detail.mockResolvedValue({
      id: 'pull-request:pr1',
      kind: 'pull-request',
      created_at: record.created_at,
      payload: {
        number: 1,
        title: 'Change',
        source_branch: 'feature',
        target_branch: 'main',
        checks: [],
      },
    });
    mocks.pathname = '/project/p/checks/pull-request%3Apr1';
    render(<ProjectChecksPage projectId="p" recordId="pull-request:pr1" />);
    expect(await screen.findByText(/No checks have run for this pull request/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open PR checks' })).toHaveAttribute(
      'href',
      '/project/p?tab=pull-requests&pr=1&prTab=checks&returnTo=' +
        encodeURIComponent(mocks.pathname)
    );
    const href = new URL(
      screen.getByRole('link', { name: 'Open PR checks' }).getAttribute('href') ?? '',
      'http://localhost'
    );
    expect(href.pathname).toBe('/project/p');
    expect(href.searchParams.get('returnTo')).toBe(mocks.pathname);
    expect(repositoryLocation('/owner/repo', '', href.searchParams.toString())).toBe(
      '/owner/repo/pull-requests?pr=1&prTab=checks&returnTo=' + encodeURIComponent(mocks.pathname)
    );
  });

  it('lists the earlier runs of a PR and opens the one that a link names', async () => {
    const check = (checkId: string, status: string) => ({
      checkId,
      status,
      kind: 'review_requirement',
      title: 'Merged content against merged Schema',
    });
    const run = (number: number, status: string) => ({
      number,
      source_commit_hash: `source-${number}`,
      target_commit_hash: 'target',
      actor_id: 'user:kim',
      created_at: record.created_at,
      checks: [check(`c${number}`, status)],
    });
    mocks.detail.mockResolvedValue({
      id: 'pull-request:pr1',
      address: 'pr-1',
      kind: 'pull-request',
      created_at: record.created_at,
      payload: {
        number: 1,
        title: 'Change',
        source_branch: 'feature',
        target_branch: 'main',
        checks: [check('c2', 'passed')],
        runs: [run(2, 'passed'), run(1, 'blocked')],
      },
    });
    mocks.pathname = '/owner/repo/checks/pr-1';
    mocks.query = 'check=c1';
    render(<ProjectChecksPage projectId="p" recordId="pr-1" />);
    expect(await screen.findByText(/An earlier run/)).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Values follow the Schema' })).toBeVisible();
    expect(screen.getByRole('link', { name: /^Run 1/ })).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('link', { name: /^Run 1/ })).toHaveTextContent('0 of 1 passed');
    expect(screen.getByRole('link', { name: /^Run 2/ })).toHaveAttribute('href', mocks.pathname);
  });
});
