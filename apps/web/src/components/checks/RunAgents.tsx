'use client';

import { Bot, Plus, RotateCw } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { E2ETestCard } from '@/components/optimiser/E2ETestCard';
import { ItemList, ItemRow } from '@/components/page/PageLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { evaluationCompareHref } from '@/domain/evaluationLocation';
import { formatUserFacingError } from '@/domain/format/errors';
import { evaluationReportHref } from '@/domain/project/evaluation';
import { getCanonicalRepositoryPath, getProjectIdRepoPath } from '@/domain/project/repoPath';
import { useDeployAgents } from '@/hooks/projects/useDeployAgents';
import type { DeployAgent } from '@/types/api';
import styles from './ProjectChecksPage.module.css';
import s from './RunAgents.module.css';
import { RunHeader, type RunView } from './RunHeader';
import { RunStatus } from './RunStatus';

const statuses = { idle: undefined, running: undefined, error: 'Blocked' } as const;
const results = { idle: 'Waiting for a run', running: 'Running now', error: 'Last run failed' };

/** The agents that this repository can evaluate, and whether the Runner can reach them. */
export function RunAgents({
  projectId,
  onChoose,
}: {
  projectId: string;
  onChoose: (view: RunView) => void;
}) {
  const base = getCanonicalRepositoryPath(usePathname()) ?? getProjectIdRepoPath(projectId);
  const prepare = useSearchParams().get('prepare') === '1';
  const { agents, runner, unconfigured, saving, add, remove } = useDeployAgents(projectId);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string>();
  const [removing, setRemoving] = useState<string>();
  const [failure, setFailure] = useState<string>();
  const connected = !runner.isLoading && !runner.error && runner.data?.status === 'ok';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? '').trim();
    setFailure(undefined);
    try {
      await add({ id: text('id'), name: text('name'), endpoint: text('endpoint') });
      setAdding(false);
    } catch (error) {
      setFailure(formatUserFacingError(error, 'The agent was not added.'));
    }
  }
  async function confirmRemove(agent: DeployAgent) {
    setFailure(undefined);
    try {
      await remove(agent.deploy_agent_id);
      setRemoving(undefined);
      setOpen(undefined);
    } catch (error) {
      setFailure(formatUserFacingError(error, 'The agent was not removed.'));
    }
  }

  return (
    <div className={styles.page}>
      <RunHeader
        base={base}
        view="agents"
        onChoose={onChoose}
        action={
          <Button size="sm" onClick={() => setAdding(true)} disabled={adding}>
            <Plus size={14} /> Add agent
          </Button>
        }
      />
      <section className={s.runner} aria-label="Runner">
        <strong>Runner</strong>
        <RunStatus
          // Without an agent nothing is broken. It is only not set up yet.
          status={
            runner.isLoading
              ? 'pending'
              : connected
                ? 'passed'
                : agents.data?.length
                  ? 'failed'
                  : 'not_observed'
          }
          label={runner.isLoading ? 'Connecting' : connected ? 'Connected' : 'Not connected'}
        />
        {!runner.isLoading && !connected ? (
          <span>
            {unconfigured
              ? 'Ask your administrator to set the Runner service credential.'
              : 'Connect the Runner service to start evaluations.'}
          </span>
        ) : null}
        <Button variant="ghost" size="sm" onClick={runner.refetch} disabled={runner.isLoading}>
          <RotateCw size={14} /> Check again
        </Button>
      </section>
      {failure ? (
        <p role="alert" className={s.failure}>
          {failure}
        </p>
      ) : null}
      {adding ? (
        <form className={s.form} aria-label="Add agent" onSubmit={submit}>
          <Input name="name" aria-label="Name" placeholder="Name" required />
          <Input
            name="id"
            aria-label="Agent ID"
            placeholder="Agent ID, such as my-agent"
            required
          />
          <Input name="endpoint" aria-label="Endpoint" placeholder="Endpoint" required />
          <Button type="button" variant="ghost" size="sm" onClick={() => setAdding(false)}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={saving}>
            {saving ? 'Adding…' : 'Add'}
          </Button>
        </form>
      ) : null}
      {agents.error && !agents.data ? (
        <div role="alert" className={styles.empty}>
          <h2>Agents did not load</h2>
          <p>Your work is safe.</p>
          <Button variant="outline" onClick={agents.refetch}>
            Try again
          </Button>
        </div>
      ) : !agents.data ? (
        <output className={styles.empty}>Loading agents…</output>
      ) : agents.data.length ? (
        <ItemList label="Agents" columns={['Agent', 'State', 'Type', 'Status', 'Last run']}>
          {agents.data.map((agent) => {
            const id = agent.deploy_agent_id;
            return (
              <ItemRow
                key={id}
                name={agent.name}
                icon={<Bot aria-hidden="true" />}
                value={
                  agent.last_run_id || agent.status !== 'idle'
                    ? results[agent.status]
                    : 'Not run yet'
                }
                quiet={agent.status === 'idle'}
                who={agent.type}
                status={statuses[agent.status]}
                time={agent.last_run_at ?? undefined}
                open={open === id}
                onOpen={() => {
                  setOpen(open === id ? undefined : id);
                  setRemoving(undefined);
                }}
              >
                <div className={s.details}>
                  <code>{agent.endpoint}</code>
                  {agent.last_run_id ? (
                    <Link href={evaluationReportHref(projectId, agent.last_run_id)}>Last run</Link>
                  ) : null}
                  {removing === id ? (
                    <>
                      <span>Remove {agent.name}?</span>
                      <Button size="sm" variant="ghost" onClick={() => setRemoving(undefined)}>
                        Cancel
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={saving}
                        onClick={() => void confirmRemove(agent)}
                      >
                        Confirm remove
                      </Button>
                    </>
                  ) : (
                    <Button size="sm" variant="ghost" onClick={() => setRemoving(id)}>
                      Remove
                    </Button>
                  )}
                </div>
              </ItemRow>
            );
          })}
        </ItemList>
      ) : (
        <div className={styles.empty}>
          <h2>No agents yet</h2>
          <p>Add an agent to compare how it answers with different models and prompts.</p>
        </div>
      )}
      <details className={s.prepare} id="comparison-preparation" open={prepare || undefined}>
        <summary>Prepare a comparison</summary>
        <E2ETestCard projectId={projectId} agents={agents.data ?? []} runnerHealthy={connected} />
        <Link href={evaluationCompareHref(projectId)}>Compare configurations</Link>
      </details>
    </div>
  );
}
