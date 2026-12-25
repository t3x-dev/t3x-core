// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { RunLogs } from '@/components/checks/RunLogs';
import { downloadTextFile } from '@/utils/downloadTextFile';

vi.mock('@/utils/downloadTextFile', () => ({ downloadTextFile: vi.fn() }));
const source = {
  id: 'step:id',
  name: 'Validate',
  body: '[INFO] Run\r\n[ERROR] Pin\r\n',
  truncated: true,
  stepId: 'id',
};
const props = {
  sources: [source],
  recordId: 'validation-1',
  params: new URLSearchParams('log=step:id&line=2&logLevel=error'),
  query: 'pin',
  setQuery: vi.fn(),
  update: vi.fn(),
  unavailable: 0,
};
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
it('copies and downloads the exact stored excerpt, not a reassembled list with line numbers', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  render(<RunLogs {...props} />);
  expect(screen.getByText('Truncated excerpt')).toBeVisible();
  expect(screen.queryByText('[INFO] Run')).toBeNull();
  expect(screen.getByText('Pin').tagName).toBe('MARK');
  fireEvent.change(screen.getByRole('combobox', { name: /Level/ }), { target: { value: '' } });
  expect(props.update).toHaveBeenCalledWith({ log: 'step:id', line: '2', logLevel: '' });
  fireEvent.click(screen.getByRole('button', { name: 'Copy excerpt' }));
  expect(await screen.findByText('Excerpt copied')).toBeVisible();
  expect(writeText).toHaveBeenCalledWith(source.body);
  fireEvent.click(screen.getByRole('button', { name: 'Download excerpt' }));
  expect(downloadTextFile).toHaveBeenCalledWith(
    'validation-1-step-id-excerpt-truncated.txt',
    source.body,
    'text/plain;charset=utf-8'
  );
  fireEvent.click(screen.getByRole('button', { name: 'Show context' }));
  expect(screen.getByText('[INFO] Run')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Back to matches' }));
  expect(screen.queryByText('[INFO] Run')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'View step' }));
  expect(props.update).toHaveBeenCalledWith({ panel: 'trace', step: 'id' });
});
it('does not claim success when clipboard access is denied', async () => {
  vi.stubGlobal('navigator', {
    clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
  });
  render(<RunLogs {...props} />);
  fireEvent.click(screen.getByRole('button', { name: 'Copy excerpt' }));
  expect(await screen.findByText(/Could not copy/)).toBeVisible();
});
it('never substitutes another log for an unreadable requested excerpt', () => {
  render(<RunLogs {...props} params={new URLSearchParams('log=gone&line=2')} />);
  expect(screen.getByText('Selected excerpt unavailable')).toBeVisible();
  expect(screen.queryByText('[ERROR] Pin')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Show available excerpts' }));
  expect(props.update).toHaveBeenCalledWith({ log: null, logLevel: null, line: null });
});
