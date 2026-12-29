'use client';

import { isRecipeStepAvailable, isRecipeTriggerAvailable } from '@t3x-dev/api-client';
import { Webhook, Zap } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { AlertDialog } from '@/components/ui/alert-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { formatUserFacingError } from '@/domain/format/errors';
import { useProjectDetail } from '@/hooks/projects/useProjectDetail';
import { useRecipeCommands } from '@/hooks/recipes/useRecipeCommands';
import { useAutomations } from '@/hooks/settings/useAutomations';
import { useRowAction } from '@/hooks/settings/useRowAction';
import { useWebhookCommands } from '@/hooks/webhooks/useWebhookCommands';
import palette from '@/styles/management-palette.module.css';
import type {
  CreateRecipeInput,
  CreateWebhookInput,
  Recipe,
  UpdateRecipeInput,
  UpdateWebhookInput,
  WebhookData,
} from '@/types/api';
import { RecipeForm } from './RecipeForm';
import styles from './RecipeForm.module.css';
import {
  IconTile,
  RowButton,
  RowMenu,
  SettingsGroup,
  SettingsList,
  SettingsNote,
  SettingsRow,
  type Tone,
} from './SettingsList';
import { WebhookForm } from './WebhookForm';

type Editor =
  | { kind: 'recipe'; recipe: Recipe | null }
  | { kind: 'webhook'; webhook: WebhookData | null };

const STEPS: Record<string, string> = {
  send_webhook: 'send a webhook',
  run_eval: 'run validation',
  export_report: 'export a report',
};
const words = (event: string) => (event === '*' ? 'every event' : event.replaceAll(/[._]/g, ' '));

/** What T3X does by itself: recipes and webhooks, from every repository, in one list. */
export function AutomationsSettings() {
  const scope = useSearchParams().get('project')?.trim() ?? '';
  const { data, error, isLoading, refetch } = useAutomations();
  const scoped = useProjectDetail(scope || null, true).project;
  const recipesApi = useRecipeCommands();
  const webhooksApi = useWebhookCommands();
  const { busy, run } = useRowAction();
  const [editor, setEditor] = useState<Editor | null>(null);
  const [removing, setRemoving] = useState<{
    id: string;
    name: string;
    run: () => Promise<void>;
  }>();
  // T3X keeps no list of deliveries, so a test only says how it went while this page is open.
  const [tests, setTests] = useState<Record<string, { label: string; tone: Tone }>>({});

  const inScope = ({ project_id }: { project_id: string | null }) => !scope || project_id === scope;
  const recipes = data?.recipes.filter(inScope) ?? [];
  const webhooks = data?.webhooks.filter(inScope) ?? [];
  const known = (id: string | null) => data?.projects.find((row) => row.project_id === id);
  const project = (id: string | null) =>
    id ? (known(id)?.name ?? (id === scope ? scoped?.name : undefined) ?? id) : 'All repositories';
  const canEdit = (id: string | null) => id === null || known(id)?.can_edit === true;
  // Without a repository in view, the form offers only the ones this person can edit.
  const canCreate = scope ? scoped !== null && scoped.canEdit !== false : data !== null;

  const change = (id: string, action: () => Promise<unknown>, done: string) =>
    run(id, () => action().then(refetch), done, 'Could not change this automation.');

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
      title="Automations"
      main
      action={
        canCreate && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <RowButton variant="default">New automation</RowButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className={palette.scope}>
              <DropdownMenuItem onSelect={() => setEditor({ kind: 'recipe', recipe: null })}>
                Recipe
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setEditor({ kind: 'webhook', webhook: null })}>
                Webhook
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )
      }
    >
      {error ? (
        <SettingsNote error retry={refetch}>
          {formatUserFacingError(error, 'Could not load your automations.')}
        </SettingsNote>
      ) : !data ? (
        <SettingsNote>{isLoading ? 'Loading' : 'Not available'}</SettingsNote>
      ) : recipes.length + webhooks.length === 0 ? (
        <SettingsNote>No automations yet.</SettingsNote>
      ) : (
        <SettingsList label="Automations">
          {recipes.map((recipe) => {
            const starts =
              isRecipeTriggerAvailable(recipe.trigger.event) &&
              recipe.steps.every(isRecipeStepAvailable);
            return (
              <SettingsRow
                key={recipe.id}
                icon={
                  <IconTile>
                    <Zap />
                  </IconTile>
                }
                name={recipe.name}
                detail={project(recipe.project_id)}
                title={`When ${words(recipe.trigger.event)}: ${recipe.steps
                  .map(({ action }) => STEPS[action] ?? words(action))
                  .join(', ')}`}
                status={!recipe.enabled ? 'Off' : starts ? 'On' : 'Cannot start'}
                tone={!recipe.enabled ? undefined : starts ? 'good' : 'bad'}
                action={
                  canEdit(recipe.project_id) && (
                    <RowMenu
                      label={`Manage ${recipe.name}`}
                      disabled={busy === recipe.id}
                      items={[
                        { label: 'Edit', onSelect: () => setEditor({ kind: 'recipe', recipe }) },
                        {
                          label: recipe.enabled ? 'Turn off' : 'Turn on',
                          onSelect: () =>
                            void change(
                              recipe.id,
                              () =>
                                recipesApi.updateRecipe(recipe.project_id, recipe.id, {
                                  enabled: !recipe.enabled,
                                }),
                              `${recipe.name} is ${recipe.enabled ? 'off' : 'on'}`
                            ),
                        },
                        {
                          label: 'Delete',
                          danger: true,
                          onSelect: () =>
                            setRemoving({
                              id: recipe.id,
                              name: recipe.name,
                              run: () => recipesApi.deleteRecipe(recipe.project_id, recipe.id),
                            }),
                        },
                      ]}
                    />
                  )
                }
              />
            );
          })}
          {webhooks.map((webhook) => {
            const id = webhook.webhook_id;
            const name = URL.parse(webhook.url)?.host ?? webhook.url;
            const result = tests[id];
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
                        { label: 'Edit', onSelect: () => setEditor({ kind: 'webhook', webhook }) },
                        {
                          label: 'Send test',
                          disabled: !webhook.active,
                          onSelect: () => void test(webhook),
                        },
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
        <AutomationEditor
          editor={editor}
          scope={scope}
          projectName={project}
          onSaved={refetch}
          onClose={() => setEditor(null)}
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

function AutomationEditor({
  editor,
  scope,
  projectName,
  onSaved,
  onClose,
}: {
  editor: Editor;
  scope: string;
  projectName: (id: string | null) => string;
  onSaved: () => void;
  onClose: () => void;
}) {
  const local = process.env.NEXT_PUBLIC_AUTH_DISABLED?.toLowerCase() === 'true';
  const recipesApi = useRecipeCommands();
  const webhooksApi = useWebhookCommands();
  const existing = editor.kind === 'recipe' ? editor.recipe : editor.webhook;
  const [projectId, setProjectId] = useState(existing?.project_id ?? scope);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const asksProject = !existing && !scope;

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
        <SheetTitle>
          {existing ? 'Edit' : 'New'} {editor.kind}
        </SheetTitle>
        <SheetDescription className="sr-only">When it starts, and what it does.</SheetDescription>
        {editor.kind === 'recipe' ? (
          <RecipeForm
            recipe={editor.recipe}
            projectName={projectName(projectId)}
            projectSelection={
              asksProject ? { value: projectId, onChange: setProjectId } : undefined
            }
            loading={busy}
            error={error}
            onCancel={onClose}
            onSubmit={(input) =>
              save(() =>
                editor.recipe
                  ? recipesApi.updateRecipe(
                      editor.recipe.project_id,
                      editor.recipe.id,
                      input as UpdateRecipeInput
                    )
                  : recipesApi.createRecipe(projectId, input as CreateRecipeInput)
              )
            }
          />
        ) : (
          <WebhookForm
            webhook={editor.webhook}
            projectSelection={
              asksProject
                ? { value: projectId, onChange: setProjectId, required: !local }
                : undefined
            }
            loading={busy}
            error={error}
            onCancel={onClose}
            onSubmit={(input) =>
              save(() =>
                editor.webhook
                  ? webhooksApi.updateWebhook(
                      editor.webhook.webhook_id,
                      input as UpdateWebhookInput
                    )
                  : webhooksApi.createWebhook({
                      ...(input as CreateWebhookInput),
                      project_id: projectId || undefined,
                    })
              )
            }
          />
        )}
      </SheetContent>
    </Sheet>
  );
}
