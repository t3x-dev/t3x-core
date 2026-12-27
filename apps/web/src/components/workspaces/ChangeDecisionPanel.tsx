import type { TransitionViewV1 } from '@t3x-dev/core';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  CircleDashed,
  GitBranch,
  History,
  Loader2,
  MoreHorizontal,
  Pencil,
  ShieldAlert,
  Sparkles,
  XCircle,
} from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useId, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Textarea } from '@/components/ui/textarea';
import { composeActorLabel } from '@/domain/composePresentation';
import {
  type ChangeCheckRow,
  changeCheckRows,
  changeDecisionBlockers,
  isGeneratedChange,
} from '@/domain/workspaces/changeDecision';

import { WorkspaceReviewValidation } from './WorkspaceReviewValidation';
import styles from './WorkspaceReviewWorkbench.module.css';

type DecisionOutcome = 'accepted' | 'overridden' | 'rejected';

export function ChangeDecisionPanel({
  branch,
  busy,
  onDecide,
  onEdit,
  onOverrideReasonChange,
  overrideReason,
  view,
  commitBlocker,
  checksHref,
  contentValidation,
  embedded = false,
  historical = false,
  reviewLayout = false,
  diagnostics,
  working = false,
  readOnly = false,
  outOfDate,
  renderLayout,
  onLocate,
}: {
  working?: boolean;
  readOnly?: boolean;
  /** Why this Review can no longer be decided. */
  outOfDate?: string;
  renderLayout?: (facts: ReactNode, primary: ReactNode, more: ReactNode) => ReactNode;
  onLocate?: (path: string) => void;
  branch: string | null;
  busy: boolean;
  onDecide: (outcome: DecisionOutcome, reason?: string) => void;
  onEdit?: () => void;
  onOverrideReasonChange: (reason: string) => void;
  overrideReason: string;
  view: TransitionViewV1;
  commitBlocker?: string;
  checksHref?: string;
  contentValidation?: 'not_applicable';
  embedded?: boolean;
  historical?: boolean;
  reviewLayout?: boolean;
  diagnostics?: import('react').ReactNode;
}) {
  const reasonId = useId();
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const [reasonError, setReasonError] = useState(false);
  const checks = changeCheckRows(view, contentValidation);
  const blockers = changeDecisionBlockers(view);
  const baseValueWarnings = view.checks.runner.runs
    .flatMap((run) => run.predicate.findings)
    .filter((finding) => finding.severity === 'warning' && finding.code === 'BASE_VALUE_CONFLICT');
  const decided = view.decision.observation === 'supplied';
  const acceptAllowed = !commitBlocker && view.capabilities.accept.disposition === 'allowed';
  const overrideAllowed =
    !commitBlocker && !acceptAllowed && view.capabilities.override.disposition === 'allowed';
  const rejectAllowed = view.capabilities.reject.disposition === 'allowed';
  const unresolved = checks.some(
    (check) => check.status === 'missing' || check.status === 'inconclusive'
  );
  const firstIssue = checks.flatMap((check) => check.findings).find((finding) => finding.path);
  const status =
    outOfDate && !decided && !historical
      ? {
          tone: 'override' as const,
          icon: AlertTriangle,
          title: 'Review out of date',
          detail: outOfDate,
        }
      : readOnly && !decided && !historical
        ? {
            tone: 'historical' as const,
            icon: History,
            title: 'Read-only review',
            detail: 'Your session can read this snapshot. Decisions are unavailable.',
          }
        : historical
          ? {
              tone: 'historical' as const,
              icon: History,
              title: 'Recorded review',
              detail: 'Checks recorded for this snapshot.',
            }
          : busy && !decided
            ? {
                tone: 'historical' as const,
                icon: History,
                title: working ? 'Recording decision…' : 'Decision unavailable',
                detail: 'These checks apply only to this saved version.',
              }
            : panelStatus(view, acceptAllowed, overrideAllowed, contentValidation, unresolved);

  const canDecide = !decided && !historical && !readOnly;
  const primary = canDecide ? (
    overrideAllowed ? (
      <Button
        disabled={busy}
        onClick={() => {
          if (!overrideReason.trim()) {
            setReasonError(true);
            reasonRef.current?.focus();
            return;
          }
          onDecide('overridden', overrideReason);
        }}
        type="button"
        variant="pending"
      >
        {working ? (
          <Loader2 aria-hidden="true" className="size-4 animate-spin" />
        ) : (
          <AlertTriangle aria-hidden="true" className="size-4" />
        )}
        Commit with override
      </Button>
    ) : (
      <Button
        disabled={busy || !acceptAllowed}
        onClick={() => onDecide('accepted')}
        type="button"
        size={renderLayout ? 'sm' : 'default'}
        variant={acceptAllowed && !busy ? 'commit' : 'canvas-outline'}
      >
        {working ? (
          <Loader2 aria-hidden="true" className="size-4 animate-spin" />
        ) : renderLayout ? null : (
          <CheckCircle2 aria-hidden="true" className="size-4" />
        )}
        Approve and commit
      </Button>
    )
  ) : null;
  const more =
    canDecide && rejectAllowed ? (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            aria-label="More actions"
            size="sm"
            variant="canvas-outline"
            disabled={busy}
          >
            <MoreHorizontal aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-w-[min(18rem,85vw)]">
          <DropdownMenuLabel className="whitespace-normal text-xs font-normal">
            Rejecting keeps an audit record and leaves the branch unchanged.
          </DropdownMenuLabel>
          <DropdownMenuItem disabled={busy} onSelect={() => onDecide('rejected')}>
            <XCircle aria-hidden="true" className="mr-2 size-4" />
            Reject change
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    ) : null;
  const facts = (
    <section
      aria-label="Decision"
      data-inline={!!renderLayout || undefined}
      className={
        reviewLayout
          ? styles.decision
          : embedded
            ? 'overflow-hidden'
            : 'overflow-hidden rounded-lg border border-[var(--stroke-divider)] bg-[var(--surface-card)] shadow-[0_1px_2px_oklch(0_0_0/4%)]'
      }
    >
      <header
        className={
          renderLayout && status.tone === 'ready' && !contentValidation
            ? 'sr-only'
            : `border-b px-4 py-3 ${STATUS_TONE[status.tone].header}`
        }
      >
        <div className="flex items-center gap-2">
          <status.icon aria-hidden="true" className={`size-4 ${STATUS_TONE[status.tone].icon}`} />
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">{status.title}</h2>
        </div>
        <p className="mt-1 text-xs leading-5 text-[var(--text-secondary)]">{status.detail}</p>
      </header>

      {!renderLayout && (
        <dl className="grid gap-2 border-b border-[var(--stroke-divider)] px-4 py-3 text-xs">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-[var(--text-tertiary)]">
              {decided || historical ? 'Branch' : 'Commit to'}
            </dt>
            <dd className="inline-flex min-w-0 items-center gap-1 rounded bg-[var(--surface-panel)] px-1.5 py-0.5 font-mono font-semibold text-[var(--text-primary)]">
              <GitBranch aria-hidden="true" className="size-3 shrink-0" />
              <span className="truncate">{branch ?? 'main'}</span>
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-[var(--text-tertiary)]">Proposed by</dt>
            <dd className="flex min-w-0 items-center gap-1.5 font-medium text-[var(--text-primary)]">
              <span className="truncate">{composeActorLabel(view.claims.actor.id)}</span>
              {isGeneratedChange(view) ? (
                <Badge className="gap-1" variant="pending-subtle">
                  <Sparkles aria-hidden="true" className="size-3" />
                  AI-generated
                </Badge>
              ) : null}
            </dd>
          </div>
        </dl>
      )}

      {reviewLayout ? (
        <WorkspaceReviewValidation
          checks={checks}
          actions={
            checksHref ? (
              <Link className="underline" href={checksHref}>
                Open Run
              </Link>
            ) : null
          }
        >
          {diagnostics}
        </WorkspaceReviewValidation>
      ) : (
        <section aria-label="Checks" className="border-b border-[var(--stroke-divider)] px-4 py-3">
          <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--text-tertiary)]">
            Checks
          </h3>
          <ul className="mt-2 grid gap-1">
            {checks.map((check) => (
              <CheckRow check={check} key={check.id} summaryOnly={Boolean(checksHref)} />
            ))}
          </ul>
          {checksHref ? (
            <Link
              className="mt-2 inline-block text-xs underline text-[var(--text-secondary)]"
              href={checksHref}
            >
              {embedded ? 'View run' : 'Run details and evidence'}
            </Link>
          ) : null}
        </section>
      )}

      {!historical && !decided && !readOnly && blockers.length > 0 ? (
        <section aria-label="Why this is blocked" className="grid gap-2 px-4 pt-3">
          {blockers.map((blocker) => (
            <div
              className="rounded-md border border-[var(--status-warning)]/25 bg-[var(--status-warning-muted)] px-3 py-2"
              key={blocker.code}
            >
              <p className="text-xs font-semibold text-[var(--text-primary)]">{blocker.title}</p>
              <p className="mt-0.5 text-xs leading-5 text-[var(--text-secondary)]">
                {blocker.detail}
              </p>
            </div>
          ))}
        </section>
      ) : null}

      {baseValueWarnings.length > 0 ? (
        <section aria-label="Review warnings" className="flex gap-2 px-4 pt-3">
          <AlertTriangle
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-[var(--status-warning)]"
          />
          <div>
            <p className="text-xs font-semibold text-[var(--text-primary)]">
              Replaces earlier values ({baseValueWarnings.length})
            </p>
            <p className="mt-0.5 text-xs leading-5 text-[var(--text-secondary)]">
              A generated step changed values that already existed. Open Run to see the paths.
            </p>
          </div>
        </section>
      ) : null}

      {firstIssue && (
        <div className="grid gap-1 text-xs">
          <strong>
            <code>{firstIssue.path}</code> · {firstIssue.message}
          </strong>
          {onLocate && canDecide && !busy && firstIssue.path ? (
            <button
              type="button"
              className="justify-self-start underline"
              onClick={() => onLocate(firstIssue.path!)}
            >
              Locate in draft
            </button>
          ) : null}
        </div>
      )}
      {canDecide && (
        <>
          {commitBlocker ? (
            <p role="alert" className="text-xs text-[var(--status-warning)]">
              {commitBlocker}
            </p>
          ) : null}
          {overrideAllowed ? (
            <label
              className="grid gap-1.5 text-xs font-semibold text-[var(--text-secondary)]"
              htmlFor={reasonId}
            >
              Why commit despite the failed check?
              <Textarea
                id={reasonId}
                aria-invalid={reasonError && !overrideReason.trim()}
                disabled={busy}
                maxLength={2000}
                onChange={(event) => {
                  if (event.target.value.trim()) setReasonError(false);
                  onOverrideReasonChange(event.target.value);
                }}
                placeholder="Recorded in the audit history."
                ref={reasonRef}
                value={overrideReason}
              />
              {reasonError && !overrideReason.trim() ? (
                <span className="font-medium text-[var(--status-error)]" role="alert">
                  Enter a reason before committing with an override.
                </span>
              ) : null}
            </label>
          ) : null}

          {!renderLayout && (
            <div className={reviewLayout ? styles.decisionActions : 'grid gap-2 px-4 py-3'}>
              {!acceptAllowed && onEdit ? (
                <Button disabled={busy} onClick={onEdit} type="button" variant="canvas-outline">
                  <Pencil aria-hidden="true" className="size-4" />
                  Continue editing
                </Button>
              ) : null}

              {more}
              {primary}
            </div>
          )}
        </>
      )}
    </section>
  );
  return renderLayout ? renderLayout(facts, primary, more) : facts;
}

function CheckRow({ check, summaryOnly }: { check: ChangeCheckRow; summaryOnly?: boolean }) {
  const Icon =
    check.status === 'passed' ? CheckCircle2 : check.status === 'failed' ? XCircle : CircleDashed;
  const tone =
    check.status === 'passed'
      ? 'text-[var(--status-success)]'
      : check.status === 'failed'
        ? 'text-[var(--status-error)]'
        : 'text-[var(--text-tertiary)]';
  const label = (
    <>
      <Icon aria-hidden="true" className={`mt-0.5 size-3.5 shrink-0 ${tone}`} />
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-medium text-[var(--text-primary)]">{check.label}</span>
        <span className="block text-xs leading-4 text-[var(--text-secondary)]">
          {check.summary}
        </span>
      </span>
    </>
  );
  if (summaryOnly || check.findings.length === 0) {
    return (
      <li aria-label={`${check.label}: ${check.status}`} className="flex gap-2 rounded px-1 py-1">
        {label}
      </li>
    );
  }
  return (
    <li aria-label={`${check.label}: ${check.status}`}>
      <details className="group rounded">
        <summary className="flex cursor-pointer list-none gap-2 rounded px-1 py-1 hover:bg-[var(--surface-panel)]">
          {label}
          <ChevronRight
            aria-hidden="true"
            className="mt-0.5 size-3.5 shrink-0 text-[var(--text-tertiary)] transition-transform group-open:rotate-90"
          />
        </summary>
        <ul className="mt-1 mb-1 ml-6 grid gap-1">
          {check.findings.map((finding) => (
            <li
              className="rounded bg-[var(--surface-panel)] px-2 py-1.5 text-xs leading-4 text-[var(--text-secondary)]"
              key={`${finding.code}-${finding.path ?? ''}-${finding.message}`}
            >
              <span className="font-mono font-semibold text-[var(--text-primary)]">
                {finding.code}
              </span>
              {finding.count > 1 ? (
                <span className="ml-1 text-[var(--text-tertiary)]">×{finding.count}</span>
              ) : null}
              {finding.path ? (
                <span className="mt-0.5 block break-all font-mono">{finding.path}</span>
              ) : null}
              <span className="mt-0.5 block">{finding.message}</span>
            </li>
          ))}
        </ul>
      </details>
    </li>
  );
}

type Tone = 'ready' | 'blocked' | 'override' | 'done' | 'rejected' | 'historical';

const STATUS_TONE: Record<Tone, { header: string; icon: string }> = {
  historical: {
    header: 'border-[var(--stroke-divider)] bg-[var(--surface-panel)]',
    icon: 'text-[var(--text-secondary)]',
  },
  ready: {
    header: 'border-[var(--status-success)]/20 bg-[var(--status-success-muted)]',
    icon: 'text-[var(--status-success)]',
  },
  blocked: {
    header: 'border-[var(--stroke-divider)] bg-[var(--surface-panel)]',
    icon: 'text-[var(--status-warning)]',
  },
  override: {
    header: 'border-[var(--status-warning)]/20 bg-[var(--status-warning-muted)]',
    icon: 'text-[var(--status-warning)]',
  },
  done: {
    header: 'border-[var(--commit)]/15 bg-[var(--commit)]/6',
    icon: 'text-[var(--commit)]',
  },
  rejected: {
    header: 'border-[var(--status-error)]/15 bg-[var(--status-error-muted)]',
    icon: 'text-[var(--status-error)]',
  },
};

function panelStatus(
  view: TransitionViewV1,
  acceptAllowed: boolean,
  overrideAllowed: boolean,
  contentValidation?: 'not_applicable',
  unresolved = false
) {
  if (view.decision.observation === 'supplied') {
    if (view.decision.outcome === 'rejected')
      return {
        tone: 'rejected' as const,
        icon: XCircle,
        title: 'Rejected',
        detail: 'The decision is recorded. The branch was not changed.',
      };
    return {
      tone: 'done' as const,
      icon: CheckCircle2,
      title:
        view.history.observation !== 'committed'
          ? 'Decision recorded'
          : view.decision.outcome === 'overridden'
            ? 'Committed with override'
            : 'Committed',
      detail:
        view.history.observation === 'committed'
          ? 'This change is part of the branch history.'
          : 'No commit has been recorded.',
    };
  }
  if (acceptAllowed)
    return {
      tone: unresolved ? ('historical' as const) : ('ready' as const),
      icon: unresolved ? CircleDashed : CheckCircle2,
      title: unresolved ? 'Decision permitted' : 'Ready to commit',
      detail: unresolved
        ? 'Some checks have no recorded conclusion. Review the available evidence.'
        : contentValidation === 'not_applicable'
          ? 'Schema is ready to commit. No business content is being submitted; content validation is not applicable yet.'
          : 'Checks passed for this snapshot. The Draft and branch are checked again when you commit.',
    };
  if (overrideAllowed)
    return {
      tone: 'override' as const,
      icon: AlertTriangle,
      title: 'Commit needs an override',
      detail: 'A check failed. You can still commit with a recorded reason.',
    };
  return {
    tone: 'blocked' as const,
    icon: ShieldAlert,
    title: 'Commit blocked',
    detail: 'Resolve the items below before this change can be committed.',
  };
}
