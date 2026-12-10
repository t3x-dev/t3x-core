'use client';

import { usePathname } from 'next/navigation';
import { ThemeProvider } from 'next-themes';
import { useEffect } from 'react';
import { DeploymentCapabilitiesProvider } from '@/components/deployment/DeploymentCapabilitiesProvider';
import { DesignBackdrop } from '@/components/layout/DesignBackdrop';
import { ErrorBoundary } from '@/components/layout/ErrorBoundary';
import { showToast } from '@/components/layout/Toast';
import { SettingsModal } from '@/components/settings/SettingsModal';
import { Toaster } from '@/components/ui/sonner';
import { isExplorePath } from '@/domain/exploreViewer';
import { schemaDocumentRoute } from '@/domain/schemas/schemaDocumentRoute';
import { InvitationInboxProvider } from '@/hooks/accounts/usePendingInvitations';
import { useRepositoryDirectoryIdlePrefetch } from '@/hooks/projects/repositoryDirectory';
import { useCanvasStore } from '@/store/canvasStore';
import { usePinsStore } from '@/store/pinsStore';
import { useProjectStore } from '@/store/projectStore';
import { useSessionStore } from '@/store/sessionStore';
import { useSettingsStore } from '@/store/settingsStore';
import { markInteraction } from '@/utils/interactionTiming';

export function isProjectDiffRoute(pathname: string): boolean {
  return /^\/project\/[^/]+\/diff(?:\/)?$/.test(pathname);
}

export function isProjectMergeRoute(pathname: string): boolean {
  return /^\/project\/[^/]+\/merge\/[^/]+(?:\/)?$/.test(pathname);
}

export function isShelllessDetailRoute(pathname: string): boolean {
  return isProjectDiffRoute(pathname) || isProjectMergeRoute(pathname);
}

export function isSettingsRoute(pathname: string): boolean {
  return /^\/settings(?:\/.*)?$/.test(pathname);
}

export default function ClientLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  useEffect(() => {
    if (pathname === '/invitations') markInteraction('invitations', 'route');
  }, [pathname]);
  const isLoginPage = pathname === '/login';
  const publicEntry = isLoginPage || isExplorePath(pathname);
  useRepositoryDirectoryIdlePrefetch(
    !publicEntry && pathname !== '/repositories' && !schemaDocumentRoute(pathname, '')
  );
  const setProjectNotify = useProjectStore((state) => state.setNotifyCallback);
  const setCanvasNotify = useCanvasStore((state) => state.setNotifyCallback);
  const setPinsNotify = usePinsStore((state) => state.setNotifyCallback);
  const design = useSettingsStore((s) => s.designVariant);
  const density = useSettingsStore((s) => s.density);
  const accentColor = useSettingsStore((s) => s.accentColor);
  const reducedMotion = useSettingsStore((s) => s.reducedMotion);
  const cleanupLegacyKeys = useSessionStore((s) => s.cleanupLegacyKeys);

  // Clean up legacy onboarding localStorage keys on first mount
  useEffect(() => {
    cleanupLegacyKeys();
  }, [cleanupLegacyKeys]);

  useEffect(() => {
    document.documentElement.dataset.design = design;
  }, [design]);

  // Sync density attribute to document
  useEffect(() => {
    document.documentElement.setAttribute('data-density', density);
  }, [density]);

  useEffect(() => {
    document.documentElement.setAttribute('data-accent-color', accentColor);
  }, [accentColor]);

  useEffect(() => {
    document.documentElement.setAttribute('data-reduced-motion', String(reducedMotion));
  }, [reducedMotion]);

  // Register toast callback with stores
  useEffect(() => {
    setProjectNotify(showToast);
    setCanvasNotify(showToast);
    setPinsNotify(showToast);
    return () => {
      setProjectNotify(null);
      setCanvasNotify(null);
      setPinsNotify(null);
    };
  }, [setProjectNotify, setCanvasNotify, setPinsNotify]);

  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
      <DeploymentCapabilitiesProvider includeAuthority={!publicEntry}>
        {isLoginPage ? (
          children
        ) : (
          <ErrorBoundary>
            <div className="design-app flex min-h-screen bg-background">
              <DesignBackdrop design={design} />
              <a
                href="#main-content"
                className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[100] focus:rounded focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground focus:shadow-lg"
              >
                Skip to content
              </a>
              <main
                id="main-content"
                aria-label="Main content"
                className="flex flex-1 flex-col overflow-hidden"
              >
                <div className="flex flex-1 flex-col min-h-0">
                  {publicEntry ? (
                    children
                  ) : (
                    <InvitationInboxProvider>{children}</InvitationInboxProvider>
                  )}
                </div>
              </main>
              <Toaster position="bottom-right" richColors closeButton />
              {!publicEntry && <SettingsModal />}
            </div>
          </ErrorBoundary>
        )}
      </DeploymentCapabilitiesProvider>
    </ThemeProvider>
  );
}
