// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { type ReactNode, useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { PullRequestChangeRows } from '@/components/project/PullRequestChangeRows';
import type { PullRequestChange } from '@/domain/project/pullRequestChanges';
import type { ApiPullRequestMergeReview } from '@/domain/project/pullRequestMergeReview';

vi.mock('@/components/project/ChangeStory', () => ({
  ChangeStory: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
afterEach(cleanup);

const change = (id: string, decision: PullRequestChange['decision']): PullRequestChange => ({
  id,
  name: id,
  path: id,
  field: id,
  crumbs: [id],
  kind: 'edited',
  before: 1,
  after: 2,
  conflict: false,
  decision,
});
const chosen = vi.fn();

function Rows({ deciding = true }: { deciding?: boolean }) {
  const [changes, setChanges] = useState([
    change('end', 'included'),
    change('hotel', 'included'),
    change('cost', 'included'),
  ]);
  return (
    <>
      <input aria-label="Note" />
      <button type="button">Merge</button>
      <PullRequestChangeRows
        projectId="project"
        pullRequest={{ status: 'open', sourceBranch: 'slow', targetBranch: 'main' }}
        review={{} as ApiPullRequestMergeReview}
        changes={changes}
        deciding={deciding}
        decide={(id, choice) => {
          chosen(id, choice);
          setChanges((all) =>
            all.map((item) =>
              item.id === id
                ? { ...item, decision: choice === 'source' ? 'reviewed' : 'kept' }
                : item
            )
          );
        }}
      />
    </>
  );
}
const press = (key: string, more = {}) =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key, ...more });
const row = (name: string) => screen.getByRole('button', { name: `Where ${name} comes from` });

it('goes to the first change before it decides one, then to the next that waits', () => {
  chosen.mockClear();
  render(<Rows />);
  press('r');
  expect(chosen).not.toHaveBeenCalled();
  expect(row('end')).toHaveFocus();
  press('r');
  expect(chosen).toHaveBeenLastCalledWith('end', 'source');
  expect(row('hotel')).toHaveFocus();
  // X only answers a conflict.
  press('x');
  expect(chosen).toHaveBeenCalledTimes(1);
  press('r');
  expect(chosen).toHaveBeenLastCalledWith('hotel', 'source');
  expect(row('cost')).toHaveFocus();
  press('ArrowUp');
  press('ArrowUp');
  press('ArrowUp');
  expect(row('end')).toHaveFocus();
  // An answer that is already given is not sent again.
  press('r');
  expect(chosen).toHaveBeenCalledTimes(2);
  expect(row('cost')).toHaveFocus();
});

it('leaves typing, held keys, shortcuts of the browser and other buttons alone', () => {
  chosen.mockClear();
  render(<Rows />);
  screen.getByLabelText('Note').focus();
  press('r');
  screen.getByRole('button', { name: 'Merge' }).focus();
  press('r');
  expect(screen.getByRole('button', { name: 'Merge' })).toHaveFocus();
  row('end').focus();
  press('r', { metaKey: true });
  press('r', { repeat: true });
  expect(chosen).not.toHaveBeenCalled();
});

it('has no keys where a person cannot decide', () => {
  chosen.mockClear();
  render(<Rows deciding={false} />);
  row('end').focus();
  press('r');
  expect(chosen).not.toHaveBeenCalled();
  expect(screen.queryByText('Move')).not.toBeInTheDocument();
});

it('leads from a change to the workspace of its own branch, only while people decide', () => {
  const { unmount } = render(<Rows />);
  fireEvent.click(row('hotel'));
  const links = () => screen.queryAllByRole('link', { name: 'Change it in Workspace' });
  expect(links().at(-1)).toHaveAttribute('href', expect.stringContaining('slow'));
  unmount();
  render(<Rows deciding={false} />);
  fireEvent.click(row('hotel'));
  expect(links()).toHaveLength(0);
});
