// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WebhooksPage from '@/app/settings/webhooks/page';

const fetchMock = vi.fn<typeof fetch>();
const createWebhook = vi.hoisted(() => vi.fn());
let searchParams = new URLSearchParams('project=proj_test');

vi.mock('next/navigation', () => ({
  useSearchParams: () => searchParams,
}));

vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

vi.mock('@/infrastructure', async () => ({
  ...(await import('@/infrastructure/misc')),
  createWebhook,
}));

describe('WebhooksPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    searchParams = new URLSearchParams('project=proj_test');
    fetchMock.mockImplementation(async () => Response.json({ success: true, data: [] }));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends the selected project as a single encoded project_id on load and retry', async () => {
    searchParams = new URLSearchParams({ project: ' proj+a&b ' });
    fetchMock.mockResolvedValueOnce(
      Response.json(
        { success: false, error: { code: 'ERROR', message: 'Try again' } },
        { status: 400 }
      )
    );
    render(<WebhooksPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('No webhooks configured for this project.')).toBeVisible();

    const url = '/api/v1/webhooks?project_id=proj%2Ba%26b';
    expect(fetchMock.mock.calls.map(([request]) => request)).toEqual([url, url]);
  });

  it('ignores late list errors after switching projects', async () => {
    let resolveFirst!: (response: Response) => void;
    fetchMock.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveFirst = resolve;
      })
    );
    const { rerender } = render(<WebhooksPage />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    searchParams = new URLSearchParams('project=proj_next');
    rerender(<WebhooksPage />);
    const empty = await screen.findByText('No webhooks configured for this project.');
    expect(fetchMock.mock.lastCall?.[0]).toBe('/api/v1/webhooks?project_id=proj_next');

    await act(async () => {
      resolveFirst(
        Response.json(
          { success: false, error: { code: 'ERROR', message: 'Old project' } },
          { status: 400 }
        )
      );
    });
    expect(empty).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('renders the automation page structure and its empty live-data state', async () => {
    render(<WebhooksPage />);

    expect(screen.getByRole('heading', { name: 'Webhooks', level: 1 })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Test results in this session' })
    ).toBeInTheDocument();
    expect(screen.getByText('Automations')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText('No webhooks configured for this project.')).toBeInTheDocument();
    });
  });

  it('opens the integrated creation drawer with the reference defaults', async () => {
    render(<WebhooksPage />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: 'New webhook' }));

    expect(screen.getByRole('dialog', { name: 'New webhook' })).toBeInTheDocument();
    expect(screen.getByLabelText('Endpoint URL')).toHaveAttribute(
      'placeholder',
      'https://example.com/webhook'
    );
    expect(screen.getByRole('checkbox', { name: 'Commit Created' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Merge Completed' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Leaf Created' })).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Create Webhook' })).toBeDisabled();
  });

  it('keeps a failed save and the entered endpoint in the drawer', async () => {
    createWebhook.mockRejectedValueOnce(new Error('This endpoint already exists.'));
    render(<WebhooksPage />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());

    const opener = screen.getByRole('button', { name: 'New webhook' });
    fireEvent.click(opener);
    const drawer = screen.getByRole('dialog', { name: 'New webhook' });
    const endpoint = within(drawer).getByLabelText('Endpoint URL');
    fireEvent.change(endpoint, { target: { value: 'https://example.com/existing' } });
    fireEvent.click(within(drawer).getByRole('button', { name: 'Create Webhook' }));

    expect(await within(drawer).findByText('Could not save webhook')).toBeVisible();
    expect(within(drawer).getByText('This endpoint already exists.')).toBeVisible();
    expect(endpoint).toHaveValue('https://example.com/existing');
    expect(within(drawer).getByRole('button', { name: 'Create Webhook' })).toBeEnabled();

    fireEvent.click(within(drawer).getByRole('button', { name: 'Cancel' }));
    fireEvent.click(opener);
    expect(screen.queryByText('Could not save webhook')).not.toBeInTheDocument();
  });

  it('describes the unscoped empty list without claiming a current project', async () => {
    searchParams = new URLSearchParams();
    render(<WebhooksPage />);
    expect(await screen.findByText('No webhooks configured.')).toBeInTheDocument();
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/webhooks');
  });

  it('moves focus into the webhook dialog, traps Tab, and returns focus after Escape', async () => {
    render(<WebhooksPage />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const opener = screen.getByRole('button', { name: 'New webhook' });
    fireEvent.click(opener);

    const field = screen.getByLabelText('Endpoint URL');
    await waitFor(() => expect(field).toHaveFocus());
    expect(screen.queryByRole('heading', { name: 'Webhooks', level: 1 })).not.toBeInTheDocument();
    const close = screen.getByRole('button', { name: 'Close' });
    close.focus();
    fireEvent.keyDown(close, { key: 'Tab' });
    expect(field).toHaveFocus();
    fireEvent.keyDown(field, { key: 'Escape' });

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(opener).toHaveFocus();
  });

  it('creates a project-scoped webhook using the real supported event names', async () => {
    createWebhook.mockResolvedValue({
      webhook_id: 'wh_1',
      project_id: 'proj_test',
      url: 'https://example.com/webhook',
      events: ['commit.created', 'merge.completed'],
      secret: null,
      active: true,
      created_at: '2026-09-16T00:00:00.000Z',
      updated_at: '2026-09-16T00:00:00.000Z',
    });

    render(<WebhooksPage />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'New webhook' }));
    fireEvent.change(screen.getByLabelText('Endpoint URL'), {
      target: { value: 'https://example.com/webhook' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create Webhook' }));

    await waitFor(() => {
      expect(createWebhook).toHaveBeenCalledWith({
        url: 'https://example.com/webhook',
        events: ['commit.created', 'merge.completed'],
        secret: undefined,
        project_id: 'proj_test',
        active: true,
      });
    });
  });
});
