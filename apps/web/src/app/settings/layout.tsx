'use client';

import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { Fragment, type ReactNode, Suspense, useState } from 'react';
import { useDeploymentCapabilities } from '@/components/deployment/DeploymentCapabilitiesProvider';
import { AppHeader } from '@/components/layout/AppHeader';
import { AppHeaderControls, appHomeHref } from '@/components/layout/AppHeaderControls';
import { NamespaceLink } from '@/components/project/NamespaceHeader';
import { useAccountPlan } from '@/components/settings/accountPlan';
import { SettingsReturnLink } from '@/components/settings/SettingsReturnLink';
import { isAgentEntry } from '@/domain/mcpDelegation';
import { useAccountIdentity } from '@/hooks/accounts/useAccountIdentity';
import { useSettingsNamespace } from '@/hooks/settings/useSettingsNamespace';
import palette from '@/styles/management-palette.module.css';
import styles from './SettingsLayout.module.css';

interface SettingsPage {
  href: string;
  label: string;
}
const AUTOMATIONS = '/settings/automations';

/** The one menu of Settings: on the left, or behind one button on a phone. */
function SettingsLayoutContent({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? '';
  const params = useSearchParams();
  const { canAdministerProviderCredentials } = useDeploymentCapabilities();
  const { account, requested, returnTo } = useSettingsNamespace();
  const plan = useAccountPlan();
  const { local } = useAccountIdentity();
  const [open, setOpen] = useState(false);

  const groups: { label?: string; pages: SettingsPage[] }[] = [
    { pages: [{ href: '/settings', label: 'Overview' }] },
    {
      label: 'You',
      pages: [
        { href: '/settings/profile', label: 'Account' },
        { href: '/settings/providers', label: 'AI models' },
      ],
    },
    {
      label: 'Workspace',
      pages: [
        { href: '/settings/connections', label: 'Connections' },
        ...(local ? [] : [{ href: '/settings/members', label: 'Members' }]),
        { href: AUTOMATIONS, label: 'Automations' },
        ...(account?.authorized_actions.includes('content:manage')
          ? [{ href: '/settings/content', label: 'Published' }]
          : []),
      ],
    },
    {
      label: plan ? 'Plan' : 'Usage',
      pages: [{ href: '/settings/usage', label: plan ? 'Usage and plan' : 'Usage' }],
    },
    ...(canAdministerProviderCredentials
      ? [
          {
            label: 'Server',
            pages: [{ href: '/settings/provider-credentials', label: 'Server AI keys' }],
          },
        ]
      : []),
  ];
  const current = groups.flatMap(({ pages }) => pages).find(({ href }) => href === pathname);

  function withContext(href: string) {
    const context = new URLSearchParams();
    if (requested) context.set('namespace', requested);
    if (returnTo) context.set('returnTo', returnTo);
    const project = params.get('project')?.trim();
    if (project && href === AUTOMATIONS && pathname === AUTOMATIONS)
      context.set('project', project);
    return context.size ? `${href}?${context}` : href;
  }

  return (
    <div className={`${palette.scope} ${styles.page}`}>
      <AppHeader
        homeHref={appHomeHref()}
        context={
          <NamespaceLink
            owner={account?.namespace.slug}
            kind={account?.namespace.kind === 'organization' ? 'Organization' : 'Personal'}
          />
        }
        end={<AppHeaderControls />}
      />
      <div className={styles.body} data-page-frame>
        <button
          type="button"
          className={styles.pick}
          aria-expanded={open}
          aria-controls="settings-menu"
          onClick={() => setOpen(!open)}
        >
          {current?.label ?? 'Settings'}
          <ChevronDown aria-hidden="true" />
        </button>
        <nav
          id="settings-menu"
          className={styles.menu}
          aria-label="Settings"
          data-open={open || undefined}
        >
          {groups.map(({ label, pages }) => (
            <Fragment key={label ?? 'top'}>
              {label && <p>{label}</p>}
              {pages.map((page) => (
                <Link
                  key={page.href}
                  href={withContext(page.href)}
                  draggable={false}
                  aria-current={page === current ? 'page' : undefined}
                  onNavigate={() => setOpen(false)}
                >
                  {page.label}
                </Link>
              ))}
            </Fragment>
          ))}
        </nav>
        <div className={styles.content}>
          <SettingsReturnLink />
          {children}
        </div>
      </div>
    </div>
  );
}

export default function SettingsLayout({ children }: { children: ReactNode }) {
  // Connecting an app is a focused page of its own, without this menu.
  if (isAgentEntry(usePathname() ?? '')) return children;
  return (
    <Suspense fallback={null}>
      <SettingsLayoutContent>{children}</SettingsLayoutContent>
    </Suspense>
  );
}
