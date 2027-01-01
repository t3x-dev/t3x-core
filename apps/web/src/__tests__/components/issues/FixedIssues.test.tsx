// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const queries = vi.hoisted(() => ({ list: vi.fn(), get: vi.fn() }));
vi.mock('@/queries/issues', () => ({
  listProjectIssues: queries.list,
  getProjectIssue: queries.get,
}));
vi.mock('@/queries/projectPullRequests', () => ({
  fetchProjectPullRequest: async () => ({ number: 3 }),
}));

import { FixedIssues, IssueToFix } from '@/components/issues/FixedIssues';

const issue = (number: number, title: string, path?: string) => ({
  number,
  title,
  status: 'open',
  about: path ? { path, branch: 'main' } : null,
});

beforeEach(() => {
  queries.get.mockImplementation(async (_project: string, number: string) => {
    if (number === '3') throw Object.assign(new Error('No issue'), { code: 'NOT_FOUND' });
    return issue(Number(number), 'The hotel is too loud');
  });
  queries.list.mockResolvedValue({
    issues: [issue(5, 'Add a map'), issue(1, 'The hotel is too loud', 'trip/hotel')],
  });
});

describe('the issue that a pull request fixes', () => {
  it('shows each issue with its title, and nothing for a pull request', async () => {
    render(
      <FixedIssues projectId="p1" repositoryPath="/olivia/trip" text="Fixes #1 and closes #3" />
    );
    expect(await screen.findByRole('link', { name: /Issue #1/ })).toHaveAttribute(
      'href',
      '/olivia/trip/issues/1'
    );
    expect(screen.getByText('The hotel is too loud')).toBeVisible();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  it('names the issue about a changed value and hides one that is already written', async () => {
    const pick = vi.fn();
    const form = (description: string) => (
      <IssueToFix
        projectId="p2"
        description={description}
        changedPaths={['trip/hotel']}
        onPick={pick}
      />
    );
    const { rerender } = render(form(''));
    const picker = await screen.findByRole('combobox', { name: 'Fixes an issue' });
    expect(picker).toHaveTextContent('#1 is about a value here');
    fireEvent.keyDown(picker, { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: /#1 The hotel is too loud/ }));
    expect(pick).toHaveBeenCalledExactlyOnceWith(1);
    rerender(form('Fixes #1'));
    expect(screen.getByRole('combobox')).toHaveTextContent('Pick an issue');
  });
});
