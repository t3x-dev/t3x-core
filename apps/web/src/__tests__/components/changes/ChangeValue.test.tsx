// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ChangeValue } from '@/components/changes/ChangeValue';

afterEach(cleanup);

const lines = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('[data-kind]'), (line) => [
    line.getAttribute('data-kind'),
    line.lastElementChild?.textContent,
  ]);

describe('ChangeValue', () => {
  it('shows every edit as the old line above the new one and marks the words that differ', () => {
    const { container, rerender } = render(
      <ChangeValue kind="edited" before="Read only." after="Read only, except tickets." />
    );
    expect(lines(container)).toEqual([
      ['removed', 'Read only.'],
      ['added', 'Read only, except tickets.'],
    ]);
    expect(container.querySelectorAll('mark')).toHaveLength(1);
    expect(container.querySelector('mark')).toHaveTextContent('except tickets');
    rerender(
      <ChangeValue
        kind="edited"
        before="Answer every question politely."
        after="Escalate billing problems to a person."
      />
    );
    expect(lines(container)).toEqual([
      ['removed', 'Answer every question politely.'],
      ['added', 'Escalate billing problems to a person.'],
    ]);
    expect(container.querySelector('mark')).toBeNull();
  });

  it.each([
    [null, '', 'null', '""'],
    ['60', 60, '"60"', '60'],
    ['true', true, '"true"', 'true'],
    [0, false, '0', 'false'],
  ])('keeps %j and %j distinct', (before, after, removed, added) => {
    const { container } = render(<ChangeValue kind="edited" before={before} after={after} />);
    expect(lines(container)).toEqual([
      ['removed', removed],
      ['added', added],
    ]);
  });

  it('counts what it does not show in a list', () => {
    const before = ['a', 'b'];
    const { container } = render(
      <ChangeValue kind="edited" before={before} after={[...before, 'c', 'd', 'e', 'f']} />
    );
    expect(lines(container)).toHaveLength(3);
    expect(screen.getByText('1 more changed · 2 other items unchanged')).toBeVisible();
  });

  it('reports a new order without claiming the items changed', () => {
    render(<ChangeValue kind="edited" before={['a', 'b']} after={['b', 'a']} />);
    expect(screen.getByText('Order changed')).toBeVisible();
    expect(screen.queryByText(/unchanged/)).toBeNull();
  });

  it('names each kind of change for a screen reader', () => {
    render(<ChangeValue kind="removed" before={false} />);
    expect(screen.getByRole('img', { name: 'Removed' })).toBeVisible();
    expect(screen.getByText('false')).toBeVisible();
  });
});
