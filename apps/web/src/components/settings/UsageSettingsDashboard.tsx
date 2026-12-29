'use client';

import { type ReactNode, useState } from 'react';
import { Button } from '@/components/ui/button';
import { settingsModelLabel } from '@/domain/generationModels';
import {
  formatBytes,
  formatCount,
  formatShare,
  ofLimit,
  plural,
  share,
  tokensPerDay,
} from '@/domain/usage';
import { type AccountUsage, useAccountUsage } from '@/hooks/settings/useAccountUsage';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import { PlanCard, PlanPayments, type PlanUse, useAccountPlan, usePlanUse } from './accountPlan';
import { RowButton, SettingsGroup, SettingsList, SettingsNote, SettingsRow } from './SettingsList';
import styles from './UsageSettingsDashboard.module.css';

const RANGES = [7, 30, 90] as const;
type Bar = { id: string; label: string; amount: number; shown: string };

/** What this account uses, against the limits of its plan when there is one. */
export function UsageSettingsDashboard() {
  const { value: days, select: setDays } = useViewPreference({
    key: 't3x.usage.days',
    options: RANGES,
    defaultValue: 30,
  });
  const plan = usePlanUse();
  const account = useAccountPlan();
  const { data, error, refetch } = useAccountUsage(days);
  // Without the limits, the card says what is wrong. Numbers alone would mislead.
  if (plan === undefined) return <PlanCard />;
  return (
    <>
      <PlanCard />
      <SettingsGroup
        title={!account ? 'Usage' : account.paid ? 'Your use' : `Your use on ${account.name}`}
        main
        action={
          <select
            className={styles.range}
            aria-label="Period"
            value={days}
            onChange={(event) => setDays(Number(event.target.value) as (typeof RANGES)[number])}
          >
            {RANGES.map((range) => (
              <option key={range} value={range}>
                Last {range} days
              </option>
            ))}
          </select>
        }
      >
        {error && (
          <SettingsNote error retry={refetch}>
            {data ? 'Could not refresh usage. These numbers may be old.' : 'Could not load usage.'}
          </SettingsNote>
        )}
        {data ? (
          <UsageRows usage={data} days={days} plan={plan} />
        ) : (
          !error && <SettingsNote>Loading</SettingsNote>
        )}
      </SettingsGroup>
      <PlanPayments />
    </>
  );
}

const resetDay = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' });

function UsageRows({
  usage,
  days,
  plan,
}: {
  usage: AccountUsage;
  days: number;
  plan: PlanUse | null;
}) {
  const [open, setOpen] = useState<string>();
  const { ai, storage, connected_apps: apps, checks } = usage;
  const tokens = ai.total.input_tokens + ai.total.output_tokens;
  // A plan has a limit, not a number of tokens, so its parts are shares too.
  const aiAmount = (amount: number) =>
    plan ? formatShare(tokens ? amount / tokens : 0) : formatCount(amount);
  const requests = apps.reduce((sum, app) => sum + app.requests, 0);
  const checkCount = checks.reduce((sum, row) => sum + row.checks, 0);
  const kept = storage.repositories.filter((repository) => repository.total > 0);
  const kind = (id: 'files' | 'history' | 'chats', label: string): Bar => {
    const amount = kept.reduce((sum, repository) => sum + repository[id], 0);
    return { id, label, amount, shown: formatBytes(amount) };
  };
  const row = (
    name: string,
    detail: string,
    details: ReactNode,
    used?: number,
    status?: string
  ) => (
    <SettingsRow
      name={name}
      detail={detail}
      used={used}
      status={status}
      action={
        details && (
          <RowButton
            aria-label={`Details of ${name}`}
            aria-expanded={open === name}
            onClick={() => setOpen(open === name ? undefined : name)}
          >
            Details
          </RowButton>
        )
      }
    >
      {open === name && details && <div className={styles.details}>{details}</div>}
    </SettingsRow>
  );

  return (
    <SettingsList label="Usage" columns="summary">
      {plan?.ai?.today !== undefined &&
        row(
          'AI today',
          `${formatShare(plan.ai.today)} of the limit`,
          null,
          plan.ai.today,
          'Resets every day'
        )}
      {row(
        plan ? 'AI this month' : 'AI tokens',
        plan
          ? plan.ai
            ? `${formatShare(plan.ai.month)} of the limit`
            : 'Not available right now'
          : formatCount(tokens),
        ai.total.requests > 0 && (
          <>
            <Days
              label={`${plan ? 'AI use' : 'Tokens'}, last ${days} days`}
              values={tokensPerDay(ai.summary, days)}
              shown={aiAmount}
            />
            <Bars
              title="By repository"
              bars={ai.by_project.map((project) => {
                const amount = project.input_tokens + project.output_tokens;
                return {
                  id: project.project_id ?? '',
                  label: project.name ?? 'Outside a repository',
                  amount,
                  shown: aiAmount(amount),
                };
              })}
            />
            <Bars
              title="By model"
              bars={ai.by_model.map((model) => ({
                id: model.model,
                label: settingsModelLabel(model.model),
                amount: model.input_tokens + model.output_tokens,
                shown: aiAmount(model.input_tokens + model.output_tokens),
              }))}
            />
          </>
        ),
        plan?.ai?.month,
        plan?.ai && `Resets ${resetDay.format(new Date(plan.ai.resets))}`
      )}
      {plan
        ? row(
            'Private repositories',
            ofLimit(plan.privateRepositories, (value) => value.toLocaleString('en')),
            null,
            share(plan.privateRepositories)
          )
        : row(
            'Repositories',
            storage.repositories
              .filter((repository) => !repository.deleted)
              .length.toLocaleString('en'),
            null
          )}
      {plan?.people &&
        row('People you share with', ofLimit(plan.people, String), null, share(plan.people))}
      {row(
        'Storage',
        plan ? ofLimit(plan.storage, formatBytes) : formatBytes(storage.total),
        storage.total > 0 && (
          <>
            <Bars
              title="By type"
              bars={[kind('files', 'Files'), kind('history', 'History'), kind('chats', 'Chats')]}
            />
            <Bars
              title="By repository"
              bars={kept.map((repository) => ({
                id: repository.project_id,
                label: repository.deleted ? `${repository.name} (deleted)` : repository.name,
                amount: repository.total,
                shown: formatBytes(repository.total),
              }))}
            />
          </>
        ),
        plan ? share(plan.storage) : undefined
      )}
      {row(
        'Connected AI apps',
        requests ? plural(requests, 'request') : 'None',
        requests > 0 && (
          <>
            <Bars
              title="By app"
              bars={apps.map((app) => ({
                id: app.key_id,
                label: app.name ?? app.client_id ?? 'Removed app',
                amount: app.requests,
                shown: app.requests.toLocaleString('en'),
              }))}
            />
            <p>These apps use your own AI plan, not T3X AI.</p>
          </>
        )
      )}
      {row(
        'Checks and runs',
        checkCount ? checkCount.toLocaleString('en') : 'None',
        checkCount > 0 && (
          <Bars
            title="By repository"
            bars={checks.map((project) => ({
              id: project.project_id,
              label: project.name,
              amount: project.checks,
              shown: project.checks.toLocaleString('en'),
            }))}
          />
        )
      )}
    </SettingsList>
  );
}

function Days({
  label,
  values,
  shown,
}: {
  label: string;
  values: readonly number[];
  shown: (value: number) => string;
}) {
  const most = Math.max(1, ...values);
  return (
    <section>
      <h2>{label}</h2>
      <div
        className={styles.days}
        role="img"
        aria-label={`Oldest first: ${values.map(shown).join(', ')}`}
      >
        {values.map((value, index) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: a bar is its day
            key={index}
            title={shown(value)}
            style={{ height: `${(value / most) * 100}%` }}
          />
        ))}
      </div>
    </section>
  );
}

const SHOWN = 8;

/** Largest first. A long list shows the first rows, and the rest on request. */
function Bars({ title, bars }: { title: string; bars: readonly Bar[] }) {
  const [all, setAll] = useState(false);
  const sorted = [...bars].sort((a, b) => b.amount - a.amount);
  const most = Math.max(1, sorted[0]?.amount ?? 0);
  if (bars.length === 0) return null;
  return (
    <section>
      <h2>{title}</h2>
      <ul className={styles.bars}>
        {(all ? sorted : sorted.slice(0, SHOWN)).map((bar) => (
          <li key={bar.id}>
            <span title={bar.label}>{bar.label}</span>
            <span className={styles.track} aria-hidden="true">
              <span style={{ width: `${(bar.amount / most) * 100}%` }} />
            </span>
            <span>{bar.shown}</span>
          </li>
        ))}
      </ul>
      {bars.length > SHOWN && !all && (
        <Button size="sm" variant="ghost" onClick={() => setAll(true)}>
          Show all {bars.length}
        </Button>
      )}
    </section>
  );
}
