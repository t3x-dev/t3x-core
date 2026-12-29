// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { SchemaBlockers } from '@/components/schemas/SchemaBlockers';

it('opens the field a problem is about and only shows the others', () => {
  const open = vi.fn();
  render(
    <SchemaBlockers
      items={[
        { path: 'trip/budget', message: 'Two modules define this.' },
        { path: 'rules/old', message: 'This rule has no field.' },
        { message: 'You cannot use this module.' },
      ]}
      fields={new Set(['trip/budget'])}
      onOpen={open}
    />
  );
  expect(screen.getByRole('heading', { name: '3 things to fix before the review' })).toHaveFocus();
  const buttons = screen.getAllByRole('button');
  expect(buttons).toHaveLength(1);
  fireEvent.click(buttons[0]);
  expect(open).toHaveBeenCalledWith('trip/budget');
});

it('leaves the focus with the person who is still typing', () => {
  const page = (items: { message: string }[]) => (
    <>
      <input aria-label="Lowest" />
      <SchemaBlockers items={items} fields={new Set()} onOpen={vi.fn()} live />
    </>
  );
  const { rerender } = render(page([]));
  screen.getByLabelText('Lowest').focus();
  rerender(page([{ message: 'The lowest number is above the highest number.' }]));
  expect(screen.getByRole('heading', { name: '1 thing to fix before the review' })).toBeVisible();
  expect(screen.getByLabelText('Lowest')).toHaveFocus();
});
