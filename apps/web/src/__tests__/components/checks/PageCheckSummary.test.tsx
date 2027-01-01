// @vitest-environment jsdom
import '@testing-library/jest-dom';
import type { PageDesignView } from '@t3x-dev/api-client';
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { PageCheckSummary } from '@/components/checks/PageCheckSummary';

const wrong = { place: ['price'], shown: '20', approved: '19' };
it.each([
  ['Matches', 'Values: 2 of 2', { total: 2, matched: 2, different: [] }, 'page'],
  [
    'Differs',
    'Values: 1 of 2 · Shared page: default',
    { total: 2, matched: 1, different: [wrong] },
    null,
  ],
  ['Does not fit', 'Shared page: default', null, null],
  ['Not checked', 'View page', null, 'page'],
])('says "%s" for the newest version', (label, detail, check, page) => {
  render(
    <PageCheckSummary
      branch="main"
      head={`sha256:${'a'.repeat(64)}`}
      design={{ page, check } as PageDesignView}
      href="/mia/trip?share=page"
    />
  );
  expect(screen.getByRole('region', { name: 'Page check' })).toHaveTextContent('main aaaaaaa');
  expect(screen.getByText(label)).toBeVisible();
  expect(screen.getByText(detail)).toBeVisible();
  expect(screen.getByRole('link', { name: 'View page' })).toHaveAttribute(
    'href',
    '/mia/trip?share=page'
  );
});
