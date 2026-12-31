// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { StateEditBar, type Unsaved } from '@/components/project/StateEditBar';

const mocks = vi.hoisted(() => ({
  view: {} as Record<string, unknown>,
  prepare: vi.fn(),
  decide: vi.fn(),
  retry: vi.fn(),
  reset: vi.fn(),
  restore: vi.fn(),
  review: {} as Record<string, unknown>,
  blockers: [] as { title: string; code?: string }[],
}));
vi.mock('@/hooks/workspaces/useBranchDraft', () => {
  const workspace = { id: 'w', projectId: 'p', schemaBindings: [] };
  const reconcile = vi.fn();
  const publish = vi.fn();
  const prepareReconciliation = async () => true;
  const decideReconciliation = async (action: string) => mocks.reset(action);
  return {
    useBranchDraft: () => ({
      workspace,
      draft: { error: null },
      activity: {
        view: mocks.view,
        error: null,
        publish,
        restore: mocks.restore,
        reconcile,
        prepareReconciliation,
        decideReconciliation,
        reconciliationPreview: {},
      },
    }),
  };
});
vi.mock('@/infrastructure/sharedApiClient', () => ({
  getSharedApiClient: () => ({
    workspaces: {
      authoring: { prepareReview: mocks.prepare },
      getLatestReviewSnapshot: async () => ({ snapshot_id: 's' }),
    },
  }),
}));
vi.mock('@/hooks/workspaces/useWorkspaceSchemaEditingRequests', () => {
  const requests = { read: vi.fn() };
  return { useWorkspaceSchemaEditingRequests: () => requests };
});
vi.mock('@/hooks/workspaces/useWorkspaceReviewSnapshot', () => ({
  useWorkspaceReviewSnapshot: () => ({
    state: mocks.review,
    decide: mocks.decide,
    retryDecision: mocks.retry,
  }),
}));
vi.mock('@/domain/workspaces/changeDecision', () => ({
  workspaceDecisionView: () => ({
    capabilities: { accept: { disposition: mocks.blockers.length ? 'denied' : 'allowed' } },
  }),
  workspaceCommitBlocker: () => undefined,
  changeDecisionBlockers: () => mocks.blockers,
}));

const saved = vi.fn();
const left = vi.fn();
const session = vi.fn();
const draft = { projectId: 'p', branch: 'main', head: 'h', workspaces: [], draftHref: '/draft' };
const bar = (unsaved: Unsaved = null, restore?: { commit: string; label: string }) => (
  <StateEditBar
    draft={draft}
    restore={restore}
    unsaved={unsaved}
    reviewHref="/review"
    onSession={session}
    onLeave={left}
    onSaved={saved}
  />
);
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.blockers = [];
  mocks.decide.mockReturnValue(new Promise(() => {}));
  mocks.prepare.mockResolvedValue({ view: { transition_id: 't' } });
  mocks.review = { data: { snapshot: { objects: {} } }, loading: false, error: null };
  mocks.view = {
    workspaceRevision: 4,
    compositionRevision: 3,
    basis: { refHead: 'h' },
    hasChanges: true,
    netDiff: [],
    base: { rye: 5 },
    current: { rye: 6 },
    schemaHasChanges: true,
  };
});

it('saves the whole draft once, with the title a person wrote', async () => {
  const { rerender } = render(bar());
  fireEvent.change(screen.getByLabelText('Title of this save'), {
    target: { value: ' New prices ' },
  });
  press('Save');
  await waitFor(() => expect(mocks.decide).toHaveBeenCalledWith('accepted'));
  expect(mocks.prepare).toHaveBeenCalledOnce();
  expect(mocks.prepare.mock.calls[0]![2]).toMatchObject({
    reason: 'New prices',
    expected_revision: 3,
    expected_workspace_revision: 4,
  });
  // The answer is a newer record of the same review.
  mocks.review = {
    ...mocks.review,
    laterResult: { snapshot: { objects: { commit: { digest: 'c' } } } },
  };
  rerender(bar());
  await waitFor(() => expect(saved).toHaveBeenCalledWith('c'));
  rerender(bar());
  expect(mocks.decide).toHaveBeenCalledOnce();
  expect(saved).toHaveBeenCalledOnce();
});

it('waits for the last change, and never saves around one that is still open', async () => {
  const { rerender } = render(bar('saving'));
  press('Save');
  expect(mocks.prepare).not.toHaveBeenCalled();
  rerender(bar());
  await waitFor(() => expect(mocks.prepare).toHaveBeenCalledOnce());
  rerender(bar('open'));
  expect(screen.getByText('Finish what you are changing first.')).toBeVisible();
});

it('says what stops the commit and makes none', async () => {
  mocks.blockers = [{ title: 'A value does not fit the schema' }];
  render(bar());
  press('Save');
  expect(await screen.findByRole('alert')).toHaveTextContent('A value does not fit the schema');
  expect(screen.getByRole('link', { name: 'See why' })).toHaveAttribute('href', '/review');
  expect(mocks.decide).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
});

it('leads to a pull request where the branch asks for one', async () => {
  mocks.blockers = [{ title: 'Needs a pull request', code: 'PULL_REQUEST_REQUIRED' }];
  render(bar());
  press('Save');
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'main takes changes through a pull request.'
  );
  expect(screen.getByRole('link', { name: 'Open a pull request' })).toHaveAttribute(
    'href',
    '/review'
  );
  expect(mocks.decide).not.toHaveBeenCalled();
});

it('checks the first answer again when it got lost', async () => {
  mocks.review = { ...mocks.review, error: 'Lost', recovery: { outcome: 'accepted' } };
  render(bar());
  press('Save');
  fireEvent.click(await screen.findByRole('button', { name: 'Check again' }));
  expect(mocks.retry).toHaveBeenCalledOnce();
  expect(mocks.decide).not.toHaveBeenCalled();
});

it('does not wait forever when a decision made no commit', async () => {
  mocks.decide.mockResolvedValue(null);
  render(bar());
  press('Save');
  expect(await screen.findByRole('alert')).toHaveTextContent('not saved yet');
  expect(saved).not.toHaveBeenCalled();
});

it('leaves without a commit', async () => {
  render(bar());
  press('Save later');
  await waitFor(() => expect(left).toHaveBeenCalledOnce());
  expect(mocks.prepare).not.toHaveBeenCalled();
});

it('discards the draft after one more question, then leaves', async () => {
  mocks.view = {
    ...mocks.view,
    netDiff: [{ nodeId: 'rye', path: 'rye', before: 5, after: 6 }],
  };
  mocks.reset.mockImplementation(() => {
    mocks.view = { ...mocks.view, hasChanges: false };
    return true;
  });
  const { rerender } = render(bar());
  press('Discard');
  press('Keep editing');
  expect(mocks.reset).not.toHaveBeenCalled();
  press('Discard');
  press('Discard');
  await waitFor(() => expect(mocks.reset).toHaveBeenCalledExactlyOnceWith('reset_content'));
  rerender(bar());
  await waitFor(() => expect(left).toHaveBeenCalledOnce());
});

const back = { commit: 'sha256:old', label: '#3' };
const change = { nodeId: 'rye', path: 'rye', before: 5, after: 6 };

it('fills an empty draft with an older commit once, and saves nothing by itself', async () => {
  mocks.view = {
    ...mocks.view,
    compositionRevision: 0,
    hasChanges: false,
    schemaHasChanges: false,
  };
  mocks.restore.mockImplementation(async () => {
    mocks.view = { ...mocks.view, compositionRevision: 1, hasChanges: true, netDiff: [change] };
    return { kind: 'published' };
  });
  const { rerender } = render(bar(null, back));
  await waitFor(() =>
    expect(screen.getByLabelText('Title of this save')).toHaveValue('Go back to commit #3')
  );
  rerender(bar(null, back));
  expect(mocks.restore).toHaveBeenCalledExactlyOnceWith('sha256:old');
  expect(mocks.prepare).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
});

it('says at once when an older commit does not fit the Schema of today', async () => {
  mocks.view = { ...mocks.view, compositionRevision: 0, hasChanges: false };
  mocks.restore.mockImplementation(async () => {
    mocks.view = { ...mocks.view, compositionRevision: 1, hasChanges: true, netDiff: [change] };
    const issue = { code: 'TYPE', path: 'rye', message: 'Rye must be text' };
    return { kind: 'published', issues: [issue, issue] };
  });
  const { rerender } = render(bar(null, back));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Commit #3 does not fit the Schema of today. Rye must be text. 1 more. Change it here before you save.'
  );
  mocks.view = { ...mocks.view, compositionRevision: 2 };
  rerender(bar(null, back));
  expect(screen.queryByRole('alert')).toBeNull();
});

it('leaves a draft with changes alone when somebody goes back to a commit', async () => {
  mocks.view = { ...mocks.view, netDiff: [change] };
  render(bar(null, back));
  expect(await screen.findByRole('alert')).toHaveTextContent('Your draft already has changes.');
  expect(mocks.restore).not.toHaveBeenCalled();
  expect(mocks.reset).not.toHaveBeenCalled();
});

it('empties the steps of a draft without changes before it goes back', async () => {
  mocks.view = { ...mocks.view, hasChanges: false, schemaHasChanges: false };
  mocks.reset.mockImplementation(() => {
    mocks.view = { ...mocks.view, compositionRevision: 0 };
    return true;
  });
  mocks.restore.mockResolvedValue({ kind: 'no_change' });
  const { rerender } = render(bar(null, back));
  await waitFor(() => expect(mocks.reset).toHaveBeenCalledExactlyOnceWith('reset_content'));
  rerender(bar(null, back));
  expect(await screen.findByRole('alert')).toHaveTextContent('Commit #3 has the same content.');
  expect(mocks.restore).toHaveBeenCalledOnce();
});
