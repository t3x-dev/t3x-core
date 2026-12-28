// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ItemList, ItemRow, PageNumbers, PageTitle } from '@/components/page/PageLayout';

it('reads a row as name, value, person, status and time, and opens its details in place', () => {
  const open = vi.fn();
  const row = (expanded: boolean) => (
    <ItemList label="Reviews" columns={['Name', 'Change', 'Who', 'Status', 'Time']}>
      <ItemRow
        name="Budget"
        value="A$4,700"
        who="@dana"
        status="Blocked"
        time="2025-12-28T10:00:00Z"
        open={expanded}
        onOpen={open}
      >
        A check failed.
      </ItemRow>
    </ItemList>
  );
  const view = render(row(false));
  const button = screen.getByRole('button', { name: /Budget A\$4,700 @dana Blocked 28 Dec 2025/ });
  expect(button).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByText('A check failed.')).toBeNull();
  fireEvent.click(button);
  expect(open).toHaveBeenCalledOnce();
  view.rerender(row(true));
  expect(screen.getByText('A check failed.')).toBeVisible();
});

it('shows nothing where there is no status and no valid time', () => {
  render(
    <ul>
      <ItemRow name="Title" value="Kyoto" time="not a time" href="/state" />
    </ul>
  );
  const link = screen.getByRole('link', { name: 'Title Kyoto' });
  expect(link.querySelector('time, [data-status]')).toBeNull();
});

it('gives the page one heading, one status and its numbers, with days as bars', () => {
  render(
    <>
      <PageTitle title="Budget" status="Ready" action={<button type="button">Approve</button>} />
      <PageNumbers
        items={[
          { label: 'Commits', value: 12 },
          { label: 'Commits a day', value: [0, 2, 1] },
        ]}
      />
    </>
  );
  expect(screen.getByRole('heading', { level: 1, name: 'Budget' })).toBeVisible();
  expect(screen.getByText('Ready')).toBeVisible();
  expect(screen.getByText('Commits').nextElementSibling).toHaveTextContent('12');
  const days = screen.getByRole('img', { name: 'Last 3 days, oldest first: 0, 2, 1' });
  expect([...days.children].map((bar) => (bar as HTMLElement).style.height)).toEqual([
    '0%',
    '100%',
    '50%',
  ]);
});

it('shows how much of a limit is used, and warns before it is reached', () => {
  const number = (label: string, used: number) => ({
    label,
    value: 1,
    limit: { of: '20 MB', used },
  });
  render(<PageNumbers items={[number('Low', 0.4), number('Near', 0.75), number('Over', 1.2)]} />);
  const meter = (percent: number) => screen.getByRole('img', { name: `${percent}% used` });
  expect(screen.getByText('Low').nextElementSibling).toHaveTextContent('1 of 20 MB');
  expect(meter(40)).not.toHaveAttribute('data-level');
  expect(meter(75)).toHaveAttribute('data-level', 'near');
  expect(meter(120)).toHaveAttribute('data-level', 'full');
  expect(meter(120).firstElementChild).toHaveStyle({ width: '100%' });
});
