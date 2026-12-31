// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { expect, it, vi } from 'vitest';
import { SaveBar } from '@/components/shared/SaveBar';

function show(overrides: Partial<ComponentProps<typeof SaveBar>> = {}) {
  const props: ComponentProps<typeof SaveBar> = {
    branch: 'main',
    branches: ['main', 'old-prices'],
    onNewBranch: vi.fn(async () => undefined),
    changes: 0,
    title: '',
    suggestedTitle: 'Change the price',
    onTitleChange: vi.fn(),
    onSave: vi.fn(),
    onLeave: vi.fn(),
    saving: false,
    ...overrides,
  };
  return { props, ...render(<SaveBar {...props} />) };
}
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const write = (value: string) =>
  fireEvent.change(screen.getByLabelText('Name of the new branch'), { target: { value } });

it('names the branch the whole time', () => {
  const { props, rerender } = show();
  expect(screen.getByText('Editing on main')).toBeVisible();
  rerender(<SaveBar {...props} changes={1} />);
  expect(screen.getByText('1 change on main')).toBeVisible();
  rerender(<SaveBar {...props} changes={2} branch="new-prices" />);
  expect(screen.getByText('2 changes on new-prices')).toBeVisible();
});

it('makes a branch before the first change', async () => {
  const { props } = show();
  press('New branch');
  expect(screen.getByText('New branch from main')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Create branch' })).toBeDisabled();
  write('new-prices');
  press('Create branch');
  await waitFor(() => expect(props.onNewBranch).toHaveBeenCalledWith('new-prices'));
  await waitFor(() => expect(screen.queryByText('New branch from main')).toBeNull());
});

it('says what is wrong with a name, and creates nothing', () => {
  const { props } = show();
  press('New branch');
  for (const name of ['old-prices', 'Old-Prices', 'a..b']) {
    write(name);
    expect(screen.getByRole('alert')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Create branch' })).toBeDisabled();
  }
  press('Back');
  expect(screen.getByText('Editing on main')).toBeVisible();
  expect(props.onNewBranch).not.toHaveBeenCalled();
});

it('keeps the name when the branch could not be made', async () => {
  show({ onNewBranch: vi.fn().mockRejectedValue(new Error('offline')) });
  press('New branch');
  write('new-prices');
  press('Create branch');
  expect(await screen.findByRole('alert')).toBeVisible();
  expect(screen.getByLabelText('Name of the new branch')).toHaveValue('new-prices');
});

it('starts with a branch where main takes changes through a pull request', async () => {
  const { props, rerender } = show({ requestHref: '/draft', branches: ['main', 'patch-1'] });
  expect(screen.getByLabelText('Name of the new branch')).toHaveValue('patch-2');
  expect(screen.getByText(/^main takes changes through a pull request/)).toBeVisible();
  press('Back');
  expect(props.onLeave).toHaveBeenCalledOnce();
  press('Create branch');
  await waitFor(() => expect(props.onNewBranch).toHaveBeenCalledWith('patch-2'));
  rerender(<SaveBar {...props} changes={1} />);
  expect(screen.getByRole('link', { name: 'Open a pull request' })).toHaveAttribute(
    'href',
    '/draft'
  );
  // The branch would refuse a commit, so nothing offers one.
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
});

it('offers no new branch once something changed, so that no change is left behind', () => {
  show({ changes: 1 });
  expect(screen.queryByRole('button', { name: 'New branch' })).toBeNull();
});
