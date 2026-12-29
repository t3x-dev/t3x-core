// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { StateShareButton } from '@/components/project/StateShareButton';
import { ApiError } from '@/infrastructure/core';

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  download: vi.fn(),
  copy: vi.fn(),
  list: vi.fn(),
  create: vi.fn(),
  revoke: vi.fn(),
}));
vi.mock('@/infrastructure/stateExport', () => ({
  fetchStateExport: mocks.fetch,
  downloadStateExport: mocks.download,
}));
vi.mock('@/hooks/shared/useClipboard', () => ({ useClipboard: () => ({ copy: mocks.copy }) }));

vi.mock('@/infrastructure/misc', () => ({
  listShareLinks: mocks.list,
  createShareLink: mocks.create,
  revokeShareLink: mocks.revoke,
}));

const digest = `sha256:${'a'.repeat(64)}`;
function open(canCreateLink = false) {
  render(
    <StateShareButton
      projectId="p"
      projectName="Kyoto trip"
      commitDigest={digest}
      canCreateLink={canCreateLink}
    />
  );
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

const link = (id: string, project = 'p') => ({ id, token: `token-${id}`, project_id: project });

it('makes a public link only when asked, copies it and turns it off', async () => {
  mocks.list.mockResolvedValue([link('other', 'another-project')]);
  mocks.create.mockResolvedValue(link('1'));
  open(true);
  const create = await screen.findByRole('button', { name: 'Create public link' });
  expect(mocks.create).not.toHaveBeenCalled();
  fireEvent.click(create);
  expect(await screen.findByRole('textbox', { name: 'Public link' })).toHaveValue(
    `${window.location.origin}/share/token-1`
  );
  expect(mocks.create).toHaveBeenCalledExactlyOnceWith('commit', digest, 'p');
  fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
  expect(await screen.findByRole('button', { name: 'Link copied' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Turn off' }));
  expect(await screen.findByRole('button', { name: 'Create public link' })).toBeVisible();
  expect(mocks.revoke).toHaveBeenCalledExactlyOnceWith('1');
});

it('keeps showing a link that could not be turned off', async () => {
  mocks.list.mockResolvedValue([link('1'), link('2')]);
  mocks.revoke.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('offline'));
  open(true);
  fireEvent.click(await screen.findByRole('button', { name: 'Turn off' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('It may still work');
  expect(screen.getByRole('textbox', { name: 'Public link' })).toHaveValue(
    `${window.location.origin}/share/token-2`
  );
});

it('offers no link to people who can only read', async () => {
  open();
  await screen.findByTitle('Page for Kyoto trip');
  expect(mocks.list).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Create public link' })).toBeNull();
});
