// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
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
  return <StateVersionActions href={href} commitDigest={target.hash} key={target.hash} />;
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
