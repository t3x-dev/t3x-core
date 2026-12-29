'use client';

import { useState } from 'react';
import { formatUserFacingError } from '@/domain/format/errors';
import { settingsModelLabel } from '@/domain/generationModels';
import { useModelAccessSettings } from '@/hooks/providers/useModelAccessSettings';
import { useProviderCommands } from '@/hooks/providers/useProviderCommands';
import { useRowAction } from '@/hooks/settings/useRowAction';
import type { ModelAccessConfig, ProviderInfo, TestConnectionResult } from '@/types/providers';
import { ModelList } from './ModelList';
import {
  RowButton,
  SettingsDialog,
  SettingsField,
  SettingsGroup,
  SettingsList,
  SettingsNote,
  SettingsRow,
  SettingsSelect,
} from './SettingsList';

type Task = keyof ModelAccessConfig['task_defaults'];
const TASKS: Record<Task, string> = {
  compose: 'Chat and writing',
  extraction: 'Reading sources',
  validation: 'Checking',
};
const FEATURED = [
  'claude-sonnet-4-6',
  'gpt-6.3-astra',
  'gpt-5.4',
  'gemini-2.5-pro',
  'claude-haiku-4-5-20251001',
];

/** Model name to the provider that answers for it. Shows the main models when it knows them. */
function offeredModels(providers: readonly ProviderInfo[]): Map<string, string> {
  const all = new Map(
    providers.flatMap((provider) =>
      (provider.available_models ?? []).map((model) => [model, provider.id] as const)
    )
  );
  const featured = FEATURED.filter((model) => all.has(model));
  const shown = featured.length ? featured : [...all.keys()].slice(0, 4);
  return new Map(shown.map((model) => [model, all.get(model) ?? '']));
}

/** Turning a model off also takes it out of every task that used it. */
function withModels(config: ModelAccessConfig, enabled: string[]): ModelAccessConfig {
  const keep = (model: string | null) => (model && enabled.includes(model) ? model : null);
  return {
    enabled_models: enabled,
    default_model: keep(config.default_model) ?? enabled[0],
    task_defaults: Object.fromEntries(
      Object.entries(config.task_defaults).map(([task, choice]) => [
        task,
        {
          primary_model: keep(choice.primary_model) ?? enabled[0],
          fallback_model: keep(choice.fallback_model),
        },
      ])
    ) as ModelAccessConfig['task_defaults'],
  };
}

function testStatus(result: TestConnectionResult | 'loading' | undefined) {
  if (!result) return undefined;
  if (result === 'loading') return { label: 'Testing' };
  return result.ok
    ? { label: 'Working', tone: 'good' as const }
    : { label: 'Not working', tone: 'bad' as const };
}

/** The models that everyone on this server can use. */
export function ModelAccessSettingsPanel({ title, main }: { title: string; main?: boolean }) {
  const { providers, config, loading, error, retry, save } = useModelAccessSettings();
  const { runProviderConnectionTest } = useProviderCommands();
  const { busy, run } = useRowAction();
  const [tests, setTests] = useState<Record<string, TestConnectionResult | 'loading'>>({});
  const [task, setTask] = useState<Task | null>(null);
  const models = offeredModels(providers);

  const change = (next: ModelAccessConfig) =>
    run('models', () => save(next), 'Saved', 'Could not save. The models did not change.');

  async function test(provider: string) {
    setTests((current) => ({ ...current, [provider]: 'loading' }));
    let result: TestConnectionResult;
    try {
      result = await runProviderConnectionTest(provider);
    } catch (cause) {
      result = { ok: false, error: formatUserFacingError(cause, 'The test did not finish.') };
    }
    setTests((current) => ({ ...current, [provider]: result }));
  }

  if (!config)
    return (
      <SettingsGroup title={title} main={main}>
        {loading ? (
          <SettingsNote>Loading</SettingsNote>
        ) : (
          <SettingsNote error retry={() => void retry()}>
            {formatUserFacingError(error, 'Could not load the models.')}
          </SettingsNote>
        )}
      </SettingsGroup>
    );

  const enabled = config.enabled_models;
  const providersInUse = [
    ...new Set(enabled.map((model) => models.get(model)).filter((id) => id !== undefined)),
  ];
  const problems = Object.values(tests).flatMap((result) =>
    result !== 'loading' && !result.ok
      ? [formatUserFacingError(result.error, 'The test did not pass.')]
      : []
  );
  return (
    <>
      <SettingsGroup
        title={title}
        main={main}
        action={
          <RowButton
            disabled={!providersInUse.length || Object.values(tests).includes('loading')}
            onClick={() => void Promise.all(providersInUse.map(test))}
          >
            Test connections
          </RowButton>
        }
      >
        {models.size ? (
          <ModelList
            label={title}
            first={config.default_model}
            busy={busy !== null}
            rows={[...models].map(([model, provider]) => ({
              model,
              on: enabled.includes(model),
              available: true,
              status: testStatus(tests[provider]),
              menu: [{ label: 'Test connection', onSelect: () => void test(provider) }],
            }))}
            onSwitch={(model, on) =>
              void change(
                withModels(
                  config,
                  on ? [...enabled, model] : enabled.filter((other) => other !== model)
                )
              )
            }
            onFirst={(model) =>
              void change({
                ...config,
                enabled_models: [...new Set([...enabled, model])],
                default_model: model,
              })
            }
          />
        ) : (
          <SettingsNote>No models yet. Add a key under Server AI keys.</SettingsNote>
        )}
        {[...new Set(problems)].map((problem) => (
          <SettingsNote key={problem} error>
            {problem}
          </SettingsNote>
        ))}
      </SettingsGroup>

      <SettingsGroup title="Model for each task">
        <SettingsList label="Model for each task" columns="facts">
          {(Object.keys(TASKS) as Task[]).map((id) => {
            const { primary_model, fallback_model } = config.task_defaults[id];
            return (
              <SettingsRow
                key={id}
                name={TASKS[id]}
                detail={[primary_model, fallback_model]
                  .filter((model) => model !== null)
                  .map(settingsModelLabel)
                  .join(', then ')}
                action={
                  <RowButton
                    aria-label={`Change model for ${TASKS[id].toLowerCase()}`}
                    onClick={() => setTask(id)}
                  >
                    Change
                  </RowButton>
                }
              />
            );
          })}
        </SettingsList>
      </SettingsGroup>

      {task && (
        <TaskDialog
          name={TASKS[task]}
          choice={config.task_defaults[task]}
          models={[...models.keys()].filter((model) => enabled.includes(model))}
          busy={busy !== null}
          onClose={() => setTask(null)}
          onSave={async (choice) => {
            const saved = await change({
              ...config,
              task_defaults: { ...config.task_defaults, [task]: choice },
            });
            if (saved) setTask(null);
          }}
        />
      )}
    </>
  );
}

type Choice = ModelAccessConfig['task_defaults'][Task];

function TaskDialog({
  name,
  choice,
  models,
  busy,
  onClose,
  onSave,
}: {
  name: string;
  choice: Choice;
  models: string[];
  busy: boolean;
  onClose: () => void;
  onSave: (choice: Choice) => Promise<void>;
}) {
  const [draft, setDraft] = useState(choice);
  const options = (current: string | null) =>
    [...new Set([...(current ? [current] : []), ...models])].map((model) => (
      <option key={model} value={model}>
        {settingsModelLabel(model)}
      </option>
    ));
  return (
    <SettingsDialog
      title={name}
      submit="Save"
      busy={busy}
      onSubmit={() => void onSave(draft)}
      onClose={onClose}
    >
      <SettingsField label="Model">
        <SettingsSelect
          value={draft.primary_model}
          onChange={(event) => setDraft({ ...draft, primary_model: event.target.value })}
        >
          {options(draft.primary_model)}
        </SettingsSelect>
      </SettingsField>
      <SettingsField label="If it fails">
        <SettingsSelect
          value={draft.fallback_model ?? ''}
          onChange={(event) => setDraft({ ...draft, fallback_model: event.target.value || null })}
        >
          <option value="">Stop</option>
          {options(draft.fallback_model)}
        </SettingsSelect>
      </SettingsField>
    </SettingsDialog>
  );
}
