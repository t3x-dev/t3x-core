'use client';

import type { TransitionScope } from '@t3x-dev/core';
import { type FormEvent, useState } from 'react';
import { Input } from '@/components/ui/input';
import type { CreatedT3xApiKey, CreateT3xApiKeyInput, T3xApiKey } from '@/domain/apiKeys';
import { formatUserFacingError } from '@/domain/format/errors';
import { copyText } from '@/hooks/settings/useRowAction';
import { RowButton, SettingsDialog, SettingsField, SettingsSelect } from './SettingsList';

const ALWAYS = [
  'transition:inspect',
  'transition:propose',
  'transition:verify',
] satisfies TransitionScope[];
const CHOICES = [
  { scope: 'transition:decide:accept', label: 'Accept changes' },
  { scope: 'transition:decide:reject', label: 'Mark a proposal as not used' },
  { scope: 'transition:commit:create', label: 'Create commits' },
  { scope: 'transition:ref:advance', label: 'Advance branch refs' },
] as const satisfies ReadonlyArray<{ scope: TransitionScope; label: string }>;

/** Makes a key and shows it once. With `from`, it starts from what an older key could do. */
export function ApiKeyDialog({
  from,
  create,
  onClose,
}: {
  from?: T3xApiKey;
  create: (input: CreateT3xApiKeyInput) => Promise<CreatedT3xApiKey>;
  onClose: () => void;
}) {
  const [name, setName] = useState(from?.name ?? '');
  const [agent, setAgent] = useState(Boolean(from));
  const [project, setProject] = useState(from?.project_id ?? '');
  const [days, setDays] = useState('7');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState<CreatedT3xApiKey | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    const allowed = new FormData(event.currentTarget).getAll('transition_scope');
    const ends = new Date(Date.now() + Number(days) * 86_400_000);
    if (
      agent &&
      (!Number.isSafeInteger(Number(days)) || Number(days) < 1 || !Number.isFinite(ends.getTime()))
    ) {
      setError('Enter a whole number of days, 1 or more.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      setCreated(
        await create({
          name: name.trim(),
          ...(project.trim() ? { project_id: project.trim() } : {}),
          ...(agent
            ? {
                principal_kind: 'agent',
                credential_kind: 'agent',
                expires_at: ends.toISOString(),
                transition_scopes: [
                  ...ALWAYS,
                  ...CHOICES.map(({ scope }) => scope).filter((scope) => allowed.includes(scope)),
                ],
              }
            : {}),
        })
      );
    } catch (cause) {
      setError(formatUserFacingError(cause, 'Could not create the key.'));
    } finally {
      setBusy(false);
    }
  }

  if (created)
    return (
      <SettingsDialog
        title="Copy your new key"
        description="T3X shows it only this once."
        closeLabel="Done"
        onClose={onClose}
      >
        <code>{created.key}</code>
        <RowButton onClick={() => void copyText(created.key, 'API key copied')}>Copy key</RowButton>
        {from && <p>The old key keeps working until you revoke it.</p>}
      </SettingsDialog>
    );

  return (
    <SettingsDialog
      title={from ? `Renew ${from.name}` : 'New API key'}
      submit={busy ? 'Creating' : 'Create key'}
      busy={busy}
      disabled={!name.trim() || (agent && !project.trim())}
      error={error}
      onSubmit={(event) => void submit(event)}
      onClose={onClose}
    >
      <SettingsField label="Key type">
        <SettingsSelect
          value={agent ? 'agent' : 'standard'}
          onChange={(event) => setAgent(event.target.value === 'agent')}
        >
          <option value="standard">Standard</option>
          <option value="agent">Agent</option>
        </SettingsSelect>
      </SettingsField>
      <SettingsField label="Key name">
        <Input
          maxLength={100}
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </SettingsField>
      <SettingsField label={agent ? 'Project ID' : 'Project ID (optional)'}>
        <Input
          placeholder={agent ? 'proj_…' : 'Empty means all repositories'}
          required={agent}
          value={project}
          onChange={(event) => setProject(event.target.value)}
        />
      </SettingsField>
      {agent && (
        <>
          <SettingsField label="Expires in (days)">
            <Input
              type="number"
              min={1}
              step={1}
              required
              value={days}
              onChange={(event) => setDays(event.target.value)}
            />
          </SettingsField>
          <fieldset>
            <legend>It can edit drafts and prepare reviews. Also allow:</legend>
            {CHOICES.map(({ scope, label }) => (
              <label key={scope}>
                <input
                  name="transition_scope"
                  type="checkbox"
                  value={scope}
                  defaultChecked={from?.transition_scopes.includes(scope)}
                />
                {label}
              </label>
            ))}
          </fieldset>
        </>
      )}
    </SettingsDialog>
  );
}
