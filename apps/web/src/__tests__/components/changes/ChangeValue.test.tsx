// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ChangeValue } from '@/components/changes/ChangeValue';

afterEach(cleanup);

const lines = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('[data-kind]'), (line) => {
    const side = (name: string) => line.querySelector(`[data-side="${name}"]`)?.textContent;
    return line.getAttribute('data-kind') === 'edited' && side('before') !== undefined
      ? ['edited', side('before'), side('after')]
      : [line.getAttribute('data-kind'), line.lastElementChild?.textContent];
  });

describe('ChangeValue', () => {
  it('shows every edit as one update, from the old value to the new one, and marks the words that differ', () => {
    const { container, rerender } = render(
      <ChangeValue kind="edited" before="Read only." after="Read only, except tickets." />
    );
    expect(lines(container)).toEqual([['edited', 'Read only.', 'Read only, except tickets.']]);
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
      ['edited', 'Answer every question politely.', 'Escalate billing problems to a person.'],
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
    expect(lines(container)).toEqual([['edited', removed, added]]);
  });

  it('keeps short values on one line and stacks long, multi-line or structured ones', () => {
    const { container, rerender } = render(<ChangeValue kind="edited" before={3} after={5} />);
    const update = () => container.querySelector('[data-kind="edited"]');
    expect(update()).toHaveAttribute('data-inline');
    expect(update()).toHaveTextContent('~3→5');
    expect(screen.getByRole('img', { name: 'Updated' })).toBeVisible();
    expect(screen.getByRole('img', { name: 'to' })).toBeVisible();
    for (const after of ['word '.repeat(9), 'two\nlines', { hours: 24 }]) {
      rerender(<ChangeValue kind="edited" before="Short" after={after} />);
      expect(update()).not.toHaveAttribute('data-inline');
    }
  });

  it('still shows the old text when words are only added to it', () => {
    const goal = 'See the late cherry blossom without rushing.';
    render(<ChangeValue kind="edited" before={goal} after={goal + ' Eat well too, and rest.'} />);
    expect(screen.getByText(goal, { selector: '[data-side="before"] *' })).toBeVisible();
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
