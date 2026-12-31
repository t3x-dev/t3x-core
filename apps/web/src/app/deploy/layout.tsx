'use client';

import { AlertCircle, CheckCircle, FlaskConical, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { AppHeader } from '@/components/layout/AppHeader';
import styles from '@/components/layout/AppHeader.module.css';
import { AppHeaderControls, appHomeHref } from '@/components/layout/AppHeaderControls';
import { Badge } from '@/components/ui/badge';
import { checkRunnerHealth } from '@/infrastructure';

interface DeployLayoutProps {
  children: React.ReactNode;
}

export default function DeployLayout({ children }: DeployLayoutProps) {
  const [runnerHealthy, setRunnerHealthy] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function checkHealth() {
      try {
        const health = await checkRunnerHealth();
        setRunnerHealthy(health.status === 'ok');
      } catch (_err) {
        setRunnerHealthy(false);
      } finally {
        setLoading(false);
      }
    }

    checkHealth();
  }, []);

  const runner = loading ? (
    <Badge
      variant="outline"
      className="border-[var(--stroke-strong)] bg-[var(--surface-app)] text-[var(--color-text-secondary)]"
    >
      <Loader2 className="h-3 w-3 animate-spin" />
      Connecting...
    </Badge>
  ) : runnerHealthy ? (
    <Badge
      variant="outline"
      className="border-[var(--status-success)]/30 bg-[var(--status-success-muted)] text-[var(--status-success)]"
    >
      <CheckCircle className="h-3 w-3" />
      Runner Connected
    </Badge>
  ) : (
    <Badge
      variant="outline"
      className="border-[var(--status-error)]/30 bg-[var(--status-error-muted)] text-[var(--status-error)]"
    >
      <AlertCircle className="h-3 w-3" />
      Runner Offline
    </Badge>
  );

  return (
    <div className="flex h-dvh flex-col [container-type:inline-size]">
      <AppHeader
        homeHref={appHomeHref()}
        context={
          <h1 className={`${styles.owner} ${styles.currentContext}`}>
            <FlaskConical aria-hidden="true" />
            <span>Evaluations</span>
          </h1>
        }
        end={<AppHeaderControls action={runner} />}
      />

      {/* Page Content */}
      <main className="flex-1 overflow-hidden">{children}</main>
    </div>
  );
}
