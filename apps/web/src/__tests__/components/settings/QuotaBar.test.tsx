// @vitest-environment jsdom

import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { QuotaBar } from '@/components/settings/QuotaBar';

it.each([
  [undefined, 0, 'Not switched on yet'],
  [0, 0, 'Plenty left, 0% used'],
  [0.001, 1, 'Plenty left, 0% used'],
  [0.5, 12, 'Some left, 50% used'],
  [0.8, 19, 'Almost used up, 80% used'],
  [0.999, 23, 'Almost used up, 99% used'],
  [1, 24, 'Used up, 100% used'],
  [1.4, 24, 'Used up, 100% used'],
])('fills its blocks for %s', (used, filled, name) => {
  render(<QuotaBar used={used} />);
  const bar = screen.getByRole('img', { name });
  expect(bar.children).toHaveLength(24);
  expect(bar.querySelectorAll('[data-filled]')).toHaveLength(filled);
  expect(bar.querySelectorAll('[data-newest]')).toHaveLength(filled ? 1 : 0);
});
