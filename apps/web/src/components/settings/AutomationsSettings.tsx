'use client';

import { Webhook } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { AlertDialog } from '@/components/ui/alert-dialog';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { formatUserFacingError } from '@/domain/format/errors';
import { useProjectDetail } from '@/hooks/projects/useProjectDetail';
import { useAutomations } from '@/hooks/settings/useAutomations';
import { copyText, useRowAction } from '@/hooks/settings/useRowAction';
import { useWebhookCommands } from '@/hooks/webhooks/useWebhookCommands';
import palette from '@/styles/management-palette.module.css';
import type {
  CreateWebhookInput,
  UpdateWebhookInput,
  WebhookData,
  WebhookWithSecret,
} from '@/types/api';
import {
  IconTile,
  RowButton,
  RowMenu,
  SettingsDialog,
  SettingsGroup,
  SettingsList,
  SettingsNote,
  SettingsRow,
  type Tone,
} from './SettingsList';
import { WebhookForm } from './WebhookForm';
import styles from './WebhookForm.module.css';

const words = (event: string) => (event === '*' ? 'every event' : event.replaceAll(/[._]/g, ' '));

/** The webhooks of every repository, in one list. */
export function AutomationsSettings() {
  const scope = useSearchParams().get('project')?.trim() ?? '';
  const { data, error, isLoading, refetch } = useAutomations();
  const scoped = useProjectDetail(scope || null, true).project;
  const webhooksApi = useWebhookCommands();
  const { busy, run } = useRowAction();
  const [editor, setEditor] = useState<{ webhook: WebhookData | null } | null>(null);
  const [removing, setRemoving] = useState<{
    id: string;
    name: string;
    run: () => Promise<void>;
  }>();
  const [renewing, setRenewing] = useState<{ id: string; name: string }>();
  const [created, setCreated] = useState<WebhookWithSecret>();
  // T3X keeps no list of deliveries, so a test only says how it went while this page is open.
  const [tests, setTests] = useState<Record<string, { label: string; tone: Tone }>>({});

  const inScope = ({ project_id }: { project_id: string | null }) => !scope || project_id === scope;
  const webhooks = data?.webhooks.filter(inScope) ?? [];
  const known = (id: string | null) => data?.projects.find((row) => row.project_id === id);
  const project = (id: string | null) =>
    id ? (known(id)?.name ?? (id === scope ? scoped?.name : undefined) ?? id) : 'All repositories';
  const canEdit = (id: string | null) => id === null || known(id)?.can_edit === true;
  // Without a repository in view, the form offers only the ones this person can edit.
  const canCreate = scope ? scoped !== null && scoped.canEdit !== false : data !== null;

  const change = (id: string, action: () => Promise<unknown>, done: string) =>
    run(id, () => action().then(refetch), done, 'Could not change this webhook.');

  async function test(webhook: WebhookData) {
    const id = webhook.webhook_id;
    setTests((current) => {
      const { [id]: _, ...rest } = current;
      return rest;
    });
    await run(
      id,
      async () => {
        const { ok, status } = await webhooksApi.testWebhook(id);
        setTests((current) => ({
          ...current,
          [id]: ok
            ? { label: 'Test arrived', tone: 'good' }
            : { label: `Test failed (${status})`, tone: 'bad' },
        }));
      },
      '',
      'Could not send the test.'
    );
  }

  return (
    <SettingsGroup
      title="Webhooks"
      main
      action={
        canCreate && (
          <RowButton variant="default" onClick={() => setEditor({ webhook: null })}>
            New webhook
          </RowButton>
        )
      }
    >
      {error ? (
        <SettingsNote error retry={refetch}>
          {formatUserFacingError(error, 'Could not load your webhooks.')}
        </SettingsNote>
      ) : !data ? (
        <SettingsNote>{isLoading ? 'Loading' : 'Not available'}</SettingsNote>
      ) : webhooks.length === 0 ? (
        <SettingsNote>
          No webhooks yet. A webhook tells another tool when something happens here.
        </SettingsNote>
      ) : (
        <SettingsList label="Webhooks">
          {webhooks.map((webhook) => {
            const id = webhook.webhook_id;
            const name = URL.parse(webhook.url)?.host ?? webhook.url;
            const result =
              tests[id] ??
              (webhook.signed ? undefined : { label: 'Needs a new secret', tone: 'bad' as const });
            return (
              <SettingsRow
                key={id}
                icon={
                  <IconTile>
                    <Webhook />
                  </IconTile>
                }
                name={<span title={webhook.url}>{name}</span>}
                detail={project(webhook.project_id)}
                title={`Sends ${webhook.events.map(words).join(', ')} to ${webhook.url}`}
                status={result?.label ?? (webhook.active ? 'On' : 'Off')}
                tone={result?.tone ?? (webhook.active ? 'good' : undefined)}
                action={
                  canEdit(webhook.project_id) && (
                    <RowMenu
                      label={`Manage ${name}`}
                      disabled={busy === id}
                      items={[
                        { label: 'Edit', onSelect: () => setEditor({ webhook }) },
                        {
                          label: 'Send test',
                          disabled: !webhook.active || !webhook.signed,
                          onSelect: () => void test(webhook),
                        },
                        { label: 'New secret', onSelect: () => setRenewing({ id, name }) },
                        {
                          label: webhook.active ? 'Turn off' : 'Turn on',
                          onSelect: () =>
                            void change(
                              id,
                              () => webhooksApi.updateWebhook(id, { active: !webhook.active }),
                              `${name} is ${webhook.active ? 'off' : 'on'}`
                            ),
                        },
                        {
                          label: 'Delete',
                          danger: true,
                          onSelect: () =>
                            setRemoving({ id, name, run: () => webhooksApi.deleteWebhook(id) }),
                        },
                      ]}
                    />
                  )
                }
              />
            );
          })}
        </SettingsList>
      )}

      {editor && (
        <WebhookEditor
          webhook={editor.webhook}
          scope={scope}
          onSaved={refetch}
          onCreated={setCreated}
          onClose={() => setEditor(null)}
        />
      )}
      {created && (
        <SettingsDialog
          title="Copy the secret"
          description="The other tool uses it to check that a message is from T3X. T3X shows it only this once."
          closeLabel="Done"
          onClose={() => setCreated(undefined)}
        >
          <code>{created.secret}</code>
          <RowButton onClick={() => void copyText(created.secret, 'Secret copied')}>
            Copy secret
          </RowButton>
        </SettingsDialog>
      )}
      {renewing && (
        <AlertDialog
          open
          contentClassName={palette.scope}
          title={`Make a new secret for ${renewing.name}?`}
          description="The old one stops at once. The other tool refuses messages until it has the new one."
          confirmLabel="Make new secret"
          onOpenChange={(open) => !open && setRenewing(undefined)}
          onConfirm={() => {
            setRenewing(undefined);
            void change(
              renewing.id,
              () => webhooksApi.renewWebhookSecret(renewing.id).then(setCreated),
              ''
            );
          }}
        />
      )}
      {removing && (
        <AlertDialog
          open
          contentClassName={palette.scope}
          title={`Delete ${removing.name}?`}
          description="It stops at once. This cannot be undone."
          confirmLabel="Delete"
          variant="destructive"
          onOpenChange={(open) => !open && setRemoving(undefined)}
          onConfirm={() => {
            setRemoving(undefined);
            void change(removing.id, removing.run, `${removing.name} deleted`);
          }}
        />
      )}
    </SettingsGroup>
  );
}

function WebhookEditor({
  webhook,
  scope,
  onSaved,
  onCreated,
  onClose,
}: {
  webhook: WebhookData | null;
  scope: string;
  onSaved: () => void;
  onCreated: (webhook: WebhookWithSecret) => void;
  onClose: () => void;
}) {
  const local = process.env.NEXT_PUBLIC_AUTH_DISABLED?.toLowerCase() === 'true';
  const webhooksApi = useWebhookCommands();
  const [projectId, setProjectId] = useState(webhook?.project_id ?? scope);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const asksProject = !webhook && !scope;

  async function save(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      onSaved();
      onClose();
    } catch (cause) {
      setError(formatUserFacingError(cause, 'Could not save. Check the fields and try again.'));
      setBusy(false);
    }
  }

  return (
    <Sheet open onOpenChange={(open) => !open && !busy && onClose()}>
      <SheetContent className={`${palette.scope} ${styles.drawer}`}>
        <SheetTitle>{webhook ? 'Edit' : 'New'} webhook</SheetTitle>
        <SheetDescription className="sr-only">When it starts, and what it does.</SheetDescription>
        <WebhookForm
          webhook={webhook}
          projectSelection={
            asksProject ? { value: projectId, onChange: setProjectId, required: !local } : undefined
          }
          loading={busy}
          error={error}
          onCancel={onClose}
          onSubmit={(input) =>
            save(() =>
              webhook
                ? webhooksApi.updateWebhook(webhook.webhook_id, input as UpdateWebhookInput)
                : webhooksApi
                    .createWebhook({
                      ...(input as CreateWebhookInput),
                      project_id: projectId || undefined,
                    })
                    .then(onCreated)
            )
          }
        />
      </SheetContent>
    </Sheet>
  );
}
