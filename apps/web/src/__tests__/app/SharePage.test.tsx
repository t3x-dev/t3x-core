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

it('shows the result of a shared run', async () => {
  resolve.mockResolvedValue({
    token_info: link('run'),
    entity: {
      title: 'Nightly check',
      description: null,
      tags: ['nightly'],
      passed: false,
      score: 0,
      latency_ms: 1200,
      total_tokens: 50,
      model: 'model-a',
      assertions: [
        { passed: true, message: 'Has a title' },
        { passed: false, message: 'Names the price' },
      ],
    },
  });
  render(<SharePage />);
  expect(await screen.findByText('Nightly check')).toBeInTheDocument();
  expect(screen.getByText('nightly')).toBeInTheDocument();
  expect(screen.getByText('model-a')).toBeInTheDocument();
  expect(screen.getByText('Assertions (1/2 passed)')).toBeInTheDocument();
  expect(screen.getByText('Names the price')).toBeInTheDocument();
});

it('shows a shared run that has no figures yet', async () => {
  resolve.mockResolvedValue({
    token_info: link('run'),
    entity: {
      title: 'Empty run',
      description: null,
      tags: [],
      passed: true,
      score: null,
      latency_ms: null,
      total_tokens: null,
      model: null,
      assertions: [],
    },
  });
  render(<SharePage />);
  expect(await screen.findByText('Empty run')).toBeInTheDocument();
  expect(screen.queryByText('Latency')).not.toBeInTheDocument();
  expect(screen.queryByText(/Assertions/)).not.toBeInTheDocument();
});

it('shows both sides of a shared comparison', async () => {
  const side = {
    model: 'model-a',
    prompt_version: 'v1',
    run_count: 2,
    pass_rate: 0.5,
    avg_score: 0.7,
    avg_latency_ms: 900,
    avg_tokens: 40,
  };
  resolve.mockResolvedValue({
    token_info: link('comparison'),
    entity: {
      title: 'Two models',
      winner: 'treatment',
      control: side,
      treatment: { ...side, model: 'model-b' },
    },
  });
  render(<SharePage />);
  expect(await screen.findByText('Two models')).toBeInTheDocument();
  expect(screen.getByText(/model-a/)).toBeInTheDocument();
  expect(screen.getAllByText(/model-b/).length).toBeGreaterThan(0);
});
