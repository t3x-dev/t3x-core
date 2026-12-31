// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AnchorHTMLAttributes, MouseEvent } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ProjectSearch } from '@/components/search/ProjectSearch';

const mocks = vi.hoisted(() => ({ search: vi.fn(), opened: vi.fn(), retry: vi.fn() }));
vi.mock('@/hooks/projects/useProjectSearch', () => ({
  SEARCHED_COMMITS: 100,
  useProjectSearch: mocks.search,
}));
vi.mock('@/components/project/RepositoryRouteContext', () => ({ useRepositoryBranches: vi.fn() }));
vi.mock('next/link', () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({
    prefetch: _prefetch,
    onClick,
    ...props
  }: AnchorHTMLAttributes<HTMLAnchorElement> & { prefetch?: boolean }) => (
    <a
      {...props}
      // biome-ignore lint/a11y/useValidAnchor: the test reads the link and does not follow it.
      onClick={(event: MouseEvent<HTMLAnchorElement>) => {
        event.preventDefault();
        mocks.opened(props.href);
        onClick?.(event);
      }}
    />
  ),
}));

const entries = Array.from({ length: 7 }, (_, i) => ({
  id: `state:${i}`,
  kind: 'value' as const,
  name: `hotel ${i}`,
  href: `/state/${i}`,
}));
const close = vi.fn();
const open = () =>
  render(
    <ProjectSearch
      projectId="project"
      repositoryPath="/team/trip"
      branch="main"
      pages={[
        { id: 'state', label: 'State', href: '/team/trip' },
        { id: 'history', label: 'History', href: '/team/trip/history' },
      ]}
      onClose={close}
    />
  );

beforeEach(() => {
  vi.clearAllMocks();
  mocks.search.mockReturnValue({ entries, failed: [], loading: false, retry: mocks.retry });
});
afterEach(cleanup);

it('starts with the pages and opens one with the keyboard', () => {
  open();
  const field = screen.getByRole('combobox');
  expect(field).toHaveFocus();
  expect(screen.getAllByRole('option')).toHaveLength(2);
  fireEvent.keyDown(field, { key: 'ArrowDown' });
  expect(screen.getByRole('option', { name: /History/ })).toHaveAttribute('aria-selected', 'true');
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(mocks.opened).toHaveBeenCalledWith('/team/trip/history');
  expect(close).toHaveBeenCalled();
});

it('shows the first five, and the arrows reach the rest', () => {
  open();
  const field = screen.getByRole('combobox');
  fireEvent.change(field, { target: { value: 'hotel' } });
  const group = within(screen.getByRole('group', { name: 'Values' }));
  expect(group.getAllByRole('option')).toHaveLength(6);
  fireEvent.keyDown(field, { key: 'ArrowUp' });
  expect(group.getByRole('option', { name: 'Show all 7' })).toHaveAttribute(
    'aria-selected',
    'true'
  );
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(group.getAllByRole('option')).toHaveLength(7);
  expect(close).not.toHaveBeenCalled();
});

it('says when nothing matches, but not while something could not be read', () => {
  const view = open();
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'zebra' } });
  expect(screen.getByText('Nothing on main matches “zebra”')).toBeInTheDocument();
  view.unmount();
  mocks.search.mockReturnValue({
    entries,
    failed: ['reviews'],
    loading: false,
    retry: mocks.retry,
  });
  open();
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'zebra' } });
  expect(screen.queryByText(/Nothing on main/)).not.toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('Could not search reviews.');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(mocks.retry).toHaveBeenCalled();
});
