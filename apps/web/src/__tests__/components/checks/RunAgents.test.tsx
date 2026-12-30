// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  checkRunnerHealth: vi.fn(),
  createDeployAgent: vi.fn(),
  deleteDeployAgent: vi.fn(),
  listDeployAgents: vi.fn(),
  listEngineRuns: vi.fn(),
  updateDeployAgent: vi.fn(),
}));
vi.mock('@/infrastructure', () => api);
vi.mock('next/navigation', () => ({
  usePathname: () => '/owner/repo/checks',
  useSearchParams: () => new URLSearchParams('view=agents'),
}));
vi.mock('@/components/optimiser/E2ETestCard', () => ({ E2ETestCard: () => null }));

import { RunAgents } from '@/components/checks/RunAgents';
import { clearQueryCache } from '@/hooks/shared/useQuery';

const agent = {
  deploy_agent_id: 'bot',
  project_id: 'p',
  name: 'Support bot',
  endpoint: 'https://agent.test',
  type: 'http',
  auth: null,
  status: 'running',
  last_run_id: 'run_1',
  last_run_at: '2026-12-28T00:00:00.000Z',
};

beforeEach(() => {
  clearQueryCache();
  vi.clearAllMocks();
  api.checkRunnerHealth.mockRejectedValue(new Error('offline'));
  api.listDeployAgents.mockResolvedValue({ deploy_agents: [agent] });
  api.listEngineRuns.mockResolvedValue({ runs: [{ run_id: 'run_1', status: 'completed' }] });
  api.updateDeployAgent.mockResolvedValue({});
  api.deleteDeployAgent.mockResolvedValue({ deleted: true });
  api.createDeployAgent.mockResolvedValue(agent);
});

it('lists only the agents of this repository and corrects one whose run has ended', async () => {
  render(<RunAgents projectId="p" onChoose={vi.fn()} />);
  const row = await screen.findByRole('button', { name: /Support bot/ });
  expect(row).toHaveTextContent('Waiting for a run');
  expect(api.listDeployAgents).toHaveBeenCalledWith({ project_id: 'p' });
  expect(api.updateDeployAgent).toHaveBeenCalledWith('bot', { status: 'idle' });
  expect(await screen.findByText('Not connected')).toBeVisible();
});

it('removes an agent only after confirmation', async () => {
  render(<RunAgents projectId="p" onChoose={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: /Support bot/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
  expect(api.deleteDeployAgent).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Confirm remove' }));
  await waitFor(() => expect(api.deleteDeployAgent).toHaveBeenCalledWith('bot'));
});

it('adds an agent to this repository and keeps the form when that fails', async () => {
  api.createDeployAgent.mockRejectedValueOnce(new Error('Taken'));
  render(<RunAgents projectId="p" onChoose={vi.fn()} />);
  await screen.findByRole('button', { name: /Support bot/ });
  fireEvent.click(screen.getByRole('button', { name: 'Add agent' }));
  const form = screen.getByRole('form', { name: 'Add agent' });
  for (const [name, value] of [
    ['Name', 'Travel bot'],
    ['Agent ID', 'travel'],
    ['Endpoint', 'https://travel.test'],
  ])
    fireEvent.change(within(form).getByLabelText(name!), { target: { value } });
  fireEvent.submit(form);
  expect(await screen.findByRole('alert')).toBeVisible();
  expect(within(form).getByLabelText('Name')).toHaveValue('Travel bot');
  fireEvent.submit(form);
  await waitFor(() => expect(screen.queryByRole('form', { name: 'Add agent' })).toBeNull());
  expect(api.createDeployAgent).toHaveBeenLastCalledWith({
    id: 'travel',
    name: 'Travel bot',
    endpoint: 'https://travel.test',
    type: 'http',
    project_id: 'p',
  });
});
