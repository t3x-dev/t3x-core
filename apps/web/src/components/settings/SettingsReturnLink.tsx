'use client';

import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import { useDeploymentCapabilities } from '@/components/deployment/DeploymentCapabilitiesProvider';
import linkStyles from '@/components/settings/SettingsLink.module.css';
import { safeInternalReturnTo } from '@/utils/navigationReturn';
import {
  bindRepositorySettingsOrigin,
  resumeRepositorySettings,
} from '@/utils/repositorySettingsReturn';

export function SettingsReturnLink() {
  const params = useSearchParams();
  const { refresh } = useDeploymentCapabilities();
  const returnTo = safeInternalReturnTo(params.get('returnTo'), '');
  useEffect(() => bindRepositorySettingsOrigin(returnTo), [returnTo]);
  if (!returnTo) return null;
  const pathname = returnTo.split(/[?#]/, 1)[0];
  const label =
    pathname.endsWith('/settings') && returnTo.endsWith('#access')
      ? 'Back to project access'
      : pathname.endsWith('/settings') && returnTo.endsWith('#appearance')
        ? 'Back to repository appearance'
        : pathname.endsWith('/workspaces')
          ? 'Return to Workspace'
          : pathname.startsWith('/deploy/eval/')
            ? 'Return to evaluation'
            : 'Back to previous page';
  return (
    <div className="mx-auto w-full max-w-[var(--design-panel-width,1120px)] px-5 pt-6 sm:px-8 lg:px-12">
      <Link
        className={`mb-4 ${linkStyles.link}`}
        onNavigate={() => resumeRepositorySettings(returnTo)}
        href={returnTo}
        draggable={false}
        onClick={() => {
          refresh();
          window.dispatchEvent(new Event('t3x:provider-configuration-changed'));
        }}
      >
        <ArrowLeft size={14} aria-hidden="true" />
        {label}
      </Link>
    </div>
  );
}
