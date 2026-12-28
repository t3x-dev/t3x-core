'use client';

import { useState } from 'react';
import { ItemList, ItemRow, PageNumbers, PageTitle } from '@/components/page/PageLayout';
import { Button } from '@/components/ui/button';
import { formatBytes, formatCount, plural, tokensPerDay } from '@/domain/usage';
import { type AccountUsage, useAccountUsage } from '@/hooks/settings/useAccountUsage';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import styles from './UsageSettingsDashboard.module.css';

const RANGES = [7, 30, 90] as const;
type Bar = { id: string; label: string; amount: number; shown: string };

/** What this account uses. A server that people run themselves has no limits. */
export function UsageSettingsDashboard() {
  const { value: days, select: setDays } = useViewPreference({
    key: 't3x.usage.days',
    options: RANGES,
    defaultValue: 30,
  });
  const { data, error, isLoading, refetch } = useAccountUsage(days);
  return (
    <div className={styles.page}>
      <PageTitle
        title="Usage"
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
      />
      {error && (
        <div className={styles.error} role="alert">
          {data ? 'Could not refresh usage. These numbers may be old.' : 'Could not load usage.'}
          <Button size="sm" variant="outline" disabled={isLoading} onClick={() => refetch()}>
            Try again
          </Button>
        </div>
      )}
      {data ? <UsageDetails usage={data} days={days} /> : isLoading && <output>Loading</output>}
    </div>
  );
}

function UsageDetails({ usage, days }: { usage: AccountUsage; days: number }) {
  const [open, setOpen] = useState<string | undefined>('T3X AI');
  const { ai, storage, connected_apps: apps, checks } = usage;
  const tokens = ai.total.input_tokens + ai.total.output_tokens;
  const requests = apps.reduce((sum, app) => sum + app.requests, 0);
  const checkCount = checks.reduce((sum, row) => sum + row.checks, 0);
  const kept = storage.repositories.filter((repository) => repository.total > 0);
  const kind = (id: 'files' | 'history' | 'chats', label: string): Bar => {
    const amount = kept.reduce((sum, repository) => sum + repository[id], 0);
    return { id, label, amount, shown: formatBytes(amount) };
  };
  const row = (name: string, used: number, value: string, who: string) => ({
    name,
    value: used ? value : 'None',
    quiet: !used,
    who: used ? who : undefined,
    // A row with nothing in it has nothing to open.
    onOpen: used ? () => setOpen(open === name ? undefined : name) : undefined,
    open: used > 0 && open === name,
  });
  const repositories = (count: number) => plural(count, 'repository', 'repositories');
  const aiRepositories = ai.by_project.filter((project) => project.project_id !== null);

  return (
    <>
      <PageNumbers
        items={[
          { label: 'AI tokens', value: formatCount(tokens) },
          { label: 'Storage', value: formatBytes(storage.total) },
          {
            label: 'Repositories',
            value: storage.repositories.filter((repository) => !repository.deleted).length,
          },
          { label: 'Connected app requests', value: formatCount(requests) },
        ]}
      />
      <ItemList label="Usage" columns={['Name', 'Used', 'Where', 'Status', '']}>
        <ItemRow
          {...row(
            'T3X AI',
            ai.total.requests,
            `${formatCount(tokens)} tokens, ${plural(ai.total.requests, 'request')}`,
            repositories(aiRepositories.length)
          )}
        >
          <div className={styles.details}>
            <Days label={`Tokens, last ${days} days`} values={tokensPerDay(ai.summary, days)} />
            <Bars
              title="By repository"
              bars={ai.by_project.map((project) => {
                const amount = project.input_tokens + project.output_tokens;
                return {
                  id: project.project_id ?? '',
                  label: project.name ?? 'Outside a repository',
                  amount,
                  shown: formatCount(amount),
                };
              })}
            />
            <Bars
              title="By model"
              bars={ai.by_model.map((model) => ({
                id: model.model,
                label: model.model,
                amount: model.input_tokens + model.output_tokens,
                shown: `${formatCount(model.input_tokens)} in, ${formatCount(model.output_tokens)} out`,
              }))}
            />
          </div>
        </ItemRow>
        <ItemRow
          {...row(
            'Storage',
            storage.total,
            `${formatBytes(storage.total)} now`,
            repositories(kept.length)
          )}
        >
          <div className={styles.details}>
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
          </div>
        </ItemRow>
        <ItemRow
          {...row(
            'Connected AI apps',
            requests,
            plural(requests, 'request'),
            plural(apps.length, 'app')
          )}
        >
          <div className={styles.details}>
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
          </div>
        </ItemRow>
        <ItemRow
          {...row(
            'Checks and runs',
            checkCount,
            checkCount.toLocaleString('en'),
            repositories(checks.length)
          )}
        >
          <div className={styles.details}>
            <Bars
              title="By repository"
              bars={checks.map((project) => ({
                id: project.project_id,
                label: project.name,
                amount: project.checks,
                shown: project.checks.toLocaleString('en'),
              }))}
            />
          </div>
        </ItemRow>
      </ItemList>
    </>
  );
}

function Days({ label, values }: { label: string; values: readonly number[] }) {
  const most = Math.max(1, ...values);
  return (
    <section>
      <h2>{label}</h2>
      <div
        className={styles.days}
        role="img"
        aria-label={`Oldest first: ${values.map(formatCount).join(', ')}`}
      >
        {values.map((value, index) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: a bar is its day
            key={index}
            title={formatCount(value)}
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
  const most = Math.max(1, ...bars.map((bar) => bar.amount));
  return (
    <section>
      <h2>{title}</h2>
      <ul className={styles.bars}>
        {(all ? bars : bars.slice(0, SHOWN)).map((bar) => (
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
