// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { AutomationsSettings } from '@/components/settings/AutomationsSettings';

const mocks = vi.hoisted(() => ({
  query: '',
  refetch: vi.fn(),
  createWebhook: vi.fn(),
  updateWebhook: vi.fn(),
  renewWebhookSecret: vi.fn(),
  deleteWebhook: vi.fn(),
  testWebhook: vi.fn(),
}));
const webhook = {
  webhook_id: 'w1',
  project_id: 'p2',
  url: 'https://build.example.com/hooks',
  events: ['commit.created'],
  signed: true,
  active: true,
};
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(mocks.query) }));
vi.mock('@/hooks/projects/useProjectDetail', () => ({
  useProjectDetail: (id: string | null) => ({ project: id ? { name: 'garden' } : null }),
}));
vi.mock('@/hooks/settings/useAutomations', () => ({
  useAutomations: () => ({
    data: {
      projects: [
        { project_id: 'p1', name: 'garden', can_edit: true },
        { project_id: 'p2', name: 'kitchen', can_edit: true },
        { project_id: 'p3', name: 'read-only', can_edit: false },
      ],
      webhooks: [
        webhook,
        { ...webhook, webhook_id: 'w2', project_id: 'p1', url: 'https://team.example.com/chat' },
        {
          ...webhook,
          webhook_id: 'w3',
          project_id: 'p3',
          url: 'https://other.example.com/in',
          active: false,
          signed: false,
        },
      ],
    },
    error: null,
    isLoading: false,
    refetch: mocks.refetch,
  }),
}));
vi.mock('@/hooks/webhooks/useWebhookCommands', () => ({ useWebhookCommands: () => mocks }));

const row = (name: string) => screen.getByText(name).closest('li')!;
async function choose(name: string, item: string) {
  const manage = screen.getByRole('button', { name: `Manage ${name}` });
  await waitFor(() => expect(manage).toBeEnabled());
  fireEvent.keyDown(manage, { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitem', { name: item }));
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.query = '';
});

it('lists the webhooks of every repository, each with a status', () => {
  render(<AutomationsSettings />);
  expect(screen.getAllByRole('listitem')).toHaveLength(3);
  expect(row('team.example.com')).toHaveTextContent(/garden.*On/);
  expect(row('build.example.com')).toHaveTextContent(/kitchen.*On/);
  expect(row('other.example.com')).toHaveTextContent('Needs a new secret');
  expect(screen.queryByRole('button', { name: 'Manage other.example.com' })).toBeNull();
});

it('shows one repository when a link names it', () => {
  mocks.query = 'project=p2';
  render(<AutomationsSettings />);
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
  expect(screen.getByRole('button', { name: 'New webhook' })).toBeVisible();
});

it('turns a webhook off, and asks before it deletes', async () => {
  mocks.updateWebhook.mockResolvedValue(webhook);
  mocks.deleteWebhook.mockResolvedValue(undefined);
  render(<AutomationsSettings />);
  await choose('build.example.com', 'Turn off');
  await waitFor(() => expect(mocks.updateWebhook).toHaveBeenCalledWith('w1', { active: false }));
  await waitFor(() => expect(mocks.refetch).toHaveBeenCalled());
  await choose('build.example.com', 'Delete');
  expect(mocks.deleteWebhook).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(mocks.deleteWebhook).toHaveBeenCalledWith('w1'));
});

it('says how a webhook test went', async () => {
  mocks.testWebhook.mockResolvedValueOnce({ ok: false, status: 500 });
  render(<AutomationsSettings />);
  await choose('build.example.com', 'Send test');
  expect(await screen.findByText('Test failed (500)')).toBeVisible();
  mocks.testWebhook.mockResolvedValueOnce({ ok: true, status: 200 });
  await choose('build.example.com', 'Send test');
  expect(await screen.findByText('Test arrived')).toBeVisible();
});

it('keeps the form open when saving fails', async () => {
  mocks.updateWebhook.mockRejectedValueOnce(new Error('Address refused'));
  render(<AutomationsSettings />);
  await choose('build.example.com', 'Edit');
  fireEvent.click(await screen.findByRole('button', { name: /^Save/ }));
  expect(await screen.findByText('Address refused')).toBeVisible();
  expect(screen.getByRole('dialog', { name: 'Edit webhook' })).toBeVisible();
  mocks.updateWebhook.mockResolvedValueOnce(webhook);
  fireEvent.click(screen.getByRole('button', { name: /^Save/ }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(mocks.refetch).toHaveBeenCalled();
});

it('offers only the events that T3X sends', async () => {
  render(<AutomationsSettings />);
  await choose('build.example.com', 'Edit');
  const events = await screen.findByRole('group', { name: 'Events' });
  expect(events).toHaveTextContent(/^EventsMerge Completedcommit\.created \(not sent\)$/);
});

it('shows the secret of a new webhook once, and refuses an address without https', async () => {
  mocks.query = 'project=p2';
  mocks.createWebhook.mockResolvedValue({ ...webhook, secret: 'whsec_new' });
  render(<AutomationsSettings />);
  fireEvent.click(screen.getByRole('button', { name: 'New webhook' }));
  const address = await screen.findByLabelText('Endpoint URL');
  const create = screen.getByRole('button', { name: 'Create webhook' });
  fireEvent.change(address, { target: { value: 'http://build.example.com' } });
  expect(create).toBeDisabled();
  fireEvent.change(address, { target: { value: 'https://build.example.com' } });
  fireEvent.click(create);
  expect(await screen.findByText('whsec_new')).toBeVisible();
  expect(mocks.createWebhook).toHaveBeenCalledWith({
    url: 'https://build.example.com',
    events: ['merge.completed'],
    project_id: 'p2',
  });
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  await waitFor(() => expect(screen.queryByText('whsec_new')).toBeNull());
});

it('asks before it replaces a secret', async () => {
  mocks.renewWebhookSecret.mockResolvedValue({ ...webhook, secret: 'whsec_next' });
  render(<AutomationsSettings />);
  await choose('build.example.com', 'New secret');
  expect(mocks.renewWebhookSecret).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole('button', { name: 'Make new secret' }));
  expect(await screen.findByText('whsec_next')).toBeVisible();
  expect(mocks.renewWebhookSecret).toHaveBeenCalledWith('w1');
});
