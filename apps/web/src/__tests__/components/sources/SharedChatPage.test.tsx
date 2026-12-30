// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SharedChatPage } from '@/components/sources/SharedChatPage';

const read = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/sources/useSourceEvidenceReader', () => ({
  useSourceEvidenceReader: () => read,
}));

const page = (total: number, ...items: [string, string][]) => ({
  source: { title: 'Hotels in Kyoto' },
  turns: {
    total,
    items: items.map(([role, content]) => ({ turn_hash: content, role, content })),
  },
});
const show = () => render(<SharedChatPage projectId="proj_1" conversationId="conv_1" />);

beforeEach(() => {
  read.mockReset();
});
afterEach(cleanup);

it('shows the messages of a shared chat, and nowhere to write', async () => {
  read
    .mockResolvedValueOnce(page(3, ['user', 'Which hotel?'], ['assistant', '**Near** the station']))
    .mockResolvedValueOnce(page(3, ['user', 'Book it']));
  show();
  expect(await screen.findByRole('heading', { name: 'Hotels in Kyoto' })).toBeInTheDocument();
  expect(screen.getByText('Which hotel?')).toBeInTheDocument();
  expect(screen.getByText('Near')).toBeInTheDocument();
  expect(screen.queryByRole('textbox')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Show later messages' }));
  expect(await screen.findByText('Book it')).toBeInTheDocument();
  expect(read).toHaveBeenLastCalledWith('proj_1', 'conv_1', expect.objectContaining({ offset: 2 }));
  expect(screen.queryByRole('button', { name: 'Show later messages' })).toBeNull();
});

it('says when a chat is not shared, and offers another try only for a failure', async () => {
  read.mockRejectedValueOnce(Object.assign(new Error('Not found'), { code: 'NOT_FOUND' }));
  show();
  expect(await screen.findByRole('alert')).toHaveTextContent("This chat isn't shared with you");
  expect(screen.queryByRole('button')).toBeNull();
  cleanup();
  read.mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce(page(1, ['user', 'Hi']));
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('Hi')).toBeInTheDocument();
});
