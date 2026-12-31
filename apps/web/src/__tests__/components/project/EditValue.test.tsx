// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { EditValue } from '@/components/project/EditValue';

const mocks = vi.hoisted(() => ({ publish: vi.fn(), view: {} as Record<string, unknown> }));
vi.mock('@/hooks/workspaces/useBranchDraft', () => ({
  useBranchDraft: () => ({
    workspace: { schemaBindings: [] },
    draft: { error: null },
    activity: { view: mocks.view, error: null, publish: mocks.publish, reconcile: vi.fn() },
  }),
}));

const done = vi.fn();
const stay = vi.fn();
const unsaved = vi.fn();
const holds = (value: unknown, revision: number) => {
  mocks.view = { compositionRevision: revision, current: { files: { 'bread.yaml': value } } };
};
const edit = (name = 'rye', committed: unknown = 5.8, leaving = false) => (
  <EditValue
    draft={{ projectId: 'p', branch: 'main', head: null, workspaces: [], draftHref: '/draft' }}
    address={name === 'rye' ? 'bread/yaml/rye' : 'bread/yaml'}
    name={name}
    committed={committed}
    leaving={leaving}
    onStay={stay}
    onDone={done}
    onUnsaved={unsaved}
    tools={(blocked) => <button disabled={blocked}>Move</button>}
  />
);
const box = (name = 'rye') => screen.getByLabelText(`New value of ${name}`);
const type = (value: string, name?: string) => fireEvent.change(box(name), { target: { value } });
const operations = () => mocks.publish.mock.calls[0]![0].operations;

beforeEach(() => {
  vi.clearAllMocks();
  holds({ rye: 5.8, note: 'soft' }, 1);
  mocks.publish.mockImplementation(async () => ({ compositionRevision: 2 }));
});

it('saves what is typed without a Save button, and shows the old value next to it', async () => {
  render(edit());
  type('6.');
  type('6.1');
  expect(mocks.publish).not.toHaveBeenCalled();
  await waitFor(() => expect(mocks.publish).toHaveBeenCalledOnce(), { timeout: 2000 });
  expect(operations()).toEqual([{ set: { path: 'files/bread.yaml/rye', value: 6.1 } }]);
  await waitFor(() => expect(screen.getByRole('status')).toBeEmptyDOMElement());
  expect(screen.getByRole('region', { name: 'In your draft' })).toHaveTextContent(/5\.8.*6\.1/);
});

it('saves at once when the box loses focus, and before it goes away', async () => {
  const { rerender } = render(edit());
  type('7');
  fireEvent.blur(box());
  expect(mocks.publish).toHaveBeenCalledOnce();
  rerender(edit('rye', 5.8, true));
  await waitFor(() => expect(done).toHaveBeenCalled());
  expect(mocks.publish).toHaveBeenCalledOnce();
});

it('keeps text that cannot be read in view instead of leaving it behind', async () => {
  const file = { rye: 5.8, note: 'soft' };
  const { rerender } = render(edit('bread.yaml', file));
  expect(box('bread.yaml')).toHaveValue('rye: 5.8\nnote: soft\n');
  type('rye: [5', 'bread.yaml');
  expect(screen.getByRole('alert')).toHaveTextContent('Not in your draft yet.');
  expect(screen.getByRole('button', { name: 'Move' })).toBeDisabled();
  expect(unsaved).toHaveBeenLastCalledWith('open');
  rerender(edit('bread.yaml', file, true));
  await waitFor(() => expect(stay).toHaveBeenCalled());
  expect(done).not.toHaveBeenCalled();
  expect(mocks.publish).not.toHaveBeenCalled();
});

it('never writes over a change from somewhere else', async () => {
  const { rerender } = render(edit());
  type('7');
  holds({ rye: 9, note: 'soft' }, 2);
  rerender(edit());
  expect(await screen.findByRole('alert')).toHaveTextContent('from somewhere else');
  await act(() => new Promise((resolve) => setTimeout(resolve, 900)));
  expect(mocks.publish).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Show the latest' }));
  expect(box()).toHaveValue('9');
});

it('keeps the text when saving fails, and can try again', async () => {
  mocks.publish.mockRejectedValueOnce(new Error('No connection.'));
  render(edit());
  type('7');
  expect(await screen.findByText(/No connection/, {}, { timeout: 2000 })).toBeVisible();
  expect(box()).toHaveValue('7');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(mocks.publish).toHaveBeenCalledTimes(2), { timeout: 2000 });
});

it('puts the committed value back', async () => {
  holds({ rye: 7 }, 1);
  render(edit());
  fireEvent.click(screen.getByRole('button', { name: 'Put the committed value back' }));
  await waitFor(() => expect(mocks.publish).toHaveBeenCalledOnce(), { timeout: 2000 });
  expect(operations()).toEqual([{ set: { path: 'files/bread.yaml/rye', value: 5.8 } }]);
});

it('shows a section as its fields, and names only the one that changed', async () => {
  const section = { problem: 'No practice', audience: 'Students', active: true };
  mocks.view = { compositionRevision: 1, current: { summary: section } };
  render(
    <EditValue
      draft={{ projectId: 'p', branch: 'main', head: null, workspaces: [], draftHref: '/draft' }}
      address="summary"
      name="summary"
      committed={section}
      leaving={false}
      onStay={stay}
      onDone={done}
      onUnsaved={unsaved}
    />
  );
  expect(screen.queryByLabelText('New value of summary')).toBeNull();
  const audience = screen.getByLabelText('audience');
  fireEvent.change(audience, { target: { value: 'Graduates' } });
  fireEvent.blur(audience);
  expect(operations()).toEqual([{ set: { path: 'summary/audience', value: 'Graduates' } }]);
  const change = await screen.findByRole('region', { name: 'In your draft' });
  expect(change).toHaveTextContent(/Students.*Graduates/);
  expect(change).not.toHaveTextContent('No practice');
});
