// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ShareChat } from '@/components/workspace-shell/live/ShareChat';

const writeText = vi.fn();
const share = vi.fn();
const history = { busy: false, canEdit: true, error: '', share };
const show = (visibility?: 'project' | 'private', extra = {}) => (
  <ShareChat
    chat={{ id: 'conv_1', name: 'Hotels', visibility }}
    history={{ ...history, ...extra }}
    projectId="proj_1"
  />
);

beforeEach(() => {
  vi.resetAllMocks();
  share.mockResolvedValue(true);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

it('shares a private chat, copies its link and can stop again', async () => {
  const { rerender } = render(show('private'));
  fireEvent.click(screen.getByRole('button', { name: 'Share' }));
  expect(screen.getByText('Only you can see this chat')).toBeInTheDocument();
  expect(screen.queryByRole('textbox')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Share and copy link' }));
  expect(share).toHaveBeenCalledWith('conv_1', 'project');
  const link = `${window.location.origin}/project/proj_1/sources/conversations/conv_1?view=chat`;
  await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith(link));

  rerender(show('project'));
  expect(await screen.findByRole('button', { name: 'Link copied' })).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Link to this chat' })).toHaveValue(link);
  fireEvent.click(screen.getByRole('button', { name: 'Stop sharing' }));
  expect(share).toHaveBeenLastCalledWith('conv_1', 'private');
});

it('copies nothing when sharing fails, and says why', async () => {
  share.mockResolvedValue(false);
  render(show('private', { error: 'Could not update conversations.' }));
  fireEvent.click(screen.getByRole('button', { name: 'Share' }));
  fireEvent.click(screen.getByRole('button', { name: 'Share and copy link' }));
  await vi.waitFor(() => expect(share).toHaveBeenCalled());
  expect(screen.getByRole('alert')).toHaveTextContent('Could not update conversations.');
  expect(writeText).not.toHaveBeenCalled();
});

it('is not offered to a reader, before the first message, or where nobody signs in', () => {
  const { container, rerender } = render(show());
  expect(container).toBeEmptyDOMElement();
  rerender(show('private', { canEdit: false }));
  expect(container).toBeEmptyDOMElement();
  vi.stubEnv('NEXT_PUBLIC_AUTH_DISABLED', 'true');
  rerender(show('private'));
  expect(container).toBeEmptyDOMElement();
});
