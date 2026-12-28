'use client';

import type { WorkspaceFullSchemaReview } from '@t3x-dev/api-client';
import { ChevronRight, Code2, Eye, GitCompareArrows } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { composeValuesEqual } from '@/domain/workspaces/composeObjectChanges';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import styles from './WorkspaceReviewWorkbench.module.css';

export const WORKSPACE_REVIEW_VIEWS = ['changes', 'yaml', 'rendered'] as const;
export type WorkspaceReviewPane = (typeof WORKSPACE_REVIEW_VIEWS)[number];
export type WorkspaceReviewSubject = 'content' | 'schema';
export type WorkspaceReviewSubjectChanges = Record<WorkspaceReviewSubject, boolean>;
const SUBJECTS = ['content', 'schema'] as const;
const VIEWS = [
  { id: 'changes', label: 'Structure', detail: 'Before → After', icon: GitCompareArrows },
  { id: 'yaml', label: 'YAML', detail: 'Complete text', icon: Code2 },
  { id: 'rendered', label: 'Preview', detail: 'Result structure', icon: Eye },
] as const;

export function workspaceReviewPreferenceKey(projectId: string, workspaceId: string) {
  return `t3x.workspace-view:${projectId}:${workspaceId}:review`;
}

export function workspaceReviewSubjectChanges(
  review: WorkspaceFullSchemaReview | null | undefined
): WorkspaceReviewSubjectChanges {
  return {
    content: Boolean(review && !composeValuesEqual(review.baseContent, review.draftContent)),
    schema: Boolean(
      review &&
        review.base.status !== 'unknown' &&
        review.draft.status !== 'unknown' &&
        (review.base.status !== review.draft.status ||
          review.base.schemaHash !== review.draft.schemaHash)
    ),
  };
}

export function useWorkspaceReviewSubject(
  projectId: string,
  workspaceId: string,
  changes: WorkspaceReviewSubjectChanges
) {
  const { value: preferred, select: remember } = useViewPreference({
    key: `${workspaceReviewPreferenceKey(projectId, workspaceId)}:subject`,
    options: SUBJECTS,
    defaultValue: 'content',
  });
  const subject = changes[preferred]
    ? preferred
    : changes.content
      ? 'content'
      : changes.schema
        ? 'schema'
        : preferred;
  return [subject, remember] as const;
}

/** Presentation only: the caller owns the current Draft or the immutable Review data. */
export function WorkspaceReviewWorkbench({
  embedded = false,
  showStatus = !embedded,
  overview,
  initiallyExpanded,
  title,
  status,
  actions,
  details,
  notice,
  pane,
  onPaneChange,
  viewAction,
  hideNavigation = false,
  loading = false,
  subject,
  onSubjectChange,
  subjectChanges,
  emptyState,
  contentStatus,
  sidebar,
  readiness,
  checks,
  readinessBelowDetails = false,
  children,
}: {
  embedded?: boolean;
  showStatus?: boolean;
  overview?: ReactNode;
  initiallyExpanded?: boolean;
  title: ReactNode;
  status: ReactNode;
  actions?: ReactNode;
  details?: ReactNode;
  notice?: ReactNode;
  pane: WorkspaceReviewPane;
  viewAction?: ReactNode;
  hideNavigation?: boolean;
  loading?: boolean;
  onPaneChange: (pane: WorkspaceReviewPane) => void;
  subject: WorkspaceReviewSubject;
  onSubjectChange: (subject: WorkspaceReviewSubject) => void;
  subjectChanges: WorkspaceReviewSubjectChanges;
  emptyState?: ReactNode;
  contentStatus?: ReactNode;
  sidebar?: ReactNode;
  readiness: ReactNode;
  /** Shown after the change, because the change comes first. */
  checks?: ReactNode;
  readinessBelowDetails?: boolean;
  children: ReactNode;
}) {
  const [showDetails, setExpanded] = useState<boolean>();
  const expanded = showDetails ?? Boolean(initiallyExpanded);
  const inSidebar = readinessBelowDetails && Boolean(sidebar);
  const reviewActions = readiness ? (
    <section
      className={inSidebar ? undefined : styles.readiness}
      aria-label="Review checks and actions"
    >
      {readiness}
    </section>
  ) : null;
  return (
    <section
      className={styles.workbench}
      aria-label="Workspace Review"
      data-embedded={embedded || undefined}
      data-overview={!!overview || undefined}
    >
      {title || actions || showStatus ? (
        <header className={styles.heading} data-design-banner={embedded ? undefined : true}>
          <div>
            {title && <h1>{title}</h1>}
            {showStatus && <p>{status}</p>}
          </div>
          <div className={styles.actions}>{actions}</div>
        </header>
      ) : null}
      {!inSidebar && reviewActions}
      {notice ? <div className={styles.notice}>{notice}</div> : null}
      {overview && (
        <div className={styles.overview}>
          {!expanded && overview}
          {checks}
          <button
            type="button"
            className={styles.expandDetails}
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            <ChevronRight size={14} aria-hidden="true" /> Details
          </button>
        </div>
      )}
      {!overview && checks ? <div className={styles.checks}>{checks}</div> : null}
      {(!overview || expanded) && (
        <>
          {!hideNavigation ? (
            <div className={styles.toolbar} data-design-tools>
              <nav className={styles.subjects} aria-label="Review subject">
                {SUBJECTS.map((item) => (
                  <button
                    type="button"
                    key={item}
                    aria-pressed={subject === item && subjectChanges[item]}
                    disabled={loading || !subjectChanges[item]}
                    title={
                      !loading && !subjectChanges[item]
                        ? `No ${item === 'content' ? 'Content' : 'Schema'} changes available to review`
                        : undefined
                    }
                    onClick={() => onSubjectChange(item)}
                  >
                    {item === 'content' ? 'Content' : 'Schema'}
                  </button>
                ))}
              </nav>
              {viewAction}
              <nav className={styles.views} aria-label="Review views">
                {VIEWS.map(({ id, label, detail, icon: Icon }) => (
                  <button
                    type="button"
                    key={id}
                    disabled={loading}
                    aria-label={label}
                    aria-current={pane === id ? 'page' : undefined}
                    onClick={() => {
                      if (overview) setExpanded(true);
                      onPaneChange(id);
                    }}
                  >
                    <Icon aria-hidden="true" />
                    <span>
                      <strong>{label}</strong>
                      <small>{detail}</small>
                    </span>
                  </button>
                ))}
              </nav>
            </div>
          ) : null}
          <div className={styles.body} data-has-inspector={Boolean(sidebar)}>
            <div className={styles.main}>
              <div className={styles.content} data-review-pane={pane} data-review-subject={subject}>
                {contentStatus ??
                  (loading ? (
                    <output className={styles.empty}>Loading change review…</output>
                  ) : subjectChanges.content || subjectChanges.schema ? (
                    children
                  ) : (
                    (emptyState ?? (
                      <p className={styles.empty}>
                        No Content or Schema changes available to review.
                      </p>
                    ))
                  ))}
              </div>
              {details ? (
                <details className={styles.details}>
                  <summary>Version details</summary>
                  {details}
                </details>
              ) : null}
            </div>
            {sidebar ? (
              <aside className={styles.sidebar} aria-label="Review Details">
                <div className={styles.sidebarContent}>
                  {sidebar}
                  {inSidebar && reviewActions}
                </div>
              </aside>
            ) : null}
          </div>
        </>
      )}
    </section>
  );
}
