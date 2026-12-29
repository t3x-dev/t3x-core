'use client';

import Link from 'next/link';
import { useDeploymentCapabilities } from '@/components/deployment/DeploymentCapabilitiesProvider';
import { Button } from '@/components/ui/button';
import { namespaceSettingsHref } from '@/domain/settingsLocation';
import type { useSettingsNamespace } from '@/hooks/settings/useSettingsNamespace';
import { SettingsNote } from './SettingsList';

/** What to do when there is no workspace to show, or not the one that was asked for. */
export function NamespaceSettingsRecovery({
  context,
}: {
  context: ReturnType<typeof useSettingsNamespace>;
}) {
  const { capabilities, status } = useDeploymentCapabilities();
  const authDisabled = process.env.NEXT_PUBLIC_AUTH_DISABLED?.toLowerCase() === 'true';
  const { requested, activeAccount, error, isLoading, refetch, returnTo } = context;
  if (error)
    return (
      <SettingsNote error retry={() => void refetch()}>
        Could not load your workspaces.
      </SettingsNote>
    );
  if (isLoading) return <SettingsNote>Loading</SettingsNote>;

  const canSetUp =
    !authDisabled &&
    status === 'ready' &&
    capabilities.identity.mode === 'local' &&
    capabilities.identity.namespaces;
  const next =
    requested && activeAccount
      ? {
          href: namespaceSettingsHref(activeAccount.namespace.slug, returnTo),
          label: `Open ${activeAccount.namespace.display_name}`,
        }
      : !activeAccount && canSetUp
        ? { href: '/onboarding/namespace', label: 'Choose your address' }
        : { href: '/repositories', label: 'Open your repositories' };
  return (
    <SettingsNote>
      {requested
        ? 'Your account cannot open this workspace.'
        : authDisabled
          ? 'This server has no accounts, so there is nobody to invite.'
          : 'You have no workspace yet.'}
      <Button asChild size="sm" variant="outline">
        <Link href={next.href}>{next.label}</Link>
      </Button>
    </SettingsNote>
  );
}
