// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { StateShareButton } from '@/components/project/StateShareButton';
import { ApiError } from '@/infrastructure/core';

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), download: vi.fn(), copy: vi.fn() }));
vi.mock('@/infrastructure/stateExport', () => ({
  fetchStateExport: mocks.fetch,
  downloadStateExport: mocks.download,
}));
vi.mock('@/hooks/shared/useClipboard', () => ({ useClipboard: () => ({ copy: mocks.copy }) }));

const digest = `sha256:${'a'.repeat(64)}`;
function open() {
  render(<StateShareButton projectId="p" projectName="Kyoto trip" commitDigest={digest} />);
  expect(mocks.fetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Share' }));
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.fetch.mockImplementation(async (_project, _digest, format, scope) => ({
    format,
    scope,
    content: `${format} file`,
  }));
  mocks.copy.mockResolvedValue(true);
});

it('shows the page of this exact version with no access to the app, and downloads it', async () => {
  open();
  const page = await screen.findByTitle('Page for Kyoto trip');
  expect(page).toHaveAttribute('srcdoc', 'html file');
  expect(page).toHaveAttribute('sandbox', '');
  expect(mocks.fetch).toHaveBeenCalledExactlyOnceWith(
    'p',
    digest,
    'html',
    'document',
    expect.any(AbortSignal)
  );
  expect(screen.queryByRole('button', { name: 'Copy' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Download' }));
  expect(mocks.download).toHaveBeenCalledWith(expect.objectContaining({ content: 'html file' }));
});

it.each([
  ['Markdown', 'markdown'],
  ['YAML', 'yaml'],
])('copies the %s on screen', async (label, format) => {
  open();
  fireEvent.click(screen.getByRole('tab', { name: label }));
  expect(await screen.findByText(`${format} file`)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
  expect(await screen.findByText('Copied.')).toBeInTheDocument();
  expect(mocks.copy).toHaveBeenCalledWith(`${format} file`);
});

it('gives the full YAML, and says so, when a plain file cannot hold the version', async () => {
  mocks.fetch.mockImplementation(async (_project, _digest, format, scope) => {
    if (format === 'yaml' && scope === 'document') {
      throw new ApiError('INVALID_REQUEST', 'This State has relations');
    }
    return { format, scope, content: `${scope} ${format}` };
  });
  open();
  fireEvent.click(screen.getByRole('tab', { name: 'YAML' }));
  expect(await screen.findByText('full-state-value yaml')).toBeVisible();
  expect(screen.getByText(/this is the full file/)).toBeVisible();
});

it('says when a version cannot load or be copied, and tries again', async () => {
  mocks.fetch.mockRejectedValueOnce(new Error('offline'));
  mocks.copy.mockResolvedValue(false);
  open();
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load this version');
  expect(screen.getByRole('button', { name: 'Download' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByTitle('Page for Kyoto trip')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Markdown' }));
  await screen.findByText('markdown file');
  fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Could not copy'));
});
