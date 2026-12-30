// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ChangeDetailsRow, ChangeRow, ChangeRows } from '@/components/changes/ChangeRow';

afterEach(cleanup);

const food = {
  crumbs: ['Trip plan', 'budget.yaml', 'Food'],
  kind: 'edited',
  before: 560,
  after: 640,
} as const;

it('names the field with the part that holds it, then shows both values', () => {
  const onToggle = vi.fn();
  render(
    <ChangeRows label="Changes">
      <ChangeRow
        {...food}
        toggleLabel="Where Food comes from"
        onToggle={onToggle}
        aside={<button type="button">Approve</button>}
      >
        The story
      </ChangeRow>
    </ChangeRows>
  );
  const row = within(screen.getByRole('list', { name: 'Changes' })).getByRole('listitem');
  const open = within(row).getByRole('button', { name: 'Where Food comes from' });
  expect(open).toHaveTextContent('budget.yaml › Food');
  // The full place stays in reach, and a screen reader hears what changed.
  expect(open).toHaveAttribute('title', 'Trip plan › budget.yaml › Food');
  expect(open).toHaveAccessibleDescription(/560.*640/);
  expect(within(row).queryByText('The story')).toBeNull();
  // A decision never opens the row.
  fireEvent.click(within(row).getByRole('button', { name: 'Approve' }));
  expect(onToggle).not.toHaveBeenCalled();
  fireEvent.click(open);
  expect(onToggle).toHaveBeenCalledOnce();
});

it('is plain text when there is nothing to open', () => {
  render(
    <ChangeRows>
      <ChangeRow {...food} />
    </ChangeRows>
  );
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.getByText('budget.yaml › Food')).toBeVisible();
});

it('reads the story of a History row only once the row is open', async () => {
  const story = vi.fn(() => <p>The story</p>);
  const Story = () => story();
  render(
    <ChangeRows>
      <ChangeDetailsRow {...food} changeId="budget/food" title="budget/food">
        <Story />
      </ChangeDetailsRow>
    </ChangeRows>
  );
  expect(story).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTitle('budget/food'));
  expect(await screen.findByText('The story')).toBeVisible();
});
