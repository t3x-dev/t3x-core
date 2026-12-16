// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { Hash } from 'lucide-react';
import { expect, it, vi } from 'vitest';
import { ComposeDraftChangeRow } from '@/components/workspaces/ComposeDraftChangeRow';

it('shows the exact Base-to-Draft values and separates inspect from direct edit', () => {
  const onSelect = vi.fn();
  const onEdit = vi.fn();
  render(
    <ul>
      <ComposeDraftChangeRow
        operation={{
          id: 'owner',
          path: 'settings/enabled',
          op: 'set',
          beforeValue: false,
          afterValue: true,
          summary: '',
        }}
        Icon={Hash}
        selected={false}
        onSelect={onSelect}
        onEdit={onEdit}
      />
    </ul>
  );
  expect(screen.getByText('false')).toBeInTheDocument();
  expect(screen.getByText('true')).toBeInTheDocument();
  expect(screen.getByText('settings/enabled')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Edit Enabled' }));
  expect(onEdit).toHaveBeenCalledOnce();
  expect(onSelect).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Inspect Enabled: settings/enabled' }));
  expect(onSelect).toHaveBeenCalledOnce();
});

it('keeps an added object together and disables its Edit action', () => {
  const onEdit = vi.fn();
  render(
    <ul>
      <ComposeDraftChangeRow
        operation={{
          id: 'owner',
          path: 'nodes/product',
          op: 'set',
          afterValue: { key: 'product', slots: { title: 'Product' }, children: [] },
          summary: '',
        }}
        Icon={Hash}
        selected
        onSelect={vi.fn()}
        onEdit={onEdit}
      />
    </ul>
  );
  expect(screen.getByText('Added')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Inspect Product: nodes/product' })).toHaveTextContent(
    'Not present'
  );
  const toggle = screen.getByText('Changed fields');
  expect(toggle.closest('details')).not.toHaveAttribute('open');
  fireEvent.click(toggle);
  expect(screen.getByText('title:')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Edit Product' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Edit Product' }));
  expect(onEdit).not.toHaveBeenCalled();
});

it.each([
  [undefined, 0, '+', 'Added', 'Not present', '0'],
  [false, '', '~', 'Modified', 'false', 'Empty text'],
  ['', undefined, '−', 'Removed', 'Empty text', 'Not present'],
  [0, false, '~', 'Modified', '0', 'false'],
  [null, 0, '~', 'Modified', 'null', '0'],
] as const)('distinguishes %s → %s without relying on color', (beforeValue, afterValue, symbol, label, left, right) => {
  const inspect = vi.fn();
  const edit = vi.fn();
  render(
    <ul>
      <ComposeDraftChangeRow
        operation={{
          id: 'sample',
          op: 'set',
          path: 'sample',
          summary: '',
          beforeValue,
          afterValue,
        }}
        Icon={Hash}
        selected={false}
        onSelect={inspect}
        onEdit={edit}
      />
    </ul>
  );
  const row = screen.getByRole('button', { name: 'Inspect Sample: sample' });
  expect(row).toHaveAccessibleDescription(`${label} ${left} to ${right}`);
  const mark = screen.getByText(symbol);
  expect(mark).toHaveAttribute('aria-hidden', 'true');
  fireEvent.click(mark);
  expect(inspect).toHaveBeenCalledOnce();
  expect(edit).not.toHaveBeenCalled();
});
