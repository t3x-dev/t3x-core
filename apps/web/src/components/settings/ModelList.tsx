'use client';

import { Switch } from '@/components/ui/switch';
import { settingsModelLabel } from '@/domain/generationModels';
import { BrandMark } from './BrandMark';
import styles from './ModelList.module.css';
import { IconTile, RowMenu, type RowMenuItem, SettingsList, SettingsRow } from './SettingsList';

export interface ModelRow {
  model: string;
  on: boolean;
  available: boolean;
  /** Replaces the default status, such as the result of a test. */
  status?: { label: string; tone?: 'good' | 'wait' | 'bad' };
  menu?: RowMenuItem[];
}

/** The same rows for one person's models and for the models of a whole server. */
export function ModelList({
  label,
  rows,
  first,
  fallback,
  usage,
  busy,
  onSwitch,
  onFirst,
}: {
  label: string;
  rows: readonly ModelRow[];
  first: string | null;
  fallback?: string | null;
  /** Tokens used, by model. */
  usage?: ReadonlyMap<string, number>;
  busy: boolean;
  onSwitch: (model: string, on: boolean) => void;
  onFirst: (model: string) => void;
}) {
  const total = [...(usage?.values() ?? [])].reduce((sum, tokens) => sum + tokens, 0);
  return (
    <SettingsList label={label}>
      {/* The default stands first, and the others keep their own order. */}
      {[...rows]
        .sort((a, b) => Number(b.model === first) - Number(a.model === first))
        .map(({ model, on, available, status, menu = [] }) => {
          const name = settingsModelLabel(model);
          const used = usage?.get(model);
          const shown =
            status ??
            (!available
              ? { label: 'Not available' }
              : model === first
                ? { label: 'Default', tone: 'good' as const }
                : model === fallback
                  ? { label: 'If the default fails' }
                  : undefined);
          return (
            <SettingsRow
              key={model}
              icon={
                <IconTile>
                  <BrandMark name={model} />
                </IconTile>
              }
              name={name}
              detail={
                used && total
                  ? `${Math.max(1, Math.round((used / total) * 100))}% of your work`
                  : ''
              }
              status={shown?.label}
              tone={shown?.tone}
              action={
                <span className={styles.actions}>
                  <RowMenu
                    label={`Manage ${name}`}
                    disabled={busy || !available}
                    items={[
                      {
                        label: 'Make default',
                        disabled: model === first,
                        onSelect: () => onFirst(model),
                      },
                      ...menu,
                    ]}
                  />
                  <Switch
                    aria-label={name}
                    checked={on && available}
                    disabled={busy || !available || model === first}
                    title={model === first ? 'The default model is always on' : undefined}
                    onCheckedChange={(next) => onSwitch(model, next)}
                  />
                </span>
              }
            />
          );
        })}
    </SettingsList>
  );
}
