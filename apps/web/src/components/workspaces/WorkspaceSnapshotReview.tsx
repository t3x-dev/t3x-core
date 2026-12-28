'use client';

import type { TransitionViewV1 } from '@t3x-dev/core';
import { Clock, Loader2, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { type ReactNode, useEffect, useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { shortHash } from '@/domain/format/formatters';
import { checksHref, checksReturnTo } from '@/domain/project/checks';
import {
  getCanonicalRepositoryPath,
  getProjectIdHistoryPath,
  getProjectIdRepoPath,
  workspaceShellLocation,
} from '@/domain/project/repoPath';
import { draftReviewHref, isBranchDraft } from '@/domain/project/workspaceEntry';
import { authoringSemanticContent } from '@/domain/workspaces/authoringReview';
import { workspaceCommitBlocker, workspaceDecisionView } from '@/domain/workspaces/changeDecision';
import { fieldChangeGroups } from '@/domain/workspaces/changeFields';
import { composeValuesEqual } from '@/domain/workspaces/composeObjectChanges';
import { reviewChangedFields, reviewRowId } from '@/domain/workspaces/reviewComparison';
import { workspaceReviewHref } from '@/domain/workspaces/reviewNavigation';
import { useSessionUserId } from '@/hooks/shared/useSession';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import { useWorkspaceReviewSnapshot } from '@/hooks/workspaces/useWorkspaceReviewSnapshot';
import { ChangeDecisionPanel } from './ChangeDecisionPanel';
import { ChangeReviewChanges } from './ChangeReviewChanges';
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
import { WorkspaceSchemaDiagnostics } from './WorkspaceSchemaDiagnostics';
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
        /** Leave this out where the surrounding tab already leads back. */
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
        onScope?: () => void;
        canEdit?: boolean;
        renderCommit?: (hash: string) => ReactNode;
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
  const decisionView = workspaceDecisionView(state.data);
  const schemaReview = state.data?.schema_review;
  const baseCommit = snapshot?.review.precondition.refHead;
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
  const fieldGroups =
    schemaReview?.baseContent !== undefined && schemaReview.draftContent !== undefined
      ? fieldChangeGroups(schemaReview.baseContent, schemaReview.draftContent)
      : null;
  const changedFields = useMemo(
    () =>
      schemaReview?.baseContent !== undefined && schemaReview.draftContent !== undefined
        ? reviewChangedFields(
            schemaReview.baseContent,
            schemaReview.draftContent,
            state.data?.moves
          )
        : undefined,
    [schemaReview?.baseContent, schemaReview?.draftContent, state.data?.moves]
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
  const userId = useSessionUserId();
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
  const reviewSources = useReviewSources({
    projectId,
    workspaceId,
    actions: state.data?.draft_actions,
    fields: changedFields?.map((row) => ({
      id: reviewRowId(row),
      path: row.node.path,
      move: row.move,
    })),
    returnTo: reviewHref,
    newTab: !!tool,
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
          If the Draft or branch has changed,{' '}
          <Link prefetch={false} className="underline" href={workspaceHref}>
            open the current draft and prepare a new review
          </Link>
          . This snapshot stays available in Run.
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
  function renderReview(decisionPanel: ReactNode, primary?: ReactNode, more?: ReactNode) {
    const workbench = (
      <WorkspaceReviewWorkbench
        embedded
        hideNavigation={state.projectEvidenceOnly || !view}
        initiallyExpanded={pane !== 'changes' || params.get('schemaDiagnostics') === '1'}
        overview={
          schemaReview && view && subjectChanges.content ? (
            <div className="space-y-3">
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
                versionLabel="This review"
                reviewSources={reviewSources}
              />
              {reviewSources.others}
            </div>
          ) : undefined
        }
        showStatus={!!(commit || decision || laterHref || state.loading)}
        title={null}
        status={
          missedCommit ? (
            <span role="alert">
              {tool?.target && tool.syncRequired
                ? 'The branch has changed. No commit was made. Your Draft is preserved. Preview branch changes, sync, then review again.'
                : 'This Review is out of date. No commit was made. Inspect your Draft and review again.'}
            </span>
          ) : laterHref ? (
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
              {!(schemaReview && subjectChanges.content) && reviewSources.others}
              {state.projectEvidenceOnly && (
                <p className="text-xs">
                  This shared Run includes the recorded operations and checks. The full Draft and
                  Schema are unavailable.
                </p>
              )}
              {subjectChanges.schema && schemaReview?.changes.length ? (
                <section className="space-y-1 text-xs" aria-label="Schema comparison basis">
                  <p>
                    <strong>Full draft review</strong> ·{' '}
                    {baseCommit === null ? (
                      'No base commit'
                    ) : baseCommit ? (
                      <>
                        Base commit <code title={baseCommit}>{shortHash(baseCommit)}</code>
                      </>
                    ) : (
                      'Branch base'
                    )}
                    {' · '}
                    {schemaReview.base.schemaHash ? (
                      <>
                        Schema{' '}
                        <code title={schemaReview.base.schemaHash}>
                          {shortHash(schemaReview.base.schemaHash)}
                        </code>
                      </>
                    ) : schemaReview.base.status === 'unbound' ? (
                      'No Schema'
                    ) : (
                      'Unknown Schema'
                    )}
                    {' → '}
                    {schemaReview.draft.schemaHash ? (
                      <>
                        Reviewed Schema{' '}
                        <code title={schemaReview.draft.schemaHash}>
                          {shortHash(schemaReview.draft.schemaHash)}
                        </code>
                      </>
                    ) : schemaReview.draft.status === 'unbound' ? (
                      'No Schema'
                    ) : (
                      'Unknown Schema'
                    )}
                  </p>
                  <details>
                    <summary className="cursor-pointer text-[var(--text-secondary)]">
                      Schema changes in this review · {schemaReview.changes.length} · Includes any
                      earlier draft edits
                    </summary>
                    <ul className="mt-1">
                      {schemaReview.changes.map((change, index) => (
                        <li key={`${change.path}-${index}`}>
                          <code>{change.path}</code> · {change.summary}
                        </li>
                      ))}
                    </ul>
                  </details>
                </section>
              ) : null}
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
            {decisionPanel}
            {!view && state.loading ? (
              <output className="block pb-3 text-xs text-[var(--text-secondary)]">
                Loading checks and decision status…
              </output>
            ) : null}
            {commit ? (
              <div className={styles.committed}>
                <p>
                  Committed · <code title={commit}>{shortHash(commit)}</code>
                </p>
                <Link className="text-[var(--accent-commit)]" href={historyHref}>
                  View commit in History
                </Link>
                {tool?.target && tool.renderCommit?.(commit)}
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
                {!readOnly && (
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
                {commit && !readOnly ? (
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
              {view ? (
                <ChangeSummary
                  branch={branch ?? null}
                  fieldCount={changedFields?.length ?? null}
                  schemaChangeCount={schemaReview?.changes.length ?? 0}
                  title={fieldGroups?.[0]?.label ?? null}
                  view={view}
                />
              ) : null}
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
              <details className="mt-4 text-xs">
                <summary>Recorded operations · {view.change.operations.length}</summary>
                <ChangeReviewChanges groups={null} operations={view.change.operations} />
              </details>
            </>
          )
        ) : null}
      </WorkspaceReviewWorkbench>
    );
    const frame = (
      <WorkspaceToolFrame
        title={snapshotNumber ? `Review · #${snapshotNumber}` : 'Review'}
        headerActions={
          <>
            {tool ? (
              <Link
                className="underline"
                href={reviewHref}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open in Reviews
              </Link>
            ) : (
              <>
                {returnTo && (
                  <Link prefetch={false} className="underline" href={returnTo}>
                    {/\/checks\/[^/]+\/?$/.test(new URL(returnTo, 'https://t3x.local').pathname)
                      ? 'Back to Run'
                      : /\/reviews\/?$/.test(new URL(returnTo, 'https://t3x.local').pathname)
                        ? 'Back to Reviews'
                        : 'Back to source'}
                  </Link>
                )}
                {view && !readOnly && (
                  <nav aria-label="Workspace stage" className="flex flex-wrap items-center gap-3">
                    <Link prefetch={false} href={composeHref} draggable={false}>
                      {shell ? 'Workspace' : 'Classic workspace'}
                    </Link>
                    <Link
                      aria-current="page"
                      className="font-semibold"
                      href={reviewHref}
                      draggable={false}
                    >
                      Review
                    </Link>
                    <Link
                      prefetch={false}
                      className="underline"
                      href={workspaceHref}
                      draggable={false}
                    >
                      Current draft
                    </Link>
                  </nav>
                )}
              </>
            )}
            {!state.recovery && refresh}
          </>
        }
        identity={
          (tool?.target || snapshot) && (
            <>
              {branch ?? tool?.target?.refName}
              {state.projectEvidenceOnly
                ? ' · Read-only snapshot'
                : subjectChanges.content &&
                  (changedCount
                    ? ` · ${changedCount} ${changedFields?.some((row) => row.move) ? 'changes' : changedCount === 1 ? 'changed field' : 'changed fields'}`
                    : ' · Content changes')}
              {removalCount > 0 && ` · ${removalCount} removed`}
              {subjectChanges.schema
                ? ` · Schema changed${schemaReview?.changes.length ? ' (' + schemaReview.changes.length + ')' : ''}`
                : ''}
            </>
          )
        }
        hidden={tool?.hidden}
        secondary={
          tool || (!readOnly && view) ? (
            <>
              {tool && !tool.target ? (
                tool.onReturn && (
                  <Button size="sm" variant="canvas-outline" onClick={tool.onReturn}>
                    Back to chat
                  </Button>
                )
              ) : tool?.target && commit && tool.renderCommit ? null : tool ? (
                <Button size="sm" variant="canvas-outline" onClick={tool.onEdit}>
                  {tool.canEdit === false ? 'Browse draft' : 'Edit draft'}
                </Button>
              ) : (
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
              {tool?.target && tool.onScope && (
                <Button
                  size="sm"
                  variant="canvas-outline"
                  disabled={state.deciding || !!state.recovery}
                  onClick={tool.onScope}
                >
                  Back to changes
                </Button>
              )}
              {!readOnly && more}
            </>
          ) : null
        }
        primary={
          commit ? null : state.recovery ? (
            refresh
          ) : readOnly ? null : outOfDate && !tool ? (
            <Button asChild size="sm" className="text-[var(--on-accent)]!">
              <Link prefetch={false} href={workspaceHref}>
                Open current draft
              </Link>
            </Button>
          ) : (
            primary
          )
        }
      >
        {workbench}
      </WorkspaceToolFrame>
    );
    return tool ? (
      frame
    ) : (
      <main id="evidence" className="mx-auto flex h-full min-h-0 w-full max-w-5xl flex-col">
        {frame}
      </main>
    );
  }
  const decisionPanel = decisionView ? (
    <ChangeDecisionPanel
      embedded
      renderLayout={renderReview}
      working={state.deciding}
      readOnly={readOnly}
      onLocate={tool?.onLocate}
      reviewLayout
      diagnostics={
        !state.projectEvidenceOnly && (
          <WorkspaceSchemaDiagnostics
            key={snapshotId}
            projectId={projectId}
            workspaceId={workspaceId}
            frozen
            review={schemaReview}
          />
        )
      }
      contentValidation={schemaReview?.contentValidation ?? state.recordedValidation}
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
          ? `${stale} It can no longer be approved. Prepare a new review from the current draft.`
          : undefined
      }
      commitBlocker={workspaceCommitBlocker(schemaReview, decisionView)}
      checksHref={checksHref(projectId, {
        repositoryPath,
        recordId: snapshotNumber ? `review-${snapshotNumber}` : `review:${snapshotId}`,
        returnTo: reviewHref,
      })}
    />
  ) : null;
  return decisionPanel ?? renderReview(null);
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
