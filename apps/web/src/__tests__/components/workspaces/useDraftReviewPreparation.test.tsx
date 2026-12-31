// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import {
  type DraftReviewInputs,
  useDraftReviewPreparation,
} from '@/components/workspaces/useDraftReviewPreparation';

const requests = vi.hoisted(() => ({
  hasPendingEdit: vi.fn(),
  read: vi.fn(),
  preview: vi.fn(),
  apply: vi.fn(),
}));
vi.mock('@/hooks/workspaces/useWorkspaceSchemaEditingRequests', () => ({
  useWorkspaceSchemaEditingRequests: () => requests,
}));
vi.mock('@/infrastructure/schemaStudio', () => ({
  previewSchemaContentPreparation: requests.preview,
  applySchemaContentPreparation: requests.apply,
}));

it.each([
  'matching',
  'moved branch',
  'newer draft',
  'read replaced',
  'save uncertain',
  'cancelled',
])('only prepares the verified version after explicit Schema adoption (%s)', async (scenario) => {
  vi.clearAllMocks();
  const opens = scenario === 'matching' || scenario === 'read replaced';
  const hash = 'sha256:' + 'a'.repeat(64);
  const edit = { candidateId: 'candidate', revision: 2 };
  const before = {
    workspaceRevision: 3,
    compositionRevision: 2,
    basis: { refName: 'main', refHead: null, baseDigest: hash },
    currentSchema: { schemaHash: 'original' },
    hasChanges: true,
  };
  const saved = {
    ...before,
    workspaceRevision: 4,
    compositionRevision: 3,
    currentSchema: { schemaHash: hash },
  };
  requests.hasPendingEdit.mockResolvedValue(true);
  requests.read.mockResolvedValue({
    unapplied: true,
    edit,
    candidateIds: ['candidate'],
    preview: { workspace: { revision: 3 }, reviewHash: hash },
  });
  requests.preview.mockResolvedValue({
    previewHash: hash,
    workspaceRevision: 3,
    compositionRevision: 2,
    refHead: null,
    schemaHash: hash,
    rootKey: 'candidate',
    schema: { nodes: {} },
    before: { candidate: { title: 'Original' } },
    after: { candidate: { title: 'Revised' } },
    operations: [{ assert: { path: 'candidate' } }],
    impact: { items: [] },
    valid: true,
    ready: true,
    canPrepare: true,
    issues: [],
  });
  if (scenario === 'save uncertain')
    requests.apply.mockRejectedValue(new Error('Save unconfirmed'));
  else
    requests.apply.mockResolvedValue({
      outcome: 'prepared',
      workspaceRevision: 4,
      compositionRevision: 3,
    });
  const readCurrentDraft = vi.fn().mockResolvedValue(saved);
  const loadLatest = vi
    .fn()
    .mockResolvedValue(
      scenario === 'read replaced'
        ? undefined
        : scenario === 'moved branch'
          ? { ...saved, synchronization: { required: true, currentRefHead: 'moved' } }
          : scenario === 'newer draft'
            ? { ...saved, compositionRevision: 4 }
            : saved
    );
  const onSnapshot = vi.fn();
  const prepareReview = vi.fn(async (callback) => {
    callback({ snapshotId: 'rvs_4', projectId: 'p', workspaceId: 'w' });
    return true;
  });
  const inputs = {
    activity: { view: before, loadLatest, readCurrentDraft },
    savedSchema: { candidate: edit },
    controller: { candidate: { projectId: 'p', id: 'w', revision: 3 }, prepareReview },
  } as unknown as DraftReviewInputs;
  function OpenReview() {
    const { prepareReview, schemaPreparation } = useDraftReviewPreparation({
      ...inputs,
      onSnapshot,
    });
    return (
      <>
        <button type="button" onClick={() => void prepareReview({ withSchema: true })}>
          Review changes
        </button>
        {schemaPreparation}
      </>
    );
  }
  render(<OpenReview />);
  fireEvent.click(screen.getByRole('button', { name: 'Review changes' }));
  const submit = await screen.findByRole('button', { name: 'Continue to review' });
  await waitFor(() => expect(submit).toBeEnabled());
  expect(requests.preview).toHaveBeenCalledOnce();
  expect(requests.apply).not.toHaveBeenCalled();
  expect(prepareReview).not.toHaveBeenCalled();
  if (scenario === 'cancelled') {
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(requests.apply).not.toHaveBeenCalled();
  } else {
    fireEvent.click(submit);
    fireEvent.click(submit);
    if (opens) {
      await waitFor(() => expect(onSnapshot).toHaveBeenCalledOnce());
      expect(prepareReview).toHaveBeenCalledExactlyOnceWith(expect.any(Function), saved);
      expect(onSnapshot).toHaveBeenCalledWith(
        expect.objectContaining({
          snapshotId: 'rvs_4',
          workspaceRevision: 4,
          compositionRevision: 3,
          schemaHash: hash,
        })
      );
    } else {
      await waitFor(() =>
        expect(screen.getByRole('alert')).toHaveTextContent(
          scenario === 'save uncertain' ? 'Save unconfirmed' : 'Draft or branch changed'
        )
      );
    }
    expect(requests.apply).toHaveBeenCalledOnce();
  }
  if (!opens) {
    expect(prepareReview).not.toHaveBeenCalled();
    expect(onSnapshot).not.toHaveBeenCalled();
  }
});

it('reviews the draft as it is while a Schema edit waits', async () => {
  vi.clearAllMocks();
  const view = {
    workspaceRevision: 3,
    compositionRevision: 2,
    basis: { refName: 'main', refHead: null, baseDigest: 'base' },
    currentSchema: { schemaHash: 'original' },
    hasChanges: true,
  };
  const start = vi.fn(async (_done: unknown, _view?: unknown) => true);
  const inputs = {
    activity: { view, loadLatest: vi.fn(), readCurrentDraft: vi.fn().mockResolvedValue(view) },
    savedSchema: { candidate: { candidateId: 'candidate', revision: 2 } },
    controller: { candidate: { projectId: 'p', id: 'w', revision: 3 }, prepareReview: start },
  } as unknown as DraftReviewInputs;
  function OpenReview() {
    const { prepareReview } = useDraftReviewPreparation({ ...inputs, onSnapshot: vi.fn() });
    return (
      <button type="button" onClick={() => void prepareReview()}>
        Review
      </button>
    );
  }
  render(<OpenReview />);
  fireEvent.click(screen.getByRole('button', { name: 'Review' }));
  await waitFor(() => expect(start).toHaveBeenCalledOnce());
  expect(requests.read).not.toHaveBeenCalled();
  expect(requests.apply).not.toHaveBeenCalled();
});
