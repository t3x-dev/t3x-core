// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { StateExportButton } from '@/components/shared/StateExportButton';

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), bundle: vi.fn(), download: vi.fn() }));
vi.mock('@/infrastructure/stateExport', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/infrastructure/stateExport')>()),
  fetchStateExport: mocks.fetch,
  fetchBundleExport: mocks.bundle,
  downloadStateExport: mocks.download,
}));
const digest = `sha256:${'a'.repeat(64)}`;
beforeEach(() => vi.clearAllMocks());

it('downloads the displayed exact revision without creating an output', async () => {
  const artifact = { content: 'service: app' };
  mocks.fetch.mockResolvedValue(artifact);
  render(<StateExportButton projectId="project" commitDigest={digest} />);
  fireEvent.click(screen.getByRole('button', { name: 'Export' }));
  expect(screen.getByText(digest)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('radio', { name: 'JSON' }));
  fireEvent.click(screen.getByRole('button', { name: 'Download' }));
  await waitFor(() => expect(mocks.download).toHaveBeenCalledWith(artifact));
  expect(mocks.fetch).toHaveBeenLastCalledWith(
    'project',
    digest,
    'json',
    'document',
    expect.any(AbortSignal)
  );
  expect(screen.getByText('Download started.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('radio', { name: 'Full State' }));
  fireEvent.click(screen.getByRole('button', { name: 'Download' }));
  await waitFor(() =>
    expect(mocks.fetch).toHaveBeenLastCalledWith(
      'project',
      digest,
      'json',
      'full-state-value',
      expect.any(AbortSignal)
    )
  );
});

it('downloads the version with its schema as one file, without a choice of format', async () => {
  const artifact = { content: '{}' };
  mocks.bundle.mockResolvedValue(artifact);
  render(<StateExportButton projectId="project" commitDigest={digest} />);
  fireEvent.click(screen.getByRole('button', { name: 'Export' }));
  fireEvent.click(screen.getByRole('radio', { name: 'With schema' }));
  expect(screen.queryByRole('radio', { name: 'YAML' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Download' }));
  await waitFor(() => expect(mocks.download).toHaveBeenCalledWith(artifact));
  expect(mocks.bundle).toHaveBeenCalledWith('project', digest, expect.any(AbortSignal));
  expect(mocks.fetch).not.toHaveBeenCalled();
});

it('shows download failures and permits retry', async () => {
  mocks.fetch.mockRejectedValue(new Error('Export integrity check failed'));
  render(<StateExportButton projectId="project" commitDigest={digest} />);
  fireEvent.click(screen.getByRole('button', { name: 'Export' }));
  fireEvent.click(screen.getByRole('button', { name: 'Download' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Export integrity check failed');
  expect(mocks.download).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Download' })).toBeEnabled();
});

it('suppresses repeated requests while a download is being prepared', async () => {
  mocks.fetch.mockReturnValue(new Promise(() => {}));
  render(<StateExportButton projectId="project" commitDigest={digest} />);
  fireEvent.click(screen.getByRole('button', { name: 'Export' }));
  fireEvent.click(screen.getByRole('button', { name: 'Download' }));
  expect(screen.getByRole('button', { name: 'Preparing…' })).toBeDisabled();
  expect(mocks.fetch).toHaveBeenCalledTimes(1);
});

it('cancels an abandoned export even when its transport resolves after switching commits', async () => {
  let finish!: () => void;
  mocks.fetch.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = () => resolve({ content: 'stale' });
    })
  );
  const view = render(<StateExportButton projectId="project" commitDigest={digest} />);
  fireEvent.click(screen.getByRole('button', { name: 'Export' }));
  fireEvent.click(screen.getByRole('button', { name: 'Download' }));
  const signal = mocks.fetch.mock.calls[0][4];
  expect(signal.aborted).toBe(false);
  view.rerender(
    <StateExportButton projectId="project" commitDigest={`sha256:${'b'.repeat(64)}`} />
  );
  expect(signal.aborted).toBe(true);
  await act(async () => finish());
  expect(mocks.download).not.toHaveBeenCalled();
  expect(screen.queryByText('Download started.')).toBeNull();
});
