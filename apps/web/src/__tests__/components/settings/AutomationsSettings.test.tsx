// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { AutomationsSettings } from '@/components/settings/AutomationsSettings';

const mocks = vi.hoisted(() => ({
  query: '',
  refetch: vi.fn(),
  updateRecipe: vi.fn(),
  deleteRecipe: vi.fn(),
  createRecipe: vi.fn(),
  createWebhook: vi.fn(),
  updateWebhook: vi.fn(),
  deleteWebhook: vi.fn(),
  testWebhook: vi.fn(),
}));
const recipe = {
  id: 'r1',
  project_id: 'p1',
  name: 'Weekly report',
  enabled: true,
  trigger: { event: 'merge.completed' },
  steps: [{ action: 'send_webhook', config: { url: 'https://hooks.example.com/a' } }],
};
const webhook = {
  webhook_id: 'w1',
  project_id: 'p2',
  url: 'https://build.example.com/hooks',
  events: ['commit.created'],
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
      recipes: [
        recipe,
        { ...recipe, id: 'r2', name: 'Old trigger', trigger: { event: 'not.there' } },
        {
          ...recipe,
          id: 'r4',
          name: 'Old step',
          steps: [{ action: 'run_eval', config: {} }],
        },
        { ...recipe, id: 'r3', project_id: 'p3', name: 'Not mine', enabled: false },
      ],
      webhooks: [webhook],
    },
    error: null,
    isLoading: false,
    refetch: mocks.refetch,
  }),
}));
vi.mock('@/hooks/recipes/useRecipeCommands', () => ({ useRecipeCommands: () => mocks }));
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
  mocks.updateRecipe.mockResolvedValue(recipe);
  mocks.deleteRecipe.mockResolvedValue(undefined);
});

it('lists recipes and webhooks of every repository, each with a status', () => {
  render(<AutomationsSettings />);
  expect(screen.getAllByRole('listitem')).toHaveLength(5);
  expect(row('Weekly report')).toHaveTextContent(/garden.*On/);
  expect(row('Old trigger')).toHaveTextContent('Cannot start');
  expect(row('Old step')).toHaveTextContent('Cannot start');
  expect(row('build.example.com')).toHaveTextContent(/kitchen.*On/);
  expect(row('Not mine')).toHaveTextContent('Off');
  expect(screen.queryByRole('button', { name: 'Manage Not mine' })).toBeNull();
});

it('shows one repository when a link names it', () => {
  mocks.query = 'project=p2';
  render(<AutomationsSettings />);
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
  expect(screen.getByRole('button', { name: 'New automation' })).toBeVisible();
});

it('turns a recipe off, and asks before it deletes', async () => {
  render(<AutomationsSettings />);
  await choose('Weekly report', 'Turn off');
  await waitFor(() =>
    expect(mocks.updateRecipe).toHaveBeenCalledWith('p1', 'r1', { enabled: false })
  );
  await waitFor(() => expect(mocks.refetch).toHaveBeenCalled());
  await choose('Weekly report', 'Delete');
  expect(mocks.deleteRecipe).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(mocks.deleteRecipe).toHaveBeenCalledWith('p1', 'r1'));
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
  expect(events).toHaveTextContent(
    /^EventsMerge CompletedRun CompletedRun Failedcommit\.created \(not sent\)$/
  );
});

it('lets a recipe with a retired step send a webhook instead', async () => {
  render(<AutomationsSettings />);
  await choose('Old step', 'Edit');
  expect(await screen.findByText('Run evaluation is no longer available.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Save recipe' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Send a webhook instead' }));
  fireEvent.change(screen.getByLabelText('Webhook URL'), {
    target: { value: 'https://hooks.example.com/b' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save recipe' }));
  await waitFor(() =>
    expect(mocks.updateRecipe).toHaveBeenCalledWith(
      'p1',
      'r4',
      expect.objectContaining({
        steps: [{ action: 'send_webhook', config: { url: 'https://hooks.example.com/b' } }],
      })
    )
  );
});
