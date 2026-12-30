// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { EditFile } from '@/components/project/EditFile';

const mocks = vi.hoisted(() => ({ publish: vi.fn(), view: {} as Record<string, unknown> }));
vi.mock('@/hooks/workspaces/useBranchDraft', () => ({
  useBranchDraft: () => ({
    workspace: { schemaBindings: [] },
    draft: { error: null },
    activity: { view: mocks.view, error: null, publish: mocks.publish, reconcile: vi.fn() },
  }),
}));

const closed = vi.fn();
const changed = vi.fn();
const holds = (value: unknown, revision: number) => {
  mocks.view = { compositionRevision: revision, current: { files: { 'bread.yaml': value } } };
};
const page = () => (
  <EditFile
    projectId="p"
    branch="main"
    head={null}
    workspaces={[]}
    draftHref="/draft"
    path="bread.yaml"
    onClose={closed}
    onChanged={changed}
  />
);
const operations = (call = 0) => mocks.publish.mock.calls[call]![0].operations;

beforeEach(() => {
  vi.clearAllMocks();
  holds({ rye: 5.8, note: 'soft' }, 1);
  mocks.publish.mockImplementation(async () => ({ compositionRevision: 2 }));
});

it('keeps what is typed, without a Save button, and changes only that value', async () => {
  render(page());
  fireEvent.change(screen.getByLabelText('Rye'), { target: { value: '6.' } });
  fireEvent.change(screen.getByLabelText('Rye'), { target: { value: '6.1' } });
  expect(mocks.publish).not.toHaveBeenCalled();
  await waitFor(() => expect(mocks.publish).toHaveBeenCalledOnce(), { timeout: 2000 });
  expect(operations()).toEqual([{ set: { path: 'files/bread.yaml/rye', value: 6.1 } }]);
  expect(await screen.findByText('Saved in your draft')).toBeVisible();
});

it('keeps the last change before it closes', async () => {
  render(page());
  fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'dark' } });
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(closed).toHaveBeenCalledOnce());
  expect(operations()).toEqual([{ set: { path: 'files/bread.yaml/note', value: 'dark' } }]);
  expect(changed).toHaveBeenCalledOnce();
});

it('does not keep text that cannot be read, and says so instead of closing', async () => {
  render(page());
  fireEvent.click(screen.getByRole('tab', { name: 'Text' }));
  const text = screen.getByLabelText('Text of the file');
  expect(text).toHaveValue('rye: 5.8\nnote: soft\n');
  fireEvent.change(text, { target: { value: 'rye: [5' } });
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Not saved yet.');
  expect(closed).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Undo it' }));
  expect(text).toHaveValue('rye: 5.8\nnote: soft\n');
  expect(mocks.publish).not.toHaveBeenCalled();
});

it('never writes over a change from somewhere else', async () => {
  const { rerender } = render(page());
  fireEvent.change(screen.getByLabelText('Rye'), { target: { value: '7' } });
  holds({ rye: 9, note: 'soft' }, 2);
  rerender(page());
  expect(await screen.findByRole('alert')).toHaveTextContent('from somewhere else');
  await act(() => new Promise((resolve) => setTimeout(resolve, 900)));
  expect(mocks.publish).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Show the latest' }));
  expect(screen.getByLabelText('Rye')).toHaveValue('9');
});

it('keeps the text when saving fails, and can try again', async () => {
  mocks.publish.mockRejectedValueOnce(new Error('No connection.'));
  render(page());
  fireEvent.change(screen.getByLabelText('Rye'), { target: { value: '7' } });
  expect(await screen.findByText(/No connection/, {}, { timeout: 2000 })).toBeVisible();
  expect(screen.getByLabelText('Rye')).toHaveValue('7');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(mocks.publish).toHaveBeenCalledTimes(2), { timeout: 2000 });
});
