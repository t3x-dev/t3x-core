'use client';

/**
 * Share Page — Read-only viewer for shared entities.
 *
 * Resolves a share token and displays the shared Run, Comparison, or version page
 * in a minimal read-only layout without the App Shell (no sidebar).
 */

import {
  AlertCircle,
  ArrowLeftRight,
  CheckCircle,
  CircleAlert,
  Clock,
  Coins,
  FileText,
  Loader2,
  Trophy,
} from 'lucide-react';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { formatUserFacingError } from '@/domain/format/errors';
import { framedPage, PAGE_SANDBOX } from '@/domain/project/framedPage';
import * as api from '@/infrastructure';
import { cn } from '@/utils/cn';
import { glass } from '@/utils/theme';

const sharedPage =
  'min-h-screen bg-[var(--surface-app)] [container-type:inline-size] [overflow-wrap:anywhere]';
const sharedHeader = cn(
  'flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 border-b px-[var(--page-reading-inset)] py-2',
  glass.panelBase
);
const sharedContent = 'space-y-[var(--page-section-gap)] py-[var(--page-top-space)]';

export default function SharePage() {
  const params = useParams();
  const token = params.token as string;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [shared, setShared] = useState<api.ShareResolveResult | null>(null);

  useEffect(() => {
    if (!token) return;

    api
      .resolveShareLink(token)
      .then((result) => {
        setShared(result);
        setLoading(false);
      })
      .catch((err) => {
        setError(formatUserFacingError(err, 'Share link not found or expired.'));
        setLoading(false);
      });
  }, [token]);

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-[var(--surface-app)]">
        <Loader2 className="h-8 w-8 animate-spin text-[var(--text-tertiary)]" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex h-screen items-center justify-center bg-[var(--surface-app)]">
        <div className="text-center space-y-4">
          <AlertCircle className="h-12 w-12 mx-auto text-destructive" />
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">Link Not Found</h1>
          <p className="text-[var(--text-secondary)] max-w-md">{error}</p>
          <Button variant="outline" onClick={() => (window.location.href = '/')}>
            Go to T3X
          </Button>
        </div>
      </div>
    );
  }

  const entityType = shared?.token_info.entity_type;
  if (entityType === 'run') {
    return <SharedRunView run={shared?.entity as api.SharedRun} />;
  }

  if (entityType === 'comparison') {
    return <SharedComparisonView comparison={shared?.entity as api.SharedComparison} />;
  }

  if (entityType === 'commit' && shared?.page) {
    return <SharedVersionPage page={shared.page} />;
  }

  // Fallback for unsupported entity types
  return (
    <div className="flex h-screen items-center justify-center bg-[var(--surface-app)]">
      <p className="text-[var(--text-secondary)]">Unsupported entity type: {entityType}</p>
    </div>
  );
}

function SharedRunView({ run }: { run: api.SharedRun }) {
  const { passed, score, tags, assertions, latency_ms: latency, total_tokens: tokens } = run;

  return (
    <div className={sharedPage}>
      {/* Header */}
      <header className={sharedHeader}>
        <FileText className="h-5 w-5 text-[var(--text-secondary)]" />
        <h1 className="text-lg font-semibold text-[var(--text-primary)]">
          {run.title || 'Run Report'}
        </h1>
        <span
          className={cn(
            'rounded-md px-2 py-0.5 text-xs font-medium',
            passed
              ? 'bg-[var(--status-success-muted)] text-[var(--status-success)]'
              : 'bg-[var(--status-error-muted)] text-[var(--status-error)]'
          )}
        >
          {passed ? 'Passed' : 'Failed'}
        </span>
        <div className="flex-1" />
        <span className="text-xs text-[var(--text-tertiary)]">Shared via T3X</span>
      </header>

      {/* Content */}
      <main data-page-frame className={sharedContent}>
        {/* Description */}
        {run.description && <p className="text-[var(--text-secondary)]">{run.description}</p>}

        {/* Tags */}
        {tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {tags.map((tag) => (
              <span
                key={tag}
                className="rounded-md bg-[var(--hover-bg)] px-2 py-0.5 text-xs text-[var(--text-secondary)]"
              >
                {tag}
              </span>
            ))}
          </div>
        )}

        {/* Stats */}
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {score !== null && (
            <div className={cn('rounded-xl p-4 text-center', glass.cardBase)}>
              <p className="text-2xl font-bold text-[var(--text-primary)]">
                {Math.round(score * 100)}%
              </p>
              <p className="text-xs text-[var(--text-tertiary)]">Score</p>
            </div>
          )}
          {latency ? (
            <div className={cn('rounded-xl p-4 text-center', glass.cardBase)}>
              <p className="text-2xl font-bold text-[var(--text-primary)]">
                <Clock className="inline h-4 w-4 mr-1" />
                {latency < 1000 ? `${Math.round(latency)}ms` : `${(latency / 1000).toFixed(1)}s`}
              </p>
              <p className="text-xs text-[var(--text-tertiary)]">Latency</p>
            </div>
          ) : null}
          {tokens ? (
            <div className={cn('rounded-xl p-4 text-center', glass.cardBase)}>
              <p className="text-2xl font-bold text-[var(--text-primary)]">
                <Coins className="inline h-4 w-4 mr-1" />
                {tokens >= 1000 ? `${(tokens / 1000).toFixed(1)}k` : tokens}
              </p>
              <p className="text-xs text-[var(--text-tertiary)]">Tokens</p>
            </div>
          ) : null}
          {run.model ? (
            <div className={cn('rounded-xl p-4 text-center', glass.cardBase)}>
              <p className="text-sm font-medium text-[var(--text-primary)] truncate">{run.model}</p>
              <p className="text-xs text-[var(--text-tertiary)]">Model</p>
            </div>
          ) : null}
        </div>

        {/* Assertions */}
        {assertions.length > 0 && (
          <section>
            <h2 className="text-sm font-medium text-[var(--text-secondary)] mb-2">
              Assertions ({assertions.filter((a) => a.passed).length}/{assertions.length} passed)
            </h2>
            <div className="space-y-2">
              {assertions.map((a, i) => (
                <div
                  key={`a-${i}`}
                  className={cn(
                    'rounded-lg px-3 py-2 text-sm flex items-center gap-2',
                    glass.cardBase
                  )}
                >
                  {a.passed ? (
                    <CheckCircle className="h-4 w-4 shrink-0 text-[var(--diff-added-accent)]" />
                  ) : (
                    <CircleAlert className="h-4 w-4 shrink-0 text-destructive" />
                  )}
                  <span className="text-[var(--text-primary)]">{a.message}</span>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

function SharedComparisonView({ comparison }: { comparison: api.SharedComparison }) {
  const { control, treatment, winner } = comparison;

  return (
    <div className={sharedPage}>
      {/* Header */}
      <header className={sharedHeader}>
        <ArrowLeftRight className="h-5 w-5 text-[var(--text-secondary)]" />
        <h1 className="text-lg font-semibold text-[var(--text-primary)]">
          {comparison.title || 'Shared Comparison'}
        </h1>
        {winner && winner !== 'tie' && (
          <span className="rounded-md bg-[var(--status-success-muted)] px-2 py-0.5 text-xs font-medium text-[var(--status-success)]">
            <Trophy className="inline h-3 w-3 mr-1" />
            {winner === 'control' ? 'Control wins' : 'Treatment wins'}
          </span>
        )}
        <div className="flex-1" />
        <span className="text-xs text-[var(--text-tertiary)]">Shared via T3X</span>
      </header>

      {/* Content */}
      <main data-page-frame className={sharedContent}>
        {/* Config Cards */}
        {control && treatment && (
          <div className="grid grid-cols-2 gap-4">
            <div className={cn('rounded-xl p-4', glass.cardBase)}>
              <p className="text-xs text-[var(--text-tertiary)] mb-1">Control (A)</p>
              <p className="text-sm font-medium text-[var(--text-primary)]">
                {control.model} + {control.prompt_version}
              </p>
              <p className="text-xs text-[var(--text-tertiary)] mt-1">n = {control.run_count}</p>
            </div>
            <div className={cn('rounded-xl p-4', glass.cardBase)}>
              <p className="text-xs text-[var(--text-tertiary)] mb-1">Treatment (B)</p>
              <p className="text-sm font-medium text-[var(--text-primary)]">
                {treatment.model} + {treatment.prompt_version}
              </p>
              <p className="text-xs text-[var(--text-tertiary)] mt-1">n = {treatment.run_count}</p>
            </div>
          </div>
        )}

        {/* Stats Grid */}
        {control && treatment && (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div className={cn('rounded-xl p-4 text-center', glass.cardBase)}>
              <p className="text-2xl font-bold text-[var(--text-primary)]">
                {Math.round(control.pass_rate * 100)}%
              </p>
              <p className="text-xs text-[var(--text-tertiary)]">A Pass Rate</p>
            </div>
            <div className={cn('rounded-xl p-4 text-center', glass.cardBase)}>
              <p className="text-2xl font-bold text-[var(--text-primary)]">
                {Math.round(treatment.pass_rate * 100)}%
              </p>
              <p className="text-xs text-[var(--text-tertiary)]">B Pass Rate</p>
            </div>
            <div className={cn('rounded-xl p-4 text-center', glass.cardBase)}>
              <p className="text-2xl font-bold text-[var(--text-primary)]">
                {control.avg_score.toFixed(2)}
              </p>
              <p className="text-xs text-[var(--text-tertiary)]">A Avg Score</p>
            </div>
            <div className={cn('rounded-xl p-4 text-center', glass.cardBase)}>
              <p className="text-2xl font-bold text-[var(--text-primary)]">
                {treatment.avg_score.toFixed(2)}
              </p>
              <p className="text-xs text-[var(--text-tertiary)]">B Avg Score</p>
            </div>
          </div>
        )}

        {/* Latency + Tokens */}
        {control && treatment && (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div className={cn('rounded-xl p-4 text-center', glass.cardBase)}>
              <p className="text-lg font-bold text-[var(--text-primary)]">
                <Clock className="inline h-4 w-4 mr-1" />
                {control.avg_latency_ms < 1000
                  ? `${Math.round(control.avg_latency_ms)}ms`
                  : `${(control.avg_latency_ms / 1000).toFixed(1)}s`}
              </p>
              <p className="text-xs text-[var(--text-tertiary)]">A Latency</p>
            </div>
            <div className={cn('rounded-xl p-4 text-center', glass.cardBase)}>
              <p className="text-lg font-bold text-[var(--text-primary)]">
                <Clock className="inline h-4 w-4 mr-1" />
                {treatment.avg_latency_ms < 1000
                  ? `${Math.round(treatment.avg_latency_ms)}ms`
                  : `${(treatment.avg_latency_ms / 1000).toFixed(1)}s`}
              </p>
              <p className="text-xs text-[var(--text-tertiary)]">B Latency</p>
            </div>
            <div className={cn('rounded-xl p-4 text-center', glass.cardBase)}>
              <p className="text-lg font-bold text-[var(--text-primary)]">
                <Coins className="inline h-4 w-4 mr-1" />
                {Math.round(control.avg_tokens)}
              </p>
              <p className="text-xs text-[var(--text-tertiary)]">A Tokens</p>
            </div>
            <div className={cn('rounded-xl p-4 text-center', glass.cardBase)}>
              <p className="text-lg font-bold text-[var(--text-primary)]">
                <Coins className="inline h-4 w-4 mr-1" />
                {Math.round(treatment.avg_tokens)}
              </p>
              <p className="text-xs text-[var(--text-tertiary)]">B Tokens</p>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

/** The page a person shared. The sandbox keeps it away from this site's session. */
function SharedVersionPage({ page }: { page: string }) {
  return (
    <main className="flex h-dvh flex-col bg-[var(--surface-card)]">
      <iframe
        sandbox={PAGE_SANDBOX}
        srcDoc={framedPage(page)}
        title="Shared page"
        className="min-h-0 w-full flex-1"
      />
      <footer className="border-t border-[var(--stroke-divider)] px-4 py-2 text-center text-xs text-[var(--text-secondary)]">
        Shared with{' '}
        <a href="/" className="font-medium text-[var(--text-primary)] hover:underline">
          T3X
        </a>
      </footer>
    </main>
  );
}
