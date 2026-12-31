// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { DeleteBranch } from '@/components/project/DeleteBranch';
import { ApiError } from '@/infrastructure/core';

const api = vi.hoisted(() => ({ deleteBranch: vi.fn(), createBranch: vi.fn() }));
vi.mock('@/infrastructure/branches', () => api);

function Page({ askFirst = false }) {
  const [deleted, setDeleted] = useState(false);
  return (
    <DeleteBranch
      projectId="p"
      branch={{ name: 'idea', head: 'sha256:head', parent: 'main' }}
      deleted={deleted}
      askFirst={askFirst}
      onChange={setDeleted}
    >
      It can go.
    </DeleteBranch>
  );
}
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  vi.resetAllMocks();
  api.deleteBranch.mockResolvedValue(undefined);
  api.createBranch.mockResolvedValue({});
});

it('deletes what the page showed, and brings it back', async () => {
  render(<Page />);
  press('Delete branch');
  expect(await screen.findByText('idea is deleted.')).toBeVisible();
  expect(api.deleteBranch).toHaveBeenCalledExactlyOnceWith('p', 'idea', 'sha256:head', false);
  press('Restore branch');
  expect(await screen.findByText('It can go.')).toBeVisible();
  expect(api.createBranch).toHaveBeenCalledWith('p', 'idea', 'main', undefined, 'sha256:head');
});

it('asks once more when commits are only there', async () => {
  api.deleteBranch.mockRejectedValueOnce(new ApiError('BRANCH_NOT_MERGED', 'Not merged'));
  render(<Page />);
  press('Delete branch');
  expect(await screen.findByText(/commits that are on no other branch/)).toBeVisible();
  // The safe answer has the place of the first button.
  await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus());
  press('Cancel');
  expect(api.deleteBranch).toHaveBeenCalledOnce();
  api.deleteBranch.mockRejectedValueOnce(new ApiError('BRANCH_NOT_MERGED', 'Not merged'));
  press('Delete branch');
  await screen.findByText(/commits that are on no other branch/);
  press('Delete branch');
  expect(await screen.findByText('idea is deleted.')).toBeVisible();
  expect(api.deleteBranch).toHaveBeenLastCalledWith('p', 'idea', 'sha256:head', true);
});

it('asks first where the page wants it, and says why a branch stays', async () => {
  api.deleteBranch.mockRejectedValue(
    new ApiError('BRANCH_HAS_PULL_REQUEST', 'Pull request #4 still needs idea.')
  );
  render(<Page askFirst />);
  press('Delete branch');
  expect(screen.getByText('Delete idea?')).toBeVisible();
  expect(api.deleteBranch).not.toHaveBeenCalled();
  press('Delete branch');
  expect(await screen.findByRole('alert')).toHaveTextContent('Pull request #4 still needs idea.');
});
