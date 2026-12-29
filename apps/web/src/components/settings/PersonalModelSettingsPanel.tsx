'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useDeploymentCapabilities } from '@/components/deployment/DeploymentCapabilitiesProvider';
import { safeAuthCallbackUrl } from '@/domain/authCallback';
import { formatUserFacingError } from '@/domain/format/errors';
import { useAccountUsage } from '@/hooks/settings/useAccountUsage';
import {
  getPersonalModelRecovery,
  type PersonalModelPreferences,
  usePersonalModelPreferences,
} from '@/hooks/settings/usePersonalModelPreferences';
import { useRowAction } from '@/hooks/settings/useRowAction';
import { buildReturnTo } from '@/utils/navigationReturn';
import { useAccountPlan } from './accountPlan';
import { ModelAccessSettingsPanel } from './ModelAccessSettingsPanel';
import { ModelList } from './ModelList';
import { SettingsGroup, SettingsNote } from './SettingsList';

/** A server without accounts has one list of models, for everyone. */
export function AiModelsSettings() {
  const local = process.env.NEXT_PUBLIC_AUTH_DISABLED?.toLowerCase() === 'true';
  return local ? <ModelAccessSettingsPanel title="Models" main /> : <PersonalModelSettingsPanel />;
}

function PersonalModelSettingsPanel() {
  const { data, loading, error, retry, save } = usePersonalModelPreferences();
  const { busy, run } = useRowAction();
  const usage = useAccountUsage(30).data;
  const plan = useAccountPlan();

  function change(next: Partial<PersonalModelPreferences>, model: string) {
    if (!data) return;
    const merged = { ...data, ...next };
    void run(
      model,
      () =>
        save({
          compose_default: merged.compose_default,
          fallback_model: merged.fallback_model,
          quick_switcher: merged.quick_switcher.map(({ model: id, visible }) => ({
            model: id,
            visible,
          })),
        }),
      'Saved',
      'Could not save. Your models did not change.'
    );
  }
  const visible = (model: string, on: boolean) =>
    data?.quick_switcher.map((row) => (row.model === model ? { ...row, visible: on } : row)) ?? [];

  return (
    <SettingsGroup title="Models" main>
      {data ? (
        <ModelList
          label="Models"
          first={data.compose_default}
          fallback={data.fallback_model}
          usage={
            usage
              ? new Map(
                  usage.ai.by_model.map((row) => [row.model, row.input_tokens + row.output_tokens])
                )
              : undefined
          }
          busy={busy !== null}
          rows={data.quick_switcher.map((row) => ({
            model: row.model,
            on: row.visible,
            available: row.available,
            menu: [
              {
                label: 'Use if the default fails',
                disabled: row.model === data.fallback_model || row.model === data.compose_default,
                onSelect: () => change({ fallback_model: row.model }, row.model),
              },
            ],
          }))}
          onSwitch={(model, on) => change({ quick_switcher: visible(model, on) }, model)}
          onFirst={(model) =>
            change({ compose_default: model, quick_switcher: visible(model, true) }, model)
          }
        />
      ) : loading ? (
        <SettingsNote>Loading</SettingsNote>
      ) : (
        <ModelsRecovery error={error} retry={() => void retry()} />
      )}
      {plan && <SettingsNote>Stronger models use the limit faster.</SettingsNote>}
    </SettingsGroup>
  );
}

function ModelsRecovery({ error, retry }: { error: unknown; retry: () => void }) {
  const params = useSearchParams();
  const { capabilities, status } = useDeploymentCapabilities();
  const recovery = getPersonalModelRecovery(error);
  if (recovery === 'forbidden')
    return <SettingsNote error>This account cannot choose models.</SettingsNote>;
  if (recovery !== 'sign-in')
    return (
      <SettingsNote error retry={retry}>
        {formatUserFacingError(error, 'Could not load your models.')}
      </SettingsNote>
    );
  const back = safeAuthCallbackUrl(buildReturnTo('/settings/providers', params?.toString()));
  const canSignIn =
    status === 'ready' &&
    capabilities.identity.mode === 'local' &&
    capabilities.identity.auth_operations.includes('sign_in');
  return (
    <SettingsNote error>
      Sign in to choose your models.
      {canSignIn && (
        <Link href={`/login?${new URLSearchParams({ callbackUrl: back })}`}>Sign in</Link>
      )}
    </SettingsNote>
  );
}
