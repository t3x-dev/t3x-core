// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { DraftStructureEditor } from '@/components/workspaces/DraftStructureEditor';
import { applyDraftOpsToCurrent } from '@/domain/workspaces/manualStaging';

it.each([
  ['candidate', 'task', { candidate: { task: {} } }],
  ['device', 'sensor', { device: { sensor: {} } }],
  ['candidate', 'candidate', { candidate: {} }],
  ['', 'task', { task: {} }],
] as const)('places the first node for %s at the shown path (%s)', (rootKey, name, expected) => {
  const publish = vi.fn().mockReturnValue(false);
  render(
    <DraftStructureEditor
      current={{}}
      rootKey={rootKey}
      onEditField={vi.fn()}
      onEditingChange={vi.fn()}
      onPublish={publish}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Add inside root' }));
  fireEvent.change(screen.getByLabelText('New name'), { target: { value: name } });
  fireEvent.change(screen.getByLabelText('What to add'), { target: { value: 'node' } });
  expect(publish).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  expect(applyDraftOpsToCurrent({}, publish.mock.calls[0][0])).toEqual(expected);
});

it('offers named additions but not an invalid empty-path root edit', () => {
  render(
    <DraftStructureEditor
      current={{}}
      onEditField={vi.fn()}
      onEditingChange={vi.fn()}
      onPublish={vi.fn()}
      pending={false}
    />
  );
  expect(screen.getByRole('button', { name: 'Add inside root' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Edit root' })).toBeDisabled();
});

it('asks for another name instead of replacing an existing entry', () => {
  const publish = vi.fn();
  render(
    <DraftStructureEditor
      current={{ apps: { 'web.yaml': { size: 1 } } }}
      onEditField={vi.fn()}
      onEditingChange={vi.fn()}
      onPublish={publish}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Add inside apps' }));
  fireEvent.change(screen.getByLabelText('New name'), { target: { value: 'web.yaml' } });
  fireEvent.change(screen.getByLabelText('What to add'), { target: { value: 'node' } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  expect(screen.getByText(/"web.yaml" already exists here/)).toBeInTheDocument();
  expect(publish).not.toHaveBeenCalled();
});
