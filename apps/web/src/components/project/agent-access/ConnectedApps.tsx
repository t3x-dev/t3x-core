'use client';

import { useState } from 'react';
import { type ConnectedApp, delegationModes } from '@/domain/mcpDelegation';
import { useConnectedApps } from '@/hooks/access/useMcpDelegations';
import s from './AgentAccessDemo.module.css';

function projectSummary({ allProjects, projects }: ConnectedApp) {
  if (allProjects) return 'All my projects';
  if (!projects.length) return 'No projects';
  const names = projects.slice(0, 3).map((project) => project.name);
  const more = projects.length - names.length;
  return names.join(', ') + (more ? ` and ${more} more` : '');
}

/** Every app this person connected, whichever projects it reaches. */
export function ConnectedApps() {
  const { data, error, reload, disconnect } = useConnectedApps();
  if (error)
    return (
      <div className={s.scope}>
        <p role="alert">Could not load your connected apps. {error}</p>
        <button type="button" className={s.secondary} onClick={reload}>
          Retry
        </button>
      </div>
    );
  if (!data?.apps.length) return null;
  return (
    <section aria-labelledby="connected-apps">
      <h2 id="connected-apps" className={s.sectionTitle}>
        Connected apps
      </h2>
      <ul className={s.grants}>
        {data.apps.map((app) => (
          <li key={app.id}>
            <AppRow
              app={app}
              distinguishClient={data.apps.some(
                (other) => other.clientName === app.clientName && other.clientId !== app.clientId
              )}
              disconnect={disconnect}
              reload={reload}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

function AppRow({
  app,
  distinguishClient,
  disconnect,
  reload,
}: {
  app: ConnectedApp;
  distinguishClient: boolean;
  disconnect: (id: string) => Promise<void>;
  reload: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const clientId = distinguishClient && app.clientId;
  async function stop() {
    setBusy(true);
    setError('');
    try {
      await disconnect(app.id);
      reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to disconnect this app.');
      setBusy(false);
    }
  }
  return (
    <div className={`${s.card} ${s.appRow}`}>
      <div>
        <h3 className={s.grantTitle}>{app.clientName}</h3>
        {clientId && (
          <p className={s.statusText}>
            Client ID <code>{clientId}</code>
          </p>
        )}
        <p className={s.statusText}>
          {projectSummary(app)} · {delegationModes[app.mode]}
          {app.mode !== 'read' && app.writableBranch === null && ' · All branches'}
          {app.writableBranch && (
            <>
              {' '}
              · Changes only on <code>{app.writableBranch}</code>
            </>
          )}
          {app.expiresAt && <> · Until {new Date(app.expiresAt).toLocaleDateString()}</>}
        </p>
        {error && (
          <p role="alert" className={s.statusText}>
            {error}
          </p>
        )}
      </div>
      <button
        type="button"
        className={s.secondary}
        disabled={busy}
        aria-label={`Disconnect ${app.clientName}${clientId ? ` (${clientId})` : ''}`}
        onClick={() => void stop()}
      >
        {busy ? 'Disconnecting…' : 'Disconnect'}
      </button>
    </div>
  );
}
