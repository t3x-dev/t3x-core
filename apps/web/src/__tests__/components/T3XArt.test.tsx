// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { T3XArt } from '@/components/art/T3XArt';
import { artThemes } from '@/domain/artTheme';

it('stays out of the way of assistive technology and says when it is complete', () => {
  const { container, rerender } = render(<T3XArt />);
  const art = container.firstElementChild!;
  expect(art).toHaveAttribute('aria-hidden', 'true');
  expect(art).toHaveAttribute('data-complete', 'false');
  rerender(<T3XArt complete />);
  expect(art).toHaveAttribute('data-complete', 'true');
});

it('keeps the paint of two pictures on one page apart', () => {
  const { container } = render(
    <>
      <T3XArt />
      <T3XArt theme={artThemes.launch} />
    </>
  );
  const ids = [...container.querySelectorAll('[id]')].map((node) => node.id);
  expect(new Set(ids).size).toBe(ids.length);
});

it.each(Object.entries(artThemes))('fits the word of the %s campaign in the block', (_, theme) => {
  const word = 'word' in theme ? theme.word : '';
  expect(word.length).toBeLessThanOrEqual(6);
  const { container } = render(<T3XArt theme={theme} />);
  expect(container.querySelector('text')?.textContent ?? '').toBe(word);
});
