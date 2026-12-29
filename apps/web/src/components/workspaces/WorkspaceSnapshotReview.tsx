'use client';

import { ArrowLeft, Clock, Loader2, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { type ReactNode, useEffect, useMemo } from 'react';
import { PageNumbers, PageTitle, StatusLabel } from '@/components/page/PageLayout';
import { Button } from '@/components/ui/button';
import { countedMessage, shortHash, workspaceMessage } from '@/domain/format/formatters';
import type { ItemStatus } from '@/domain/format/itemStatus';
import { checksHref, checksReturnTo } from '@/domain/project/checks';
import {
  getCanonicalRepositoryPath,
  getProjectIdHistoryPath,
  getProjectIdRepoPath,
  workspaceShellLocation,
} from '@/domain/project/repoPath';
import { draftReviewHref, isBranchDraft } from '@/domain/project/workspaceEntry';
import { authoringSemanticContent } from '@/domain/workspaces/authoringReview';
import {
  changeCheckRows,
  workspaceCommitBlocker,
  workspaceDecisionView,
} from '@/domain/workspaces/changeDecision';
import { composeValuesEqual } from '@/domain/workspaces/composeObjectChanges';
import { documentChanges } from '@/domain/workspaces/proposalChanges';
import { workspaceReviewHref } from '@/domain/workspaces/reviewNavigation';
import { changeMessage } from '@/domain/workspaces/reviewTitle';
import { useActorLabel } from '@/hooks/accounts/useActorLabel';
import { useSessionUserId } from '@/hooks/shared/useSession';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import { useWorkspaceReviewSnapshot } from '@/hooks/workspaces/useWorkspaceReviewSnapshot';
import { ChangeDecisionPanel, type DecisionParts } from './ChangeDecisionPanel';
import { ChangeReviewChanges } from './ChangeReviewChanges';
import { changedPlace, ReviewChangeList } from './ReviewChangeList';
import { useReviewSources } from './ReviewSources';
import type { ReviewTarget } from './useDraftReviewPreparation';
import { WorkspaceReviewComparison } from './WorkspaceReviewComparison';
import {
  WorkspaceReviewBaseline,
  WorkspaceReviewContentPreview,
  WorkspaceReviewSchemaView,
  WorkspaceReviewYaml,
} from './WorkspaceReviewDocuments';
import { useReviewHistory } from './WorkspaceReviewHistory';
import {
  useWorkspaceReviewSubject,
  WORKSPACE_REVIEW_VIEWS,
  WorkspaceReviewWorkbench,
  workspaceReviewPreferenceKey,
  workspaceReviewSubjectChanges,
} from './WorkspaceReviewWorkbench';
import styles from './WorkspaceReviewWorkbench.module.css';
import { WorkspaceToolFrame } from './WorkspaceToolFrame';

export function WorkspaceSnapshotReview({
  projectId,
  reviewNumber,
  snapshotId,
  workspaceId,
  tool,
}: {
  tool?:
    | {
        hidden: boolean;
        /** Leave this out where the panel already leads back. */
        onReturn?: () => void;
        target?: never;
        onEdit?: never;
        onLocate?: never;
        staleReason?: never;
      }
    | {
        hidden: boolean;
        onEdit: () => void;
        onLocate?: (path: string) => void;
        target: ReviewTarget;
        canEdit?: boolean;
        /** The next step after this review was committed. */
        next?: ReactNode;
        syncRequired?: boolean;
        refreshDraft?: (preserveInspected: boolean) => Promise<unknown>;
        onResolved?: (transitionId: string, commit?: string) => void;
        staleReason?: string;
      };
  projectId: string;
  reviewNumber?: string;
  snapshotId: string;
  workspaceId: string;
}) {
  const router = useRouter();
  const userId = useSessionUserId();
  const pathname = usePathname();
  const repositoryPath = getCanonicalRepositoryPath(pathname);
  const params = useSearchParams();
  const returnTo = checksReturnTo(params.get('returnTo'), projectId, pathname);
  const rawPane = params.get('reviewPane');
  const history = useReviewHistory();
  const { value: preferredPane, select: rememberPane } = useViewPreference({
    key: workspaceReviewPreferenceKey(projectId, workspaceId),
    options: WORKSPACE_REVIEW_VIEWS,
    defaultValue: 'changes',
  });

  const pane =
    (!tool || history?.inline) && WORKSPACE_REVIEW_VIEWS.includes(rawPane as typeof preferredPane)
      ? (rawPane as typeof preferredPane)
      : preferredPane;
  const { decide, load, retryDecision, overrideReason, setOverrideReason, state } =
    useWorkspaceReviewSnapshot(projectId, workspaceId, snapshotId, tool ? 'workspace' : 'link');
  const snapshot = state.data?.snapshot ?? null;
  const view = snapshot?.transition?.mode === 'transition' ? snapshot.transition : null;
  // Someone else prepared this Review. Their Draft stays private, so nothing here may lead to it.
  const shared = !!state.data?.shared;
  const decisionView = workspaceDecisionView(state.data, userId ? `user:${userId}` : undefined);
  const schemaReview = state.data?.schema_review;
  const subjectChanges = workspaceReviewSubjectChanges(schemaReview);
  if (state.projectEvidenceOnly) subjectChanges.content = true;
  else if (!schemaReview) {
    subjectChanges.content = Boolean(
      view?.change?.base?.digest &&
        view.change.result?.digest &&
        view.change.base.digest !== view.change.result.digest
    );
  }
  const [subject, setSubject] = useWorkspaceReviewSubject(projectId, workspaceId, subjectChanges);
  const baseContent = schemaReview?.baseContent;
  const semanticBase = authoringSemanticContent(baseContent);
  const changes = useMemo(
    () =>
      schemaReview?.baseContent !== undefined && schemaReview.draftContent !== undefined
        ? documentChanges(schemaReview.baseContent, schemaReview.draftContent, state.data?.moves)
        : undefined,
    [schemaReview?.baseContent, schemaReview?.draftContent, state.data?.moves]
  );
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
  const onResolved = tool?.target && tool.onResolved;
  const transitionId = state.data?.transition_id;
  useEffect(() => {
    if (transitionId && (commit || decision)) onResolved?.(transitionId, commit ?? undefined);
  }, [commit, decision, onResolved, transitionId]);
  const refreshDraft = tool?.target && tool.refreshDraft;
  useEffect(() => {
    if (state.staleReview && refreshDraft)
      void refreshDraft(true).catch(() => {
        // The Workspace owns its refresh error and keeps local edits intact.
      });
  }, [state.staleReview, refreshDraft]);
  const missedCommit =
    decision && !rejected && !commit && (state.staleReview || (tool?.target && tool.syncRequired));
  const snapshotNumber = reviewNumber ?? state.data?.address_number;
  const branch = snapshot?.review.precondition.refName;
  const shell = isBranchDraft(workspaceId, branch, userId);
  const base = repositoryPath ?? getProjectIdRepoPath(projectId);
  const workspaceHref =
    shell && branch
      ? draftReviewHref(base, branch)
      : workspaceReviewHref(projectId, workspaceId, {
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
  const lastEdit = shared ? state.data?.draft_actions?.at(-1)?.actor : undefined;
  const authorId = lastEdit?.delegator?.id ?? lastEdit?.id;
  const actorLabel = useActorLabel([authorId], projectId);
  const author = authorId && actorLabel(authorId);
  const reviewSources = useReviewSources({
    projectId,
    workspaceId,
    actions: state.data?.draft_actions,
    fields: changes?.rows.map(changedPlace),
    returnTo: reviewHref,
    newTab: !!tool,
    shared,
  });
  useEffect(() => {
    if (tool && !tool.hidden && history?.inline?.target.snapshotId === snapshotId && snapshotNumber)
      history.replace(reviewHref);
  }, [history, reviewHref, snapshotNumber, snapshotId, tool]);
  const laterHref = laterSnapshot
    ? workspaceReviewHref(projectId, workspaceId, {
        branch,
        pane,
        repositoryPath,
        snapshotId: laterSnapshot.snapshotId,
        snapshotNumber: state.laterResult?.address_number,
      })
    : null;
  const composeHref = shell
    ? workspaceShellLocation(base, branch)
    : workspaceReviewHref(projectId, workspaceId, {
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

  const readOnly =
    (tool && !tool.target) ||
    !!state.projectEvidenceOnly ||
    !!state.sessionUnavailable ||
    !(
      state.data?.can_request_accept ||
      state.data?.can_request_reject ||
      state.data?.can_request_override
    );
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
          {retryDecision && (!tool || tool.target) && (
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
      ) : !readOnly ? (
        <p className="mt-2 text-xs text-[var(--text-secondary)]">
          {shared ? (
            'If the draft or branch has changed, its author needs to send a new review.'
          ) : (
            <>
              If the Draft or branch has changed,{' '}
              <Link prefetch={false} className="underline" href={workspaceHref}>
                open the current draft and prepare a new review
              </Link>
              . This snapshot stays available in Run.
            </>
          )}
        </p>
      ) : null}
    </section>
  ) : null;
  const stale =
    tool?.target &&
    snapshot &&
    (snapshot.review.precondition.workspaceRevision !== tool.target.workspaceRevision ||
      snapshot.review.precondition.refName !== tool.target.refName ||
      snapshot.review.precondition.refHead !== tool.target.refHead)
      ? 'This snapshot does not match the inspected draft.'
      : (tool?.staleReason ??
        (state.data?.outdated === 'draft'
          ? 'The draft has changed since this review was prepared.'
          : state.data?.outdated === 'branch'
            ? 'The branch has moved since this review was prepared.'
            : undefined));
  const outOfDate = Boolean(stale && !commit && !decision && !laterHref);
  const iconRefresh = Boolean(!state.recovery && view);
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
  const contentValidation = schemaReview?.contentValidation ?? state.recordedValidation;
  const commitBlocker = workspaceCommitBlocker(schemaReview, decisionView);
  const label = snapshotNumber ? `Review · #${snapshotNumber}` : 'Review';
  const name = changes?.total ? changes.name : subjectChanges.schema && view ? 'Schema' : label;
  const status: ItemStatus | undefined = commit
    ? 'Done'
    : !view || state.projectEvidenceOnly || rejected || (laterHref && !decision)
      ? undefined
      : decision
        ? 'Ready'
        : outOfDate ||
            commitBlocker ||
            (view.capabilities.accept.disposition !== 'allowed' &&
              view.capabilities.override.disposition !== 'allowed')
          ? 'Blocked'
          : 'Needs decision';
  const checks = view
    ? changeCheckRows(view, contentValidation).filter((check) => check.status !== 'not_applicable')
    : [];
  const passed = checks.filter((check) => check.status === 'passed').length;
  const changeCount = changes?.total || schemaReview?.changes.length;
  // T3X writes the name of the change as its reason, and older reviews say Edit for Update.
  // Only show what someone else wrote.
  const reason =
    view?.claims.rationale.mode === 'unspecified' ? undefined : view?.claims.rationale.value;
  const written =
    reason &&
    !workspaceMessage.test(reason.trim()) &&
    !countedMessage.test(reason.trim()) &&
    !(
      changes &&
      reason.replace(/^Edit /, 'Update ') === changeMessage(changes, subjectChanges.schema)
    )
      ? reason
      : undefined;
  const outcome = missedCommit ? (
    <span role="alert">
      {tool?.target && tool.syncRequired
        ? 'The branch has changed. No commit was made. Your Draft is preserved. Preview branch changes, sync, then review again.'
        : 'This Review is out of date. No commit was made. Inspect your Draft and review again.'}
    </span>
  ) : commit ? (
    <>
      Committed · <code title={commit}>{shortHash(commit)}</code> ·{' '}
      <Link
        className="text-[var(--action)]! underline decoration-1 underline-offset-[3px]"
        href={historyHref}
      >
        View in History
      </Link>
    </>
  ) : rejected ? (
    'Rejected. The branch was not changed.'
  ) : decision ? (
    decision === 'overridden' ? (
      'Override recorded. No commit has been recorded for this Review.'
    ) : (
      'Accepted. No commit has been recorded for this Review.'
    )
  ) : laterHref ? (
    <>
      A newer review replaces this one.{' '}
      <Link className="underline" href={laterHref}>
        Open the newer review
      </Link>
    </>
  ) : view && state.loading ? (
    <output>Checking for a decision update…</output>
  ) : null;
  const schemaChanges =
    subjectChanges.schema && schemaReview?.changes.length ? (
      <details className="text-xs">
        <summary className="cursor-pointer">
          Schema · {schemaReview.changes.length}{' '}
          {schemaReview.changes.length === 1 ? 'change' : 'changes'}
        </summary>
        <ul className="mt-1">
          {schemaReview.changes.map((change) => (
            <li key={change.path + change.summary}>
              <code>{change.path}</code> · {change.summary}
            </li>
          ))}
        </ul>
      </details>
    ) : null;
  function renderReview({ facts, primary, more, checks: checkList }: DecisionParts) {
    const workbench = (
      <WorkspaceReviewWorkbench
        embedded
        hideNavigation={state.projectEvidenceOnly || !view}
        initiallyExpanded={pane !== 'changes'}
        overview={
          view && changes?.total ? (
            <div className="space-y-3">
              {written && <p className={styles.written}>{written}</p>}
              <ReviewChangeList
                label="Content changes"
                changes={changes.rows}
                operations={shared ? undefined : view.change.operations}
                sources={reviewSources}
              />
              {schemaChanges}
              {reviewSources.others}
            </div>
          ) : undefined
        }
        showStatus={!!outcome}
        title={null}
        status={outcome}
        checks={checkList}
        pane={pane}
        onPaneChange={(next) => {
          rememberPane(next);
          if (tool) {
            if (history?.inline)
              history.replace(
                workspaceReviewHref(projectId, workspaceId, {
                  branch,
                  pane: next,
                  repositoryPath,
                  snapshotId,
                  snapshotNumber,
                })
              );
            return;
          }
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
              {!changes?.total && reviewSources.others}
              {state.projectEvidenceOnly && (
                <p className="text-xs">
                  This shared Run includes the recorded operations and checks. The full Draft and
                  Schema are unavailable.
                </p>
              )}
              {!changes?.total && schemaChanges}
              {tool && stale && !commit && !decision && (
                <p role="alert">
                  <Clock size={15} aria-hidden="true" className="inline" /> {stale} Review the saved
                  Draft again.
                </p>
              )}
            </>
          ) : undefined
        }
        readiness={
          <>
            {facts}
            {!view && state.loading ? (
              <output className="block pb-3 text-xs text-[var(--text-secondary)]">
                Loading checks and decision status…
              </output>
            ) : null}
          </>
        }
        details={
          snapshot ? (
            <>
              <dl>
                <dt>Snapshot</dt>
                <dd>{snapshotId}</dd>
                {view && view.claims.intent.mode !== 'unspecified' && view.claims.intent.value ? (
                  <>
                    <dt>Purpose</dt>
                    <dd>{view.claims.intent.value}</dd>
                  </>
                ) : null}
                <dt>Draft version</dt>
                <dd>{snapshot.review.precondition.workspaceRevision}</dd>
                {schemaReview ? (
                  <>
                    <dt>Base Schema</dt>
                    <dd>{schemaReview.base.schemaHash ?? schemaReview.base.status}</dd>
                    <dt>Reviewed Schema</dt>
                    <dd>{schemaReview.draft.schemaHash ?? schemaReview.draft.status}</dd>
                  </>
                ) : null}
                {!readOnly && !shared && (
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
                )}
                {commit && !readOnly && !shared ? (
                  <dd>
                    <Link
                      prefetch={false}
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
            </>
          ) : null
        }
      >
        {view && !state.projectEvidenceOnly && pane === 'changes' && subject === 'content' ? (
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
          state.projectEvidenceOnly ? (
            <ChangeReviewChanges groups={null} operations={view.change.operations} />
          ) : subject === 'schema' ? (
            <WorkspaceReviewSchemaView
              pane={pane}
              review={schemaReview}
              branch={branch ?? 'main'}
              frozen
              versionLabel="This review"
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
                inlineDetails
                operations={view.change.operations}
                reviewRationale={
                  view.claims.rationale.mode !== 'unspecified'
                    ? view.claims.rationale.value
                    : undefined
                }
                before={schemaReview?.baseContent}
                after={schemaReview?.draftContent}
                subject="Content"
                versionLabel="This review"
              />
              {!shared && (
                <details className="mt-4 text-xs">
                  <summary>Recorded operations · {view.change.operations.length}</summary>
                  <ChangeReviewChanges groups={null} operations={view.change.operations} />
                </details>
              )}
            </>
          )
        ) : null}
      </WorkspaceReviewWorkbench>
    );
    const main =
      commit || readOnly || (outOfDate && shared) ? null : outOfDate && !tool ? (
        <Button asChild size="sm" className="text-[var(--on-accent)]!">
          <Link prefetch={false} href={workspaceHref}>
            Open current draft
          </Link>
        </Button>
      ) : (
        primary
      );
    const action = !commit && state.recovery ? refresh : main;
    if (!tool)
      return (
        <main id="evidence" className={styles.page}>
          <section aria-label={label}>
            {returnTo && (
              <Link prefetch={false} className={styles.back} href={returnTo}>
                <ArrowLeft aria-hidden="true" />
                {/\/checks\/[^/]+\/?$/.test(new URL(returnTo, 'https://t3x.local').pathname)
                  ? 'Back to Run'
                  : /\/reviews\/?$/.test(new URL(returnTo, 'https://t3x.local').pathname)
                    ? 'Back to Reviews'
                    : 'Back to source'}
              </Link>
            )}
            <PageTitle
              title={name}
              status={status}
              action={
                <>
                  {!state.recovery && refresh}
                  {!readOnly && !(shared && outOfDate) && more}
                  {!readOnly && !shared && view && !outOfDate && (
                    <Button asChild size="sm" variant="canvas-outline">
                      <Link prefetch={false} href={composeHref}>
                        {shell
                          ? commit
                            ? 'Continue on ' + branch
                            : 'Open Workspace'
                          : 'Edit in Classic workspace'}
                      </Link>
                    </Button>
                  )}
                  {action}
                </>
              }
            />
            {view && (
              <PageNumbers
                items={[
                  ...(shared && author ? [{ label: 'From', value: author }] : []),
                  {
                    label: 'Review',
                    value: snapshotNumber ? '#' + snapshotNumber : 'Not numbered',
                  },
                  { label: 'Branch', value: branch ?? 'main' },
                  { label: 'Changes', value: changeCount ?? 'Not shown' },
                  ...(shared && author
                    ? []
                    : [{ label: 'Checks passed', value: `${passed} of ${checks.length}` }]),
                ]}
              />
            )}
            {workbench}
          </section>
        </main>
      );
    return (
      <WorkspaceToolFrame
        title={label}
        name={name}
        status={status && <StatusLabel status={status} />}
        headerActions={
          <>
            <Link className="underline" href={reviewHref} target="_blank" rel="noopener noreferrer">
              Open in Reviews
            </Link>
            {!state.recovery && refresh}
          </>
        }
        identity={
          (tool.target || snapshot) &&
          [
            snapshotNumber ? 'Review #' + snapshotNumber : 'Review',
            branch ?? tool.target?.refName,
            changeCount && `${changeCount} ${changeCount === 1 ? 'change' : 'changes'}`,
          ]
            .filter(Boolean)
            .join(' · ')
        }
        hidden={tool.hidden}
        secondary={
          <>
            {!tool.target ? (
              tool.onReturn && (
                <Button size="sm" variant="canvas-outline" onClick={tool.onReturn}>
                  Back to chat
                </Button>
              )
            ) : commit && tool.next ? null : (
              <Button size="sm" variant="canvas-outline" onClick={tool.onEdit}>
                {tool.canEdit === false ? 'Browse draft' : 'Edit draft'}
              </Button>
            )}
            {!readOnly && more}
          </>
        }
        primary={commit ? tool.target && tool.next : action}
      >
        {workbench}
      </WorkspaceToolFrame>
    );
  }
  const decisionPanel = decisionView ? (
    <ChangeDecisionPanel
      embedded
      renderLayout={renderReview}
      working={state.deciding}
      readOnly={readOnly}
      showReject={shared}
      onLocate={tool?.onLocate}
      contentValidation={contentValidation}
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
      outOfDate={
        outOfDate && !tool
          ? `${stale} It can no longer be approved. ${
              shared
                ? 'Its author needs to send a new review.'
                : 'Prepare a new review from the current draft.'
            }`
          : undefined
      }
      commitBlocker={commitBlocker}
      checksHref={checksHref(projectId, {
        repositoryPath,
        recordId: snapshotNumber ? `review-${snapshotNumber}` : `review:${snapshotId}`,
        returnTo: reviewHref,
      })}
    />
  ) : null;
  return decisionPanel ?? renderReview({});
}
