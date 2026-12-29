import { useState } from 'react';
import { useQuery } from '@/hooks/shared/useQuery';
import {
  checkRunnerHealth,
  createDeployAgent,
  type DeployAgent,
  deleteDeployAgent,
  listDeployAgents,
  listEngineRuns,
  updateDeployAgent,
} from '@/infrastructure';
import { ApiError } from '@/infrastructure/core';

/** An agent can keep saying that it runs after its last run ended. Put that right. */
async function agentsOf(projectId: string) {
  const { deploy_agents: agents } = await listDeployAgents({ project_id: projectId });
  const running = agents.filter((agent) => agent.status === 'running' && agent.last_run_id);
  if (!running.length) return agents;
  const ended = await listEngineRuns({ project_id: projectId })
    .then(({ runs }) =>
      runs
        .filter(({ status }) => status === 'completed' || status === 'failed')
        .map((r) => r.run_id)
    )
    .catch((): string[] => []);
  return Promise.all(
    agents.map(async (agent): Promise<DeployAgent> => {
      if (agent.status !== 'running' || !agent.last_run_id || !ended.includes(agent.last_run_id))
        return agent;
      await updateDeployAgent(agent.deploy_agent_id, { status: 'idle' }).catch(() => undefined);
      return { ...agent, status: 'idle' };
    })
  );
}

export function useDeployAgents(projectId: string) {
  const agents = useQuery({
    queryKey: ['deploy-agents', projectId],
    queryFn: () => agentsOf(projectId),
    staleTime: 0,
  });
  const runner = useQuery({
    queryKey: ['evaluation-runner-health'],
    queryFn: checkRunnerHealth,
    staleTime: 0,
  });
  const [saving, setSaving] = useState(false);
  async function change(action: () => Promise<unknown>) {
    setSaving(true);
    try {
      await action();
      await agents.refetch();
    } finally {
      setSaving(false);
    }
  }
  return {
    agents,
    runner,
    /** The Runner is there, but nobody gave t3x its credential. */
    unconfigured:
      runner.error instanceof ApiError && runner.error.code === 'SERVICE_AUTH_NOT_CONFIGURED',
    saving,
    add: (agent: { id: string; name: string; endpoint: string }) =>
      change(() => createDeployAgent({ ...agent, type: 'http', project_id: projectId })),
    remove: (id: string) => change(() => deleteDeployAgent(id)),
  };
}
