// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { StateFieldDetails } from '@/components/project/StateFieldDetails';
import { StateVersionActions } from '@/components/project/StateVersionActions';
import { stateVersionHref } from '@/domain/project/objectLocation';

const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
const fallback = Object.getOwnPropertyDescriptor(document, 'execCommand');
const writeText = vi.fn();
const execCommand = vi.fn();
const commit = { project_id: 'project', branch: 'feature/a', hash: 'sha256:legacy' };
beforeEach(() => {
  writeText.mockReset();
  execCommand.mockReset();
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  Object.defineProperty(document, 'execCommand', { configurable: true, value: execCommand });
});
afterEach(() => {
  if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard);
  else Reflect.deleteProperty(navigator, 'clipboard');
  if (fallback) Object.defineProperty(document, 'execCommand', fallback);
  else Reflect.deleteProperty(document, 'execCommand');
});
function actions(target = commit) {
  const href = stateVersionHref(undefined, target, 'overview');
  return (
    <StateVersionActions
      projectId={target.project_id}
      href={href}
      commitDigest={target.hash}
      key={target.hash}
    />
  );
}
function open() {
  fireEvent.click(screen.getByRole('button', { name: 'Version actions' }));
  return screen.getByRole('button', { name: 'Copy version link' });
}
it('keeps the immutable digest and branch when the repository has no numbered address', async () => {
  writeText.mockResolvedValue(undefined);
  render(actions());
  fireEvent.click(open());
  expect(await screen.findByText('Version link copied.')).toBeVisible();
  expect(writeText).toHaveBeenCalledWith(
    `${window.location.origin}/project/project?view=overview&commit=sha256%3Alegacy&branch=feature%2Fa`
  );
});
it.each(['denied', 'throws'])('offers a manual link when clipboard fallback %s', async (result) => {
  writeText.mockRejectedValue(new Error('denied'));
  execCommand.mockImplementation(() => {
    if (result === 'throws') throw new Error('denied');
    return false;
  });
  render(actions());
  fireEvent.click(open());
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not copy');
  expect(screen.queryByText('Version link copied.')).toBeNull();
  expect(document.querySelector('textarea')).toBeNull();
  expect(screen.getByRole('textbox', { name: 'Version link' })).toHaveValue(
    writeText.mock.calls[0][0]
  );
  writeText.mockResolvedValue(undefined);
  fireEvent.click(screen.getByRole('button', { name: 'Copy version link' }));
  expect(await screen.findByText('Version link copied.')).toBeVisible();
  expect(screen.queryByRole('alert')).toBeNull();
});
it('ignores a late success after the commit changes', async () => {
  let complete!: () => void;
  writeText.mockReturnValue(
    new Promise<void>((resolve) => {
      complete = resolve;
    })
  );
  const result = render(actions());
  const trigger = open();
  fireEvent.click(trigger);
  expect(trigger).toBeDisabled();
  result.rerender(actions({ ...commit, hash: 'sha256:next' }));
  open();
  await act(async () => complete());
  expect(screen.queryByText('Version link copied.')).toBeNull();
  expect(screen.getByRole('button', { name: 'Copy version link' })).toBeEnabled();
});

it('retains link access but explains why an unsupported revision cannot be exported', () => {
  render(actions());
  expect(open()).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Export State' })).toBeDisabled();
  expect(screen.getByText('Full export is unavailable for this revision.')).toBeVisible();
});
it('opens the full State dialog, then restores focus to Version actions', async () => {
  const hash = 'sha256:' + 'b'.repeat(64);
  render(actions({ ...commit, hash }));
  const trigger = screen.getByRole('button', { name: 'Version actions' });
  open();
  fireEvent.click(screen.getByRole('button', { name: 'Export State' }));
  const dialog = screen.getByRole('dialog', { name: 'Export State' });
  expect(dialog).toHaveTextContent(hash);
  expect(dialog).toHaveTextContent('as an ordinary file');
  fireEvent.click(screen.getByRole('radio', { name: 'Full State' }));
  expect(dialog).toHaveTextContent('including all fields and relations');
  expect(screen.queryByRole('dialog', { name: 'Version actions' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(trigger).toHaveFocus());
});
it.each([
  ['false'],
  [''],
  [null],
  [false],
  [0],
  [[true, 'true', null]],
  [{ answer: 'x'.repeat(1000) }],
])('copies only the selected typed value as JSON', async (current) => {
  writeText.mockResolvedValue(undefined);
  render(
    <StateFieldDetails
      name="field"
      path="root/field"
      revision="abc"
      genesis
      current={current}
      previous={undefined}
      comparisonUnavailable={false}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Copy field value as JSON' }));
  expect(await screen.findByText('Field value copied as JSON.')).toBeVisible();
  expect(JSON.parse(writeText.mock.calls[0][0])).toEqual(current);
});
