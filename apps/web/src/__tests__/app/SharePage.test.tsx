// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import SharePage from '@/app/share/[token]/page';
import { resolveShareLink } from '@/infrastructure';

vi.mock('next/navigation', () => ({ useParams: () => ({ token: 'token-1' }) }));
vi.mock('@/infrastructure', () => ({ resolveShareLink: vi.fn() }));

const resolve = vi.mocked(resolveShareLink);
const link = (entity_type: string) =>
  ({ entity_type }) as Awaited<ReturnType<typeof resolveShareLink>>['token_info'];

afterEach(cleanup);

it('shows a shared version as its page', async () => {
  resolve.mockResolvedValue({
    token_info: link('commit'),
    entity: { digest: 'sha256:a' },
    page: '<h1>Trip</h1>',
  });
  render(<SharePage />);
  expect((await screen.findByTitle('Shared page')).getAttribute('srcdoc')).toContain('Trip');
});

it('says when a link no longer works', async () => {
  resolve.mockRejectedValue(new Error('gone'));
  render(<SharePage />);
  expect(await screen.findByRole('heading', { name: 'Link Not Found' })).toBeInTheDocument();
});
