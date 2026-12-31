// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { BranchComments } from '@/components/workspace-shell/live/BranchComments';

const read = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/projects/useBranchComments', () => ({ useBranchComments: read }));

afterEach(cleanup);
const comment = (id: string) => ({
  id,
  pull_request_number: 7,
  body: `Words of ${id}`,
  author_id: 'user:kim',
  created_at: '2026-12-31T10:00:00.000Z',
  about: null,
  resolved: null,
  answered: null,
});

it('shows the open comments of the branch with one way to their pull request', () => {
  read.mockReturnValue([comment('a'), comment('b')]);
  render(<BranchComments projectId="p" repositoryPath="/sam/trip" branch="ideas" />);
  expect(read).toHaveBeenCalledWith('p', 'ideas');
  expect(screen.getAllByRole('listitem')).toHaveLength(2);
  expect(screen.getByRole('link', { name: 'Open pull request #7' })).toHaveAttribute(
    'href',
    expect.stringContaining('pr=7')
  );
});

it('says nothing without comments', () => {
  read.mockReturnValue([]);
  const { container } = render(<BranchComments projectId="p" branch="main" />);
  expect(container).toBeEmptyDOMElement();
});
