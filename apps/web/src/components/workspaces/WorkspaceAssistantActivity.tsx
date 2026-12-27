'use client';

import type { WorkspaceAuthoringAction, WorkspaceAuthoringCard } from '@t3x-dev/api-client';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  CircleAlert,
  GitPullRequest,
  Loader2,
  Search,
  Sparkles,
} from 'lucide-react';
import { type OpenChatTarget, replyRows, turnTarget } from '@/domain/workspaces/chatReferences';
import type { WorkspaceAssistantActivity as Activity } from '@/hooks/sourceThreads/useSourceThreadGeneration';
import styles from './WorkspaceAssistantActivity.module.css';

export interface AssistantPublication {
  turnId: string;
  kind: 'published' | 'reused' | 'no_change';
  action?: WorkspaceAuthoringAction;
  cards?: WorkspaceAuthoringCard[];
}

export interface AssistantActivityRecord {
  activity: Activity;
  publication?: AssistantPublication | null;
}

const operationLabels: Record<string, string> = {
  askClarification: 'Request clarification',
  readConversationHistory: 'Read conversation history',
  readSchema: 'Read workspace schema',
  readBaseStructure: 'Read base structure',
  readStructure: 'Read current Draft',
  readAction: 'Read saved action',
  readNodeHistory: 'Read node history',
  searchSources: 'Search selected sources',
  calculateTable: 'Calculate from a file',
  requestProposal: 'Generate proposed changes',
  showSchemaChangeCard: 'Prepare Schema confirmation',
  confirmSchemaChange: 'Confirm Schema change',
  applyUserEdit: 'Apply exact edit',
};

function phaseLabel(
  activity: Activity,
  publication?: AssistantPublication | null,
  publishing = false
) {
  if (publishing) return 'Applying to Draft…';
  if (publication?.kind === 'no_change') return 'Draft already contains this change';
  if (publication?.action) return 'Draft updated';
  if (activity.phase === 'error') return 'Processing stopped';
  if (activity.operations.some((operation) => operation.resultStatus === 'blocked'))
    return 'Proposal blocked';
  if (
    activity.phase === 'complete' &&
    activity.operations.some((operation) => operation.resultStatus === 'no_change')
  )
    return 'No Draft changes';
  if (activity.phase === 'saving') return 'Preparing workspace context…';
  if (activity.phase === 'reading') return 'Reading workspace context…';
  if (activity.phase === 'generating') return 'Generating changes…';
  if (activity.phase === 'responding') return 'Writing response…';
  if (activity.operations.some((operation) => operation.question)) return 'Question';
  if (activity.operations.some((operation) => operation.transitionId)) return 'Proposal generated';
  if (
    activity.operations.every(
      (operation) =>
        operation.name.startsWith('read') ||
        ['searchSources', 'calculateTable'].includes(operation.name)
    )
  )
    return 'Reply only · No Draft changes';
  return 'Processed';
}

function operationPath(operation: unknown): string | null {
  if (!operation || typeof operation !== 'object') return null;
  for (const value of Object.values(operation)) {
    if (value && typeof value === 'object' && 'path' in value && typeof value.path === 'string')
      return value.path;
  }
  return null;
}

function changeLabel(path: string) {
  const lastSegment = path.split('/').at(-1) ?? path;
  const key = lastSegment.match(/^\[key=(.+)\]$/)?.[1] ?? lastSegment;
  return key.replaceAll('_', ' ');
}

export function WorkspaceAssistantActivity({
  activity,
  publication,
  publishing = false,
  compact = false,
}: {
  activity: Activity;
  publication?: AssistantPublication | null;
  publishing?: boolean;
  compact?: boolean;
}) {
  const running =
    publishing || (!['complete', 'error'].includes(activity.phase) && !publication?.action);
  const action = publication?.action;
  const label = phaseLabel(activity, publication, publishing);
  const StatusIcon = activity.operations.some((operation) => operation.resultStatus === 'blocked')
    ? CircleAlert
    : Check;

  return (
    <section
      className={styles.activity}
      data-compact={compact || undefined}
      aria-label="Assistant activity"
      aria-live="polite"
    >
      <details className={styles.process} open={running ? true : undefined}>
        <summary className={styles.processToggle}>
          {!running && activity.phase !== 'error' ? (
            <StatusIcon className={styles.completedMark} aria-hidden="true" />
          ) : null}
          <span className={styles.chevron}>
            <ChevronDown aria-hidden="true" />
          </span>
          <strong>{label}</strong>
          {running ? <Loader2 className={styles.spinner} aria-hidden="true" /> : null}
        </summary>
        <div className={styles.steps}>
          <div className={styles.step} data-running={activity.phase === 'saving'}>
            {activity.phase === 'saving' || activity.phase === 'error' ? (
              <Circle aria-hidden="true" />
            ) : (
              <Check aria-hidden="true" />
            )}
            <span>Prepare current Draft and selected sources</span>
          </div>
          {activity.operations.map((operation) => {
            const done = operation.status === 'completed';
            const Icon =
              operation.resultStatus === 'blocked'
                ? CircleAlert
                : done
                  ? Check
                  : !running
                    ? Circle
                    : operation.name === 'requestProposal'
                      ? Sparkles
                      : Search;
            return (
              <div key={operation.id}>
                <div className={styles.step} data-running={running && !done}>
                  <Icon aria-hidden="true" />
                  <span>{operationLabels[operation.name] ?? operation.name}</span>
                  {!done && !running ? <small>Unconfirmed</small> : null}
                  {operation.name === 'requestProposal' && done ? (
                    <small>
                      {operation.resultMessage ??
                        (operation.transitionId ? 'Candidate created' : null)}
                    </small>
                  ) : null}
                </div>
                {operation.warnings?.length ? (
                  <ul>
                    {operation.warnings.map((warning, index) => (
                      <li key={`${index}-${warning}`}>{warning}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            );
          })}
          {action ? (
            <div className={styles.step}>
              <Check aria-hidden="true" />
              <span>Saved to Draft · Content r{action.afterRevision}</span>
            </div>
          ) : null}
          {!running && activity.operations.length === 0 ? (
            <div className={styles.step}>
              <Circle aria-hidden="true" />
              <span>
                {activity.phase === 'error' ? 'No change was confirmed' : 'No tool calls recorded'}
              </span>
            </div>
          ) : null}
        </div>
      </details>
    </section>
  );
}

export interface PublishedTurnChanges {
  action: WorkspaceAuthoringAction;
  cards?: WorkspaceAuthoringCard[];
}

function turnPaths({ action, cards: sourceCards }: PublishedTurnChanges) {
  const rows = replyRows(sourceCards ?? []);
  if (rows.length) return rows.map((row) => row.title ?? changeLabel(row.label));
  const paths = action.operations.map(operationPath).filter((path): path is string => !!path);
  return [...new Set(paths)].map(changeLabel);
}

export function WorkspaceTurnReceipt({
  changes,
  onOpen,
  operationId,
  label = 'This reply',
}: {
  changes: PublishedTurnChanges;
  onOpen: OpenChatTarget;
  operationId?: string;
  label?: string;
}) {
  const paths = turnPaths(changes);
  return (
    <button
      type="button"
      data-reply-id={changes.action.generation?.transitionId ?? changes.action.actionId}
      className={styles.receipt}
      onClick={(e) => onOpen(turnTarget(changes.action, operationId), e.currentTarget)}
    >
      <GitPullRequest aria-hidden="true" />
      <span className={styles.receiptBody}>
        <strong>
          {label} ·{' '}
          {paths.length
            ? `${paths.length} changed ${paths.length === 1 ? 'path' : 'paths'}`
            : 'Draft update'}
        </strong>
        <small>
          {paths[0] ?? 'Draft'} · Content r{changes.action.beforeRevision} → r
          {changes.action.afterRevision}
        </small>
      </span>
      <ChevronRight aria-hidden="true" />
    </button>
  );
}
