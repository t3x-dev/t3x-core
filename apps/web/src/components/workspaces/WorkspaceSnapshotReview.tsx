'use client';

import type { TransitionViewV1 } from '@t3x-dev/core';
import { Box, CheckCircle2, Clock, GitBranch, Loader2, Pencil, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { type ReactNode, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { checksHref } from '@/domain/project/checks';
import { repositoryObjectHref } from '@/domain/project/objectLocation';
import {
  getCanonicalRepositoryPath,
  getProjectIdHistoryPath,
  getProjectIdRepoPath,
} from '@/domain/project/repoPath';
import { authoringSemanticContent } from '@/domain/workspaces/authoringReview';
import { workspaceCommitBlocker, workspaceDecisionView } from '@/domain/workspaces/changeDecision';
import { fieldChangeCount, fieldChangeGroups } from '@/domain/workspaces/changeFields';
import { composeValuesEqual } from '@/domain/workspaces/composeObjectChanges';
import { reviewChangedFields } from '@/domain/workspaces/reviewComparison';
import { workspaceReviewHref } from '@/domain/workspaces/reviewNavigation';
import { useRepositoryObjectAddress } from '@/hooks/projects/useRepositoryObjectAddress';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import { useWorkspaceReviewSnapshot } from '@/hooks/workspaces/useWorkspaceReviewSnapshot';
import { ChangeDecisionPanel } from './ChangeDecisionPanel';
import { ChangeReviewChanges } from './ChangeReviewChanges';
import type { ReviewTarget } from './useDraftReviewPreparation';
import { WorkspaceReviewComparison } from './WorkspaceReviewComparison';
import {
  WorkspaceReviewBaseline,
  WorkspaceReviewContentPreview,
  WorkspaceReviewSchemaView,
  WorkspaceReviewYaml,
} from './WorkspaceReviewDocuments';
import {
  useWorkspaceReviewSubject,
  WORKSPACE_REVIEW_VIEWS,
  WorkspaceReviewWorkbench,
  workspaceReviewPreferenceKey,
  workspaceReviewSubjectChanges,
} from './WorkspaceReviewWorkbench';
import { WorkspaceSchemaDiagnostics } from './WorkspaceSchemaDiagnostics';
import stageStyles from './WorkspaceStageHeader.module.css';
import { WorkspaceToolFrame } from './WorkspaceToolFrame';

export function WorkspaceSnapshotReview({
  projectId,
  reviewNumber,
  snapshotId,
  workspaceId,
  tool,
}: {
  tool?: {
    hidden: boolean;
    onEdit: () => void;
    onLocate?: (path: string) => void;
    target: ReviewTarget;
    staleReason?: string;
  };
  projectId: string;
  reviewNumber?: string;
  snapshotId: string;
  workspaceId: string;
}) {
  const router = useRouter();
  const repositoryPath = getCanonicalRepositoryPath(usePathname());
  const rawPane = useSearchParams().get('reviewPane');
  const [preferredPane, rememberPane] = useViewPreference(
    workspaceReviewPreferenceKey(projectId, workspaceId),
    WORKSPACE_REVIEW_VIEWS,
    'changes'
  );
  const [toolPane, setToolPane] = useState<typeof preferredPane>('changes');
  const pane = tool
    ? toolPane
    : WORKSPACE_REVIEW_VIEWS.includes(rawPane as typeof preferredPane)
      ? (rawPane as typeof preferredPane)
      : preferredPane;
  const { decide, load, retryDecision, overrideReason, setOverrideReason, state } =
    useWorkspaceReviewSnapshot(projectId, workspaceId, snapshotId);
  const snapshot = state.data?.snapshot ?? null;
  const view = snapshot?.transition?.mode === 'transition' ? snapshot.transition : null;
  const decisionView = workspaceDecisionView(state.data);
  const schemaReview = state.data?.schema_review;
  const subjectChanges = workspaceReviewSubjectChanges(schemaReview);
  if (!schemaReview) {
    subjectChanges.content = Boolean(
      view?.change?.base?.digest &&
        view.change.result?.digest &&
        view.change.base.digest !== view.change.result.digest
    );
  }
  const [subject, setSubject] = useWorkspaceReviewSubject(projectId, workspaceId, subjectChanges);
  const baseContent = schemaReview?.baseContent;
  const semanticBase = authoringSemanticContent(baseContent);
  const fieldGroups =
    schemaReview?.baseContent !== undefined && schemaReview.draftContent !== undefined
      ? fieldChangeGroups(schemaReview.baseContent, schemaReview.draftContent)
      : null;
  const changedFields = useMemo(
    () =>
      schemaReview?.baseContent !== undefined && schemaReview.draftContent !== undefined
        ? reviewChangedFields(schemaReview.baseContent, schemaReview.draftContent)
        : undefined,
    [schemaReview?.baseContent, schemaReview?.draftContent]
  );
  const changedCount = changedFields?.length ?? 0;
  const removalCount = changedFields?.filter((row) => row.kind === 'removed').length ?? 0;
  const laterSnapshot = state.laterResult?.snapshot;
  const outcomeSnapshot = laterSnapshot ?? snapshot;
  const outcomeView = outcomeSnapshot?.transition;
  const recorded = state.laterResult?.recorded_outcome ?? state.data?.recorded_outcome;
  const decision =
    recorded?.outcome ??
    (outcomeView?.mode === 'transition' && outcomeView.decision?.observation === 'supplied'
      ? outcomeView.decision.outcome
      : undefined);
  const rejected = decision === 'rejected';
  const commit = recorded?.commit_digest ?? outcomeSnapshot?.objects?.commit?.digest;
  const commitAddress = useRepositoryObjectAddress(
    repositoryPath ? projectId : undefined,
    'commit',
    commit
  );
  const snapshotNumber = reviewNumber ?? state.data?.address_number;
  const branch = snapshot?.review.precondition.refName;
  const workspaceHref = workspaceReviewHref(projectId, workspaceId, {
    branch,
    pane,
    repositoryPath,
  });
  const reviewHref = workspaceReviewHref(projectId, workspaceId, {
    branch,
    pane,
    repositoryPath,
    snapshotId,
    snapshotNumber,
  });
  const laterHref = laterSnapshot
    ? workspaceReviewHref(projectId, workspaceId, {
        branch,
        pane,
        repositoryPath,
        snapshotId: laterSnapshot.snapshotId,
        snapshotNumber: state.laterResult?.address_number,
      })
    : null;
  const composeHref = workspaceReviewHref(projectId, workspaceId, {
    branch,
    mode: 'compose',
    repositoryPath,
  });
  const historyHref = getProjectIdHistoryPath(projectId, {
    branch,
    commit,
    repositoryPath,
    returnTo: reviewHref,
  });
  const stateHref =
    repositoryPath && commitAddress.data
      ? repositoryObjectHref(
          repositoryPath,
          'commits',
          commitAddress.data.number,
          new URLSearchParams({ view: 'overview' })
        )
      : commit && branch
        ? `${repositoryPath ?? getProjectIdRepoPath(projectId)}?${new URLSearchParams({ branch, commit, view: 'overview' }).toString()}`
        : null;

  const errorHeading = state.recovery
    ? 'Decision result unconfirmed'
    : state.refused
      ? 'Decision refused'
      : !view
        ? 'Fixed Review unavailable'
        : state.latestUnavailable
          ? 'Could not refresh decision status'
          : 'Review action unavailable';
  const recoveryNotice = state.error ? (
    <section
      aria-label={errorHeading}
      className="mb-3 rounded-md border border-[var(--status-warning)]/30 bg-[var(--status-warning-muted)] p-4"
      role="alert"
    >
      <h2 className="text-sm font-semibold text-[var(--text-primary)]">{errorHeading}</h2>
      <p className="mt-1 text-xs leading-5 text-[var(--text-secondary)]">{state.error}</p>
      {state.recovery ? (
        <div className="mt-2 space-y-2 text-sm">
          <p>
            The original decision may already have been processed. Check its result before taking
            another action.
          </p>
          {retryDecision && (
            <Button
              size="sm"
              variant="outline"
              disabled={!!tool?.staleReason || state.loading || state.deciding || !retryDecision}
              onClick={() => void retryDecision?.()}
            >
              Retry original decision
            </Button>
          )}
        </div>
      ) : state.refused ? (
        <p className="mt-2 text-xs">
          Refresh this Review or inspect the current Draft before continuing.
        </p>
      ) : state.latestUnavailable ? (
        <p className="mt-2 text-xs leading-5 text-[var(--text-secondary)]">
          {view
            ? 'You can still read this snapshot and its recorded checks. Use Refresh to check for a decision update.'
            : 'Use Refresh to try loading this fixed snapshot again.'}
        </p>
      ) : (
        <p className="mt-2 text-xs text-[var(--text-secondary)]">
          If the Draft or branch has changed,{' '}
          <Link className="underline" href={workspaceHref}>
            open the current draft and prepare a new review
          </Link>
          . This snapshot stays available in Run.
        </p>
      )}
    </section>
  ) : null;
  const stale =
    tool &&
    snapshot &&
    (snapshot.review.precondition.workspaceRevision !== tool.target.workspaceRevision ||
      snapshot.review.precondition.refName !== tool.target.refName ||
      snapshot.review.precondition.refHead !== tool.target.refHead)
      ? 'This snapshot does not match the inspected draft.'
      : tool?.staleReason;
  const readOnly =
    !!state.sessionUnavailable ||
    !(
      state.data?.can_request_accept ||
      state.data?.can_request_reject ||
      state.data?.can_request_override
    );
  const iconRefresh = Boolean(tool && !state.recovery && view);
  const refresh = (
    <Button
      disabled={state.loading || state.deciding}
      onClick={() => void load()}
      size="sm"
      type="button"
      aria-label={iconRefresh ? 'Refresh' : undefined}
      title={iconRefresh ? 'Refresh' : undefined}
      variant={iconRefresh ? 'canvas-ghost' : 'outline'}
    >
      {state.loading ? (
        <Loader2 aria-hidden="true" className="size-4 animate-spin" />
      ) : (
        <RefreshCw aria-hidden="true" className="size-4" />
      )}{' '}
      {state.recovery ? 'Check original result' : iconRefresh ? null : 'Refresh'}
    </Button>
  );
  function renderReview(decisionPanel: ReactNode, primary?: ReactNode, more?: ReactNode) {
    const workbench = (
      <WorkspaceReviewWorkbench
        embedded={Boolean(tool)}
        overview={
          tool && view && (subjectChanges.content || subjectChanges.schema) ? (
            <>
              {subjectChanges.content && (
                <WorkspaceReviewComparison
                  changedFields={changedFields}
                  inlineDetails
                  operations={view.change.operations}
                  reviewRationale={
                    view.claims.rationale.mode === 'unspecified'
                      ? undefined
                      : view.claims.rationale.value
                  }
                  before={schemaReview?.baseContent}
                  after={schemaReview?.draftContent}
                  subject="Content"
                  versionLabel={`Fixed Review · Workspace r${snapshot?.review.precondition.workspaceRevision ?? 'unknown'}`}
                />
              )}
              {subjectChanges.schema && (
                <div className="text-xs">
                  <strong>Schema changes in this review</strong>
                  <ul>
                    {schemaReview?.changes.map((change, index) => (
                      <li key={`${change.path}-${index}`}>
                        <code>{change.path}</code> · {change.summary}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          ) : undefined
        }
        showStatus={!tool || !!(commit || decision || laterHref || state.loading)}
        title={
          tool ? null : (
            <>
              Review ·{' '}
              {snapshot
                ? `Fixed snapshot · Workspace r${snapshot.review.precondition.workspaceRevision}`
                : 'Fixed snapshot'}
            </>
          )
        }
        status={
          laterHref ? (
            <>
              {commit
                ? 'A later snapshot records the commit.'
                : decision && !rejected
                  ? 'Decision recorded. No commit has been recorded for this Review.'
                  : rejected
                    ? 'A later snapshot records the rejection.'
                    : 'A newer Review snapshot is available.'}{' '}
              <Link className="underline" href={laterHref}>
                {commit || rejected ? 'View result snapshot' : 'View newer snapshot'}
              </Link>
            </>
          ) : view && state.loading ? (
            <output>Checking for a decision update…</output>
          ) : commit ? (
            'Committed. This snapshot stays available for reference.'
          ) : rejected ? (
            'Rejected. The Draft is retained for editing; the branch was not changed.'
          ) : decision ? (
            decision === 'overridden' ? (
              'Override recorded. No commit has been recorded for this Review.'
            ) : (
              'Accepted. No commit has been recorded for this Review.'
            )
          ) : (
            'Content, Schema and check results belong to this fixed snapshot.'
          )
        }
        pane={pane}
        onPaneChange={(next) => {
          if (tool) {
            setToolPane(next);
            return;
          }
          rememberPane(next);
          const url = new URL(window.location.href);
          url.searchParams.set('reviewPane', next);
          window.history.replaceState(null, '', url);
        }}
        subject={subject}
        subjectChanges={subjectChanges}
        onSubjectChange={setSubject}
        contentStatus={
          !view ? (
            state.loading ? (
              <output>Loading change review…</output>
            ) : (
              (recoveryNotice ?? <p>The fixed Review is unavailable.</p>)
            )
          ) : undefined
        }
        notice={
          view ? (
            <>
              {recoveryNotice}
              {!tool &&
              subjectChanges.schema &&
              schemaReview?.changes.length &&
              subject === 'content' ? (
                <div className="space-y-1 text-xs">
                  <strong>Schema changes in this review</strong>
                  <ul>
                    {schemaReview.changes.map((change, index) => (
                      <li key={`${change.path}-${index}`}>
                        <code>{change.path}</code> · {change.summary}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {stale && !commit && !decision && (
                <p role="alert">
                  <Clock size={15} aria-hidden="true" className="inline" /> {stale} Review the saved
                  Draft again.
                </p>
              )}
            </>
          ) : undefined
        }
        actions={
          tool ? null : (
            <>
              {stateHref && (
                <Button asChild size="sm" variant="outline">
                  <Link href={stateHref}>View State &amp; export</Link>
                </Button>
              )}
              {!readOnly && (
                <Button asChild size="sm" variant="outline">
                  <Link href={composeHref}>Edit in Compose</Link>
                </Button>
              )}
              {refresh}
            </>
          )
        }
        readiness={
          <>
            {decisionPanel}
            {!view && state.loading ? (
              <output className="block pb-3 text-xs text-[var(--text-secondary)]">
                Loading checks and decision status…
              </output>
            ) : null}
            {commit ? (
              <div className="mt-4 grid gap-2 text-xs">
                <p>
                  Committed · <code className="break-all">{commit}</code>
                </p>
                <Link className="underline" href={historyHref}>
                  View commit in History
                </Link>
              </div>
            ) : null}
          </>
        }
        details={
          snapshot ? (
            <>
              <dl>
                <dt>Snapshot</dt>
                <dd>{snapshotId}</dd>
                {schemaReview ? (
                  <>
                    <dt>Base Schema</dt>
                    <dd>{schemaReview.base.schemaHash ?? schemaReview.base.status}</dd>
                    <dt>Reviewed Schema</dt>
                    <dd>{schemaReview.draft.schemaHash ?? schemaReview.draft.status}</dd>
                  </>
                ) : null}
                <dd>
                  <Link
                    href={checksHref(projectId, {
                      repositoryPath,
                      workspace: workspaceId,
                      returnTo: reviewHref,
                    })}
                  >
                    Workspace check history
                  </Link>
                </dd>
                {commit ? (
                  <dd>
                    <Link
                      href={workspaceReviewHref(projectId, workspaceId, {
                        branch,
                        repositoryPath,
                        tool: 'delivery',
                        returnTo: reviewHref,
                      })}
                    >
                      Open Delivery
                    </Link>
                  </dd>
                ) : null}
              </dl>
              {view ? (
                <ChangeSummary
                  branch={branch ?? null}
                  fieldCount={fieldGroups ? fieldChangeCount(fieldGroups) : null}
                  schemaChangeCount={schemaReview?.changes.length ?? 0}
                  title={fieldGroups?.[0]?.label ?? null}
                  view={view}
                />
              ) : null}
            </>
          ) : null
        }
      >
        {view && pane === 'changes' && subject === 'content' ? (
          <p className="mb-3 text-xs text-[var(--text-secondary)]">
            Content baseline ·{' '}
            <WorkspaceReviewBaseline
              commitHash={snapshot?.review.precondition.refHead}
              stateDigest={view.change.base?.digest}
              available={baseContent !== undefined}
              empty={
                semanticBase
                  ? semanticBase.trees.length === 0 && semanticBase.relations.length === 0
                  : composeValuesEqual(baseContent, {})
              }
            />
          </p>
        ) : null}
        {view ? (
          subject === 'schema' ? (
            <WorkspaceReviewSchemaView
              pane={pane}
              review={schemaReview}
              branch={branch ?? 'main'}
              frozen
              versionLabel={`Fixed Review · Workspace r${snapshot?.review.precondition.workspaceRevision ?? 'unknown'}`}
            />
          ) : pane === 'rendered' ? (
            <WorkspaceReviewContentPreview value={schemaReview?.draftContent} frozen />
          ) : pane === 'yaml' ? (
            <WorkspaceReviewYaml
              base={schemaReview?.baseContent}
              result={schemaReview?.draftContent}
              branch={branch ?? 'main'}
              subject="Content"
              versionLabel={snapshotId}
              frozen
            />
          ) : (
            <>
              <WorkspaceReviewComparison
                inlineDetails={Boolean(tool)}
                operations={view.change.operations}
                reviewRationale={
                  view.claims.rationale.mode !== 'unspecified'
                    ? view.claims.rationale.value
                    : undefined
                }
                before={schemaReview?.baseContent}
                after={schemaReview?.draftContent}
                subject="Content"
                versionLabel={`Fixed Review · Workspace r${snapshot?.review.precondition.workspaceRevision ?? 'unknown'}`}
              />
              <details className="mt-4 text-xs">
                <summary>Recorded operations · {view.change.operations.length}</summary>
                <ChangeReviewChanges groups={null} operations={view.change.operations} />
              </details>
            </>
          )
        ) : null}
      </WorkspaceReviewWorkbench>
    );
    if (tool)
      return (
        <WorkspaceToolFrame
          title={snapshotNumber ? `Review · #${snapshotNumber}` : 'Review'}
          headerActions={
            <>
              <Link className="underline" href={reviewHref}>
                Fixed snapshot
              </Link>
              {iconRefresh && refresh}
            </>
          }
          identity={
            <>
              {branch ?? tool.target.refName} · Workspace r
              {snapshot?.review.precondition.workspaceRevision ?? tool.target.workspaceRevision}
              {subjectChanges.content &&
                (changedCount
                  ? ` · ${changedCount} changed ${changedCount === 1 ? 'field' : 'fields'}`
                  : ' · Content changes')}
              {removalCount > 0 && ` · ${removalCount} removed`}
              {subjectChanges.schema
                ? ` · Schema changed${schemaReview?.changes.length ? ' (' + schemaReview.changes.length + ')' : ''}`
                : ''}
            </>
          }
          hidden={tool.hidden}
          secondary={
            <>
              <Button size="sm" variant="canvas-outline" onClick={tool.onEdit}>
                Edit draft
              </Button>
              {more}
              {!state.recovery && !iconRefresh && refresh}
            </>
          }
          primary={
            stateHref ? (
              <Button asChild size="sm">
                <Link href={stateHref}>View State &amp; export</Link>
              </Button>
            ) : state.recovery ? (
              refresh
            ) : (
              primary
            )
          }
        >
          {workbench}
        </WorkspaceToolFrame>
      );
    return (
      <main
        className={`${stageStyles.scrollGutter} flex h-full min-h-0 min-w-0 flex-col overflow-y-auto bg-[var(--workspace-bg)] text-[var(--text-primary)]`}
      >
        <header className={stageStyles.header}>
          <div className={stageStyles.headerContent}>
            <div className={stageStyles.identity}>
              <Box aria-hidden="true" />
              <span title={workspaceId}>Workspace</span>
            </div>
            {branch ? (
              <span className="inline-flex min-w-0 max-w-full items-center gap-1 text-xs font-mono [overflow-wrap:anywhere]">
                <GitBranch className="size-3.5" aria-hidden="true" />
                {branch}
              </span>
            ) : null}
            <nav aria-label="Workspace stage" className={stageStyles.navigation}>
              <Link href={composeHref}>
                <Pencil aria-hidden="true" /> Compose
              </Link>
              <Link aria-current="page" href={reviewHref}>
                <CheckCircle2 aria-hidden="true" /> Review
              </Link>
            </nav>
            <div className={stageStyles.meta}>
              <Link className={stageStyles.chatToggle} href={workspaceHref}>
                Current draft
              </Link>
            </div>
          </div>
        </header>
        {workbench}
      </main>
    );
  }
  const decisionPanel = decisionView ? (
    <ChangeDecisionPanel
      embedded
      renderLayout={tool ? renderReview : undefined}
      working={state.deciding}
      readOnly={readOnly}
      onLocate={tool?.onLocate}
      reviewLayout
      diagnostics={
        <WorkspaceSchemaDiagnostics
          key={snapshotId}
          projectId={projectId}
          workspaceId={workspaceId}
          frozen
          review={schemaReview}
        />
      }
      contentValidation={schemaReview?.contentValidation}
      historical={Boolean(laterSnapshot || recorded || (decision && !commit))}
      branch={branch ?? null}
      busy={
        readOnly ||
        Boolean(stale) ||
        state.deciding ||
        state.loading ||
        Boolean(state.recovery) ||
        Boolean(state.latestUnavailable)
      }
      onDecide={(outcome, reason) => void decide(outcome, reason)}
      onEdit={tool?.onEdit ?? (() => router.push(composeHref))}
      onOverrideReasonChange={setOverrideReason}
      overrideReason={overrideReason}
      view={decisionView}
      commitBlocker={workspaceCommitBlocker(schemaReview, decisionView)}
      checksHref={checksHref(projectId, {
        repositoryPath,
        recordId: snapshotNumber ? `review-${snapshotNumber}` : `review:${snapshotId}`,
        returnTo: reviewHref,
      })}
    />
  ) : null;
  return tool && decisionPanel ? decisionPanel : renderReview(decisionPanel);
}

function ChangeSummary({
  branch,
  fieldCount,
  schemaChangeCount,
  title,
  view,
}: {
  branch: string | null;
  fieldCount: number | null;
  schemaChangeCount: number;
  title: string | null;
  view: TransitionViewV1;
}) {
  const operationCount = view.change.operations.length;
  const claims = [
    { label: 'Purpose', claim: view.claims.intent },
    { label: 'Reason', claim: view.claims.rationale },
  ].flatMap(({ label, claim }) =>
    claim.mode !== 'unspecified' && claim.value ? [{ label, value: claim.value }] : []
  );
  return (
    <section
      aria-label="Change summary"
      className="rounded-lg border border-[var(--stroke-divider)] bg-[var(--surface-card)] px-4 py-3"
    >
      {title ? (
        <h2 className="text-lg font-semibold leading-7 text-[var(--text-primary)]">{title}</h2>
      ) : null}
      <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
        {schemaChangeCount > 0 ? `${schemaChangeCount} Schema definition changes · ` : ''}
        {fieldCount !== null ? `${fieldCount} ${fieldCount === 1 ? 'field' : 'fields'} · ` : ''}
        {operationCount} {operationCount === 1 ? 'operation' : 'operations'}
        {branch ? (
          <>
            {' '}
            into{' '}
            <span className="font-mono font-semibold text-[var(--text-primary)]">{branch}</span>
          </>
        ) : null}
      </p>
      {claims.length > 0 ? (
        <dl className="mt-3 grid gap-2 border-t border-[var(--stroke-divider)] pt-3 text-xs sm:grid-cols-[80px_minmax(0,1fr)]">
          {claims.map(({ label, value }) => (
            <div className="contents" key={label}>
              <dt className="font-semibold text-[var(--text-tertiary)]">{label}</dt>
              <dd className="leading-5 text-[var(--text-primary)]">{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </section>
  );
}
