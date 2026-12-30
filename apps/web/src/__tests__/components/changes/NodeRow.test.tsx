// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { NodeRow, NodeRows } from '@/components/changes/NodeRow';

afterEach(cleanup);

it('shows a place with what it holds, and its details only when it is open', () => {
  const onOpen = vi.fn();
  const row = (open: boolean) => (
    <NodeRows value="Rule" aside="Values">
      <NodeRow
        name="food"
        path="budget/food"
        depth={1}
        value="Number"
        aside="640"
        open={open}
        onOpen={onOpen}
      >
        The rule in full
      </NodeRow>
    </NodeRows>
  );
  const { rerender } = render(row(false));
  const item = screen.getByRole('treeitem');
  expect(item).toHaveAttribute('aria-level', '2');
  expect(item).toHaveTextContent('foodNumber640');
  expect(item).not.toHaveAttribute('aria-expanded');
  expect(screen.queryByText('The rule in full')).toBeNull();
  fireEvent.keyDown(item, { key: 'Enter' });
  expect(onOpen).toHaveBeenCalledOnce();
  rerender(row(true));
  expect(item).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByText('The rule in full')).toBeVisible();
});

it('opens the rows inside without opening the details', () => {
  const onOpen = vi.fn();
  const onToggle = vi.fn();
  render(
    <NodeRow
      name="budget"
      path="budget"
      value="7 fields"
      open={false}
      expanded={false}
      onOpen={onOpen}
      onToggle={onToggle}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Expand budget' }));
  expect(onToggle).toHaveBeenCalledOnce();
  expect(onOpen).not.toHaveBeenCalled();
});
