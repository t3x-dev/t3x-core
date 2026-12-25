// @vitest-environment jsdom
import '@testing-library/jest-dom';
import type { WorkspaceAuthoringView } from '@t3x-dev/api-client';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { DraftRootDialog } from '@/components/workspaces/DraftRootDialog';
import { missingDraftRoot, previewDraftRoot } from '@/domain/workspaces/draftRoot';
import { applyDraftOpsToCurrent } from '@/domain/workspaces/manualStaging';

const view = {
  workspaceRevision: 17,
  compositionRevision: 3,
  basis: { refHead: 'head', refName: 'main', baseDigest: 'base' },
  current: { title: '周会计划' },
} as WorkspaceAuthoringView;
const definition = { nodes: { meeting: { slots: { title: { type: 'string' } } } } };
const placement = missingDraftRoot(view, 'candidate', definition)!;

it('previews the full saved draft, then publishes the exact move against its inspected revision', async () => {
  const onSave = vi.fn().mockResolvedValue(undefined);
  const onClose = vi.fn();
  render(<DraftRootDialog placement={placement} stale={false} onSave={onSave} onClose={onClose} />);
  expect(screen.getByRole('combobox')).toHaveValue('candidate/meeting');
  expect(screen.getAllByText(/周会计划/)).toHaveLength(2);
  expect(onSave).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Save move to draft' }));
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  const command = onSave.mock.calls[0][0];
  expect(command).toMatchObject({
    expected_revision: 3,
    expected_workspace_revision: 17,
    expected_ref_head: 'head',
  });
  expect(applyDraftOpsToCurrent(view.current, command.operations)).toEqual({
    candidate: { meeting: { title: '周会计划' } },
  });
  expect(() =>
    applyDraftOpsToCurrent({ title: '周会计划', candidate: { other: true } }, command.operations)
  ).toThrow();
});

it('does not save a stale preview or discard the previous content on a failed save', async () => {
  const onSave = vi.fn().mockRejectedValue(new Error('Draft changed'));
  const onClose = vi.fn();
  const props = { placement, onSave, onClose };
  const { rerender } = render(<DraftRootDialog {...props} stale />);
  expect(screen.getByRole('button', { name: 'Save move to draft' })).toBeDisabled();
  rerender(<DraftRootDialog {...props} stale={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'Save move to draft' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Draft changed');
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getAllByText(/周会计划/)).toHaveLength(2);
});

it('wraps named nodes only once, preserves typed values, and leaves bound and domain documents alone', () => {
  const current = { task: { title: '准备周会讲稿', done: false, tags: [], comment: null } };
  const plan = missingDraftRoot({ ...view, current }, 'candidate', definition)!;
  expect(previewDraftRoot(plan, 'candidate').after).toEqual({ candidate: current });
  for (const value of [
    {},
    { domain: 't3x.dev/semantic-content' },
    { candidate: null },
    { candidate: current },
    undefined,
  ]) {
    expect(missingDraftRoot({ ...view, current: value }, 'candidate', definition)).toBeUndefined();
  }
  expect(() => previewDraftRoot(plan, 'candidate/other')).toThrow();
});
