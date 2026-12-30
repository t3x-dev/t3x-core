// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { expect, it, vi } from 'vitest';
import { SchemaSaveBar } from '@/components/schemas/SchemaSaveBar';

vi.mock('@/hooks/workspaces/useSaveDraft', () => ({ useCommitOnce: vi.fn() }));

function show(overrides: Partial<ComponentProps<typeof SchemaSaveBar>> = {}) {
  const props: ComponentProps<typeof SchemaSaveBar> = {
    changes: [{ kind: 'added', crumbs: ['Trip', 'Budget'], after: 'Number' }],
    hidden: true,
    branch: 'main',
    busy: false,
    blocked: false,
    draftHref: '/team/project/workspace',
    reviewHref: '/team/project/workspace?review=1',
    commit: { saving: false, problem: undefined, commit: undefined },
    onSave: vi.fn(),
    onLeave: vi.fn(),
    ...overrides,
  };
  render(<SchemaSaveBar {...props} />);
  return props;
}
const save = () => screen.getByRole('button', { name: 'Save' });

it('saves under the title the person writes, or the one it suggests', () => {
  const { onSave } = show();
  const title = screen.getByRole('textbox', { name: 'Title of this save' });
  fireEvent.click(save());
  expect(title).toHaveAttribute('placeholder');
  expect(onSave).toHaveBeenLastCalledWith('');
  fireEvent.change(title, { target: { value: '  Set a budget  ' } });
  fireEvent.click(save());
  expect(onSave).toHaveBeenLastCalledWith('Set a budget');
});

it('has nothing to press without a change', () => {
  show({ changes: [], hidden: false });
  expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Close' })).toBeEnabled();
});

it('says why a save stopped and what helps', () => {
  const retry = vi.fn();
  show({
    commit: {
      saving: false,
      problem: { message: 'The answer was lost', retry },
      commit: undefined,
    },
  });
  expect(screen.getByRole('alert')).toHaveTextContent('The answer was lost.');
  fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
  expect(retry).toHaveBeenCalledOnce();
});

it('asks for an update when the branch has newer commits', () => {
  show({
    view: {
      netDiff: [],
      moves: [],
      synchronization: { required: true },
    } as unknown as ComponentProps<typeof SchemaSaveBar>['view'],
  });
  expect(screen.getByText(/main has newer commits/)).toBeVisible();
  expect(screen.getByRole('link', { name: 'Update your draft' })).toHaveAttribute(
    'href',
    '/team/project/workspace'
  );
  expect(save()).toBeDisabled();
});
