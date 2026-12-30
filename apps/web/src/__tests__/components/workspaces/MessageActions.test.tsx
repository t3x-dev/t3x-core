// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MessageActions } from '@/components/workspace-shell/live/MessageActions';

afterEach(cleanup);

it('copies one message, and says so when the browser refuses', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  render(<MessageActions text="**Kanra**" />);
  fireEvent.click(screen.getByRole('button', { name: 'Copy reply' }));
  expect(await screen.findByText('Copied')).toBeInTheDocument();
  expect(writeText).toHaveBeenCalledWith('**Kanra**');

  writeText.mockRejectedValue(new Error('denied'));
  document.execCommand = vi.fn().mockReturnValue(false);
  fireEvent.click(screen.getByRole('button', { name: 'Copy reply' }));
  expect(await screen.findByText('Could not copy')).toBeInTheDocument();
});
