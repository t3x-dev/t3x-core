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
