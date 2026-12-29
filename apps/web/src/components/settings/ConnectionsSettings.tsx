'use client';

import { KeyRound } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { AlertDialog } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { endsSoon, type T3xApiKey } from '@/domain/apiKeys';
import { formatUserFacingError } from '@/domain/format/errors';
import { relativeTime } from '@/domain/format/formatters';
import { type ConnectedApp, delegationModes } from '@/domain/mcpDelegation';
import { useApiKeys } from '@/hooks/access/useApiKeys';
import { useConnectedApps } from '@/hooks/access/useMcpDelegations';
import { useAccountIdentity } from '@/hooks/accounts/useAccountIdentity';
import { useProjectDetail } from '@/hooks/projects/useProjectDetail';
import { useGitHubConnection } from '@/hooks/settings/useGitHubConnection';
import { useRowAction } from '@/hooks/settings/useRowAction';
import palette from '@/styles/management-palette.module.css';
import { ApiKeyDialog } from './ApiKeyDialog';
import { BrandMark } from './BrandMark';
import {
  IconTile,
  RowButton,
  RowMenu,
  SettingsDialog,
  SettingsField,
  SettingsGroup,
  SettingsList,
  SettingsNote,
  SettingsRow,
} from './SettingsList';

/** Everything outside T3X that can reach this account: apps, GitHub, and keys. */
export function ConnectionsSettings() {
  return (
    <>
      <Apps />
      <ApiKeys />
    </>
  );
}

function projectNames({ allProjects, projects }: ConnectedApp) {
  if (allProjects) return 'All repositories';
  return projects.map(({ name }) => name).join(', ') || 'No repositories';
}

function Apps() {
  const { data, error, loginRequired, reload, disconnect } = useConnectedApps();
  const { local } = useAccountIdentity();
  const { busy, run } = useRowAction();
  const [removing, setRemoving] = useState<ConnectedApp | null>(null);
  return (
    <SettingsGroup
      title="Apps"
      main
      action={
        !local && (
          <Button asChild size="sm">
            <Link href="/settings/agent-access">Connect an app</Link>
          </Button>
        )
      }
    >
      {error && !loginRequired && (
        <SettingsNote error retry={reload}>
          Could not load your apps.
        </SettingsNote>
      )}
      <SettingsList label="Apps">
        {data?.apps.map((app) => {
          const ending = endsSoon(app.expiresAt);
          const repositories = projectNames(app);
          return (
            <SettingsRow
              key={app.id}
              icon={
                <IconTile>
                  <BrandMark name={app.clientName} />
                </IconTile>
              }
              name={app.clientName}
              detail={repositories}
              title={
                app.writableBranch
                  ? `${repositories}. Changes only on ${app.writableBranch}.`
                  : repositories
              }
              status={ending?.label ?? delegationModes[app.mode]}
              tone={ending ? (ending.ended ? 'bad' : 'wait') : 'good'}
              action={
                <RowButton
                  aria-label={`Disconnect ${app.clientName}`}
                  disabled={busy === app.id}
                  onClick={() => setRemoving(app)}
                >
                  Disconnect
                </RowButton>
              }
            />
          );
        })}
        <GitHubRow />
      </SettingsList>
      {removing && (
        <AlertDialog
          open
          contentClassName={palette.scope}
          title={`Disconnect ${removing.clientName}?`}
          description="It can no longer open your repositories. You can connect it again later."
          confirmLabel="Disconnect"
          variant="destructive"
          onOpenChange={(open) => !open && setRemoving(null)}
          onConfirm={() => {
            setRemoving(null);
            void run(
              removing.id,
              () => disconnect(removing.id).then(reload),
              `${removing.clientName} disconnected`,
              `Could not disconnect ${removing.clientName}.`
            );
          }}
        />
      )}
    </SettingsGroup>
  );
}

const TOKEN_PAGE = 'https://github.com/settings/personal-access-tokens/new';

function GitHubRow() {
  const { connection, busy, error, load, connect, disconnect } = useGitHubConnection();
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState('');
  const problem =
    error === undefined ? '' : formatUserFacingError(error, 'GitHub could not be reached.');
  const close = () => {
    setOpen(false);
    setToken('');
  };
  return (
    <>
      <SettingsRow
        icon={
          <IconTile>
            <BrandMark name="GitHub" />
          </IconTile>
        }
        name="GitHub"
        detail={connection?.connected ? connection.login : 'Private repositories'}
        status={
          !connection
            ? problem
              ? 'Not reached'
              : ''
            : problem && !open
              ? 'Not saved'
              : connection.connected
                ? 'Connected'
                : 'Off'
        }
        tone={problem && !open ? 'bad' : connection?.connected ? 'good' : undefined}
        action={
          connection?.connected ? (
            <RowButton
              aria-label="Disconnect GitHub"
              disabled={busy}
              onClick={() => void disconnect()}
            >
              Disconnect
            </RowButton>
          ) : (
            <RowButton
              aria-label={connection || !problem ? 'Connect GitHub' : 'Try GitHub again'}
              disabled={busy}
              onClick={() => (connection ? setOpen(true) : void load())}
            >
              {connection || !problem ? 'Connect' : 'Try again'}
            </RowButton>
          )
        }
      />
      {open && (
        <SettingsDialog
          title="Connect GitHub"
          description="So chat can read your private repositories and prepare changes. Public ones work without this."
          submit={busy ? 'Checking' : 'Connect'}
          busy={busy}
          disabled={!token.trim()}
          error={problem}
          onSubmit={() => void connect(token.trim()).then((connected) => connected && close())}
          onClose={close}
        >
          <SettingsField label="GitHub key (personal access token)">
            <Input
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={token}
              onChange={(event) => setToken(event.target.value)}
            />
          </SettingsField>
          <p>
            <a href={TOKEN_PAGE} target="_blank" rel="noreferrer">
              Create a key on GitHub
            </a>{' '}
            for only the repositories you need. Allow reading Contents, Issues, Pull requests and
            Checks. Allow writing the first three only if you want to send changes.
          </p>
        </SettingsDialog>
      )}
    </>
  );
}

function ProjectName({ id }: { id: string }) {
  return useProjectDetail(id, true).project?.name ?? 'One repository';
}

function ApiKeys() {
  const { keys, error, isLoading, refetch, create, revoke } = useApiKeys();
  const { busy, run } = useRowAction();
  const [creating, setCreating] = useState<{ from?: T3xApiKey } | null>(null);
  const [revoking, setRevoking] = useState<T3xApiKey | null>(null);
  return (
    <SettingsGroup
      title="API keys"
      action={
        <RowButton variant="default" onClick={() => setCreating({})}>
          New key
        </RowButton>
      }
    >
      {error ? (
        <SettingsNote error retry={refetch}>
          {formatUserFacingError(error, 'Could not load your API keys.')}
        </SettingsNote>
      ) : keys?.length ? (
        <SettingsList label="API keys">
          {keys.map((key) => {
            const ending = endsSoon(key.expires_at);
            return (
              <SettingsRow
                key={key.id}
                icon={
                  <IconTile>
                    <KeyRound />
                  </IconTile>
                }
                name={key.name}
                detail={key.project_id ? <ProjectName id={key.project_id} /> : 'All repositories'}
                status={
                  ending?.label ??
                  (key.last_used_at ? `Used ${relativeTime(key.last_used_at)}` : 'Not used yet')
                }
                tone={ending ? (ending.ended ? 'bad' : 'wait') : undefined}
                action={
                  <RowMenu
                    label={`Manage ${key.name}`}
                    disabled={busy === key.id}
                    items={[
                      ...(key.principal_kind === 'agent'
                        ? [{ label: 'Renew', onSelect: () => setCreating({ from: key }) }]
                        : []),
                      { label: 'Revoke key', danger: true, onSelect: () => setRevoking(key) },
                    ]}
                  />
                }
              />
            );
          })}
        </SettingsList>
      ) : (
        <SettingsNote>{isLoading ? 'Loading' : 'No API keys yet.'}</SettingsNote>
      )}
      {creating && (
        <ApiKeyDialog from={creating.from} create={create} onClose={() => setCreating(null)} />
      )}
      {revoking && (
        <AlertDialog
          open
          contentClassName={palette.scope}
          title={`Revoke ${revoking.name}?`}
          description="Anything that uses this key stops working at once. This cannot be undone."
          confirmLabel="Revoke key"
          variant="destructive"
          onOpenChange={(open) => !open && setRevoking(null)}
          onConfirm={() => {
            setRevoking(null);
            void run(
              revoking.id,
              () => revoke(revoking.id),
              'API key revoked',
              'Could not revoke the key.'
            );
          }}
        />
      )}
    </SettingsGroup>
  );
}
