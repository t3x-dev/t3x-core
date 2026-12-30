// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { StateFieldDetails } from '@/components/project/StateFieldDetails';
import { StateSemanticReader, StateValueReader } from '@/components/project/StateValueReader';
import { buildStoredStateRows } from '@/domain/project/stateFieldTable';

it('keeps false, null, empty and absent cells distinguishable', () => {
  render(
    <StateValueReader
      value={[
        { enabled: false, note: null },
        { enabled: true, extra: '' },
      ]}
    />
  );
  expect(screen.getByRole('table')).toBeVisible();
  expect(screen.getByText('false')).toBeVisible();
  expect(screen.getByText('null')).toBeVisible();
  expect(screen.getAllByTitle('Absent')).toHaveLength(2);
});
it('renders nested data without executing markup', () => {
  const { container } = render(
    <StateValueReader value={{ list: ['<script>alert(1)</script>'], empty: [] }} />
  );
  expect(container.querySelector('script')).toBeNull();
  expect(screen.getByText('<script>alert(1)</script>')).toBeVisible();
  expect(screen.getByText('Empty list')).toBeVisible();
});
it('reads actual named content sections without codec envelope fields', () => {
  render(<StateSemanticReader trees={[{ key: 'care', slots: { done: false }, children: [] }]} />);
  expect(screen.getByRole('heading', { name: 'care' })).toBeVisible();
  expect(screen.getByText('false')).toBeVisible();
  expect(screen.queryByText('slots')).toBeNull();
});

it('compacts homogeneous semantic items without losing keys or false and null values', () => {
  render(
    <StateSemanticReader
      compact
      trees={[
        {
          key: 'root',
          slots: {},
          children: [
            {
              key: 'items',
              slots: {},
              children: [
                { key: 'first', slots: { done: false, note: null }, children: [] },
                { key: 'second', slots: { done: true }, children: [] },
              ],
            },
          ],
        },
      ]}
    />
  );
  expect(screen.getByRole('heading', { name: 'root / items' })).toBeVisible();
  expect(screen.getByRole('table')).toBeVisible();
  expect(screen.getByRole('rowheader', { name: 'first' })).toBeVisible();
  expect(screen.getByText('false')).toBeVisible();
  expect(screen.getByText('null')).toBeVisible();
  expect(screen.getByText('—')).toBeVisible();
});

it('renders ambiguous strings and numeric-key objects from their stored values', () => {
  const values = [false, 'false', null, 'null', 0, '0', '', 'empty', ' ', '-', '—', '1 item', '[]'];
  const slots = { values, numericKeys: { '1': 'one' }, object: {}, array: [] };
  const rows = buildStoredStateRows({ trees: [{ key: 'example', slots, children: [] }] });
  const field = (key: string) => rows.find((row) => row.path === 'example/' + key);
  expect(field('numericKeys')).toMatchObject({ type: 'object', value: '1 field' });
  expect(field('object')).toMatchObject({
    type: 'object',
    value: 'Empty object',
    expandable: false,
  });
  expect(field('array')).toMatchObject({ type: 'array', value: 'Empty list', expandable: false });
  const labels = values.map((value) => JSON.stringify(value));
  expect(
    rows.filter((row) => row.path.startsWith('example/values/')).map((row) => row.value)
  ).toEqual(labels);
  const { container } = render(<StateValueReader value={values} />);
  expect(Array.from(container.querySelectorAll('[data-type]'), (el) => el.textContent)).toEqual(
    labels
  );
});

it('does not guess which value a normalized path denotes', () => {
  const rows = buildStoredStateRows({
    trees: [{ key: 'root', slots: { 'a.b': true, a: { b: false } }, children: [] }],
  });
  const collisions = rows.filter((row) => row.path === 'root/a/b');
  expect(new Set(collisions.map((row) => row.id)).size).toBe(2);
  expect(collisions.map((row) => row.value)).toEqual(['Unavailable', 'Unavailable']);
});

it('shows the complete multiline value on request and distinguishes type-only changes', () => {
  const content = 'line one\n'.repeat(100) + 'the end';
  const { rerender } = render(
    <StateFieldDetails
      name="note"
      path="root/note"
      revision="abc123"
      current={content}
      previous={null}
      genesis={false}
      comparisonUnavailable={false}
    />
  );
  const current = within(screen.getByRole('region', { name: 'Value at this Commit' }));
  expect(current.queryByText(/the end/)).toBeNull();
  fireEvent.click(current.getByRole('button', { name: 'Show full text' }));
  expect(current.getByText(/the end/).textContent).toBe(content);
  // The change says what the value was, in the words of every other change.
  expect(screen.getByRole('img', { name: 'Updated' }).parentElement).toHaveTextContent('null');
  rerender(
    <StateFieldDetails
      name="note"
      path="root/note"
      revision="abc123"
      current="false"
      previous={false}
      genesis={false}
      comparisonUnavailable={false}
    />
  );
  expect(current.getByText('"false"')).toBeVisible();
  expect(screen.getByText('false')).toBeVisible();
  expect(screen.queryByText(/no change/)).toBeNull();
});

it('keeps full nested JSON and array order accessible alongside the field layout', () => {
  const value = {
    key: 'metadata',
    slots: {},
    children: [],
    list: [null, 0, '0', false],
    other: 'visible',
  };
  render(
    <StateFieldDetails
      name="obj"
      path="root/obj"
      revision="abc123"
      current={value}
      previous={undefined}
      genesis={true}
      comparisonUnavailable={false}
    />
  );
  expect(screen.getByText('visible')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'JSON' }));
  expect(JSON.parse(screen.getByText(/"other"/).closest('pre')!.textContent!)).toEqual(value);
  fireEvent.click(screen.getByRole('button', { name: 'Fields' }));
  expect(screen.getByText('visible')).toBeVisible();
});
