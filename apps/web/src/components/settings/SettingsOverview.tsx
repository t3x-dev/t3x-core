'use client';

import Link from 'next/link';
import { type ReactNode, useSyncExternalStore } from 'react';
import { T3XArt } from '@/components/art/T3XArt';
import { endsSoon } from '@/domain/apiKeys';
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
import { useApiKeys } from '@/hooks/access/useApiKeys';
import { useConnectedApps } from '@/hooks/access/useMcpDelegations';
import { useAccountIdentity } from '@/hooks/accounts/useAccountIdentity';
import { useNamespaceCollaboration } from '@/hooks/accounts/useNamespaceCollaboration';
import { type AccountUsage, useAccountUsage } from '@/hooks/settings/useAccountUsage';
import { useAutomations } from '@/hooks/settings/useAutomations';
import { useDefaultModel } from '@/hooks/settings/useDefaultModel';
import { useSettingsNamespace } from '@/hooks/settings/useSettingsNamespace';
import { AccountAvatar } from './AccountAvatar';
import { PlanAction, type PlanUse, useAccountPlan, usePlanUse } from './accountPlan';
import { NamespaceSettingsRecovery } from './NamespaceSettingsRecovery';
import { QuotaBar, quotaState } from './QuotaBar';
import { RowButton, SettingsList, SettingsRow, type Tone } from './SettingsList';
import styles from './SettingsOverview.module.css';

const DAYS = 30;
const noSubscription = () => () => {};

/** The first page of Settings: who this is, what AI used, and one line for every other page. */
export function SettingsOverview() {
  const context = useSettingsNamespace();
  const plan = usePlanUse();
  const usage = useAccountUsage(DAYS);
  return (
    <>
      <h1 className="sr-only">Settings</h1>
      <div className={styles.top}>
        <MemberCard slug={context.account?.namespace.slug} />
        <AiCard usage={usage.data} failed={Boolean(usage.error)} plan={plan} />
      </div>
      {(context.requested || context.error) && !context.account && (
        <NamespaceSettingsRecovery context={context} />
      )}
      <Summary context={context} plan={plan} usage={usage.data} />
    </>
  );
}

function MemberCard({ slug }: { slug?: string }) {
  const plan = useAccountPlan();
  const { name, photo, local } = useAccountIdentity();
  const host = useSyncExternalStore(
    noSubscription,
    () => window.location.host,
    () => ''
  );
  const paid = plan?.paid ?? false;
  return (
    <section className={styles.member} aria-label="Account" data-paid={paid || undefined}>
      <div className={styles.art}>
        <T3XArt wide complete={plan === null || paid} />
      </div>
      <div className={styles.person}>
        <AccountAvatar name={name} photo={photo} paid={paid} size={68} />
        <div>
          <strong>{name}</strong>
          <span>{local ? 'This server' : slug && `${host}/${slug}`}</span>
        </div>
      </div>
      <div className={styles.plan}>
        {(plan || local) && <strong>{plan?.name ?? 'Local'}</strong>}
        <PlanAction />
      </div>
    </section>
  );
}

function AiCard({
  usage,
  failed,
  plan,
}: {
  usage: AccountUsage | null;
  failed: boolean;
  plan: PlanUse | null | undefined;
}) {
  const days = usage ? tokensPerDay(usage.ai.summary, DAYS) : [];
  const most = Math.max(1, ...days);
  const sum = days.reduce((all, day) => all + day, 0) || 1;
  // With a plan, a day is a share of the use shown here, not a count.
  const shown = (day: number) => (plan !== null ? formatShare(day / sum) : formatCount(day));
  const total = usage ? usage.ai.total.input_tokens + usage.ai.total.output_tokens : null;
  let value: ReactNode = '…';
  if (plan?.ai) {
    value = quotaState(plan.ai.month).words;
  } else if (plan) value = quotaState(undefined).words;
  else if (plan === null && total !== null) value = formatCount(total);
  else if (plan === null && failed) value = 'Not available';
  return (
    <section className={styles.ai} aria-label="AI use">
      <h2>
        {plan === null ? 'AI tokens' : 'AI this month'}
        <span>{DAYS} days</span>
      </h2>
      <p>{value}</p>
      <div
        className={styles.days}
        role="img"
        aria-label={`AI use each day, oldest first: ${days.map(shown).join(', ')}`}
      >
        {days.map((value, index) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: a bar is its day
            key={index}
            title={shown(value)}
            style={{ height: `${(value / most) * 100}%` }}
          />
        ))}
      </div>
      {plan?.ai && <QuotaBar used={plan.ai.month} small />}
    </section>
  );
}

function Summary({
  context,
  plan,
  usage,
}: {
  context: ReturnType<typeof useSettingsNamespace>;
  plan: PlanUse | null | undefined;
  usage: AccountUsage | null;
}) {
  const { account, requested, returnTo } = context;
  const { local } = useAccountIdentity();
  const can = (action: 'namespace:members:read' | 'namespace:invitations:manage') =>
    account?.authorized_actions.includes(action) ?? false;
  const model = useDefaultModel(local);
  const { keys } = useApiKeys();
  const apps = useConnectedApps().data?.apps;
  const automations = useAutomations().data;
  const { membersQuery, invitationsQuery } = useNamespaceCollaboration({
    namespaceId: account?.namespace.namespace_id ?? null,
    canReadMembers: can('namespace:members:read'),
    canManageInvitations: can('namespace:invitations:manage'),
  });
  const members = membersQuery.data?.members.length;
  const invited = invitationsQuery.data?.invitations.filter(
    ({ status }) => status === 'pending'
  ).length;
  const ending = [
    ...(keys ?? []).map((key) => key.expires_at),
    ...(apps ?? []).map((app) => app.expiresAt),
  ].filter((date) => endsSoon(date)).length;
  const off = automations
    ? automations.recipes.filter((recipe) => !recipe.enabled).length +
      automations.webhooks.filter((webhook) => !webhook.active).length
    : 0;
  const repositories = usage?.storage.repositories.filter(({ deleted }) => !deleted).length;

  const open = (name: string, path: string) => {
    const query = new URLSearchParams();
    if (requested) query.set('namespace', requested);
    if (returnTo) query.set('returnTo', returnTo);
    return (
      <RowButton asChild>
        <Link href={query.size ? `${path}?${query}` : path} aria-label={`Open ${name}`}>
          Open
        </Link>
      </RowButton>
    );
  };
  const row = (
    name: string,
    path: string,
    detail: string | null | undefined,
    more: { used?: number; status?: string; tone?: Tone } = {}
  ) => <SettingsRow name={name} detail={detail ?? '…'} {...more} action={open(name, path)} />;

  return (
    <SettingsList label="Settings pages" columns="summary">
      {plan === null
        ? row('Repositories', '/settings/usage', repositories?.toLocaleString('en'))
        : row(
            'Private repositories',
            '/settings/usage',
            plan && ofLimit(plan.privateRepositories, String),
            { used: plan && share(plan.privateRepositories) }
          )}
      {plan
        ? row('Storage', '/settings/usage', ofLimit(plan.storage, formatBytes), {
            used: share(plan.storage),
          })
        : row('Storage', '/settings/usage', usage && formatBytes(usage.storage.total))}
      {row(
        'AI models',
        '/settings/providers',
        model.data ? settingsModelLabel(model.data) : model.isLoading ? null : 'Not chosen',
        model.data ? { status: 'Default', tone: 'good' } : {}
      )}
      {row(
        'Connections',
        '/settings/connections',
        keys &&
          [apps && plural(apps.length, 'app'), plural(keys.length, 'API key')]
            .filter(Boolean)
            .join(', '),
        ending ? { status: `${ending} to renew`, tone: 'wait' } : {}
      )}
      {!local &&
        account &&
        row(
          'Members',
          '/settings/members',
          members === undefined ? null : plural(members, 'person', 'people'),
          invited ? { status: `${invited} invited`, tone: 'wait' } : {}
        )}
      {row(
        'Automations',
        '/settings/automations',
        automations &&
          (automations.recipes.length + automations.webhooks.length).toLocaleString('en'),
        off ? { status: `${off} off` } : {}
      )}
    </SettingsList>
  );
}
