import type { WorkspaceAuthoringAction, WorkspaceAuthoringCard } from '@t3x-dev/api-client';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { type ReplyTarget, replyRows } from '@/domain/workspaces/chatReferences';
import { previewDraftValue } from '@/domain/workspaces/draftStructure';
import type { ChatScope } from '@/domain/workspaces/richMessages';
import { useWorkspaceReply } from '@/hooks/workspaces/useWorkspaceReply';
import { useWorkspaceReviewSnapshot } from '@/hooks/workspaces/useWorkspaceReviewSnapshot';
import type { Tool } from '../shell';
import { ToolCard } from '../ToolCard';
import { useReadingPosition } from '../useReadingPosition';
import styles from './RichMessage.module.css';

// Serialize a subtree only when its card opens. The picker indexes lightweight previews.
export function DocumentValue({ value }: { value: unknown }) {
  return <pre>{JSON.stringify(value, null, 2)}</pre>;
}

function itemSummary(item: unknown) {
  if (item && typeof item === 'object') {
    for (const [key, value] of Object.entries(item))
      if (['title', 'name', 'label'].includes(key) && typeof value === 'string' && value.trim())
        return value;
  }
  return previewDraftValue(item) || 'Empty value';
}

export function ValueSummary({ value }: { value: unknown }) {
  if (!value || typeof value !== 'object')
    return <p className={styles.value}>{previewDraftValue(value) || 'Empty value'}</p>;
  const list = Array.isArray(value);
  const entries = Object.entries(value);
  if (!entries.length) return <p>{list ? 'No items' : 'Empty object'}</p>;
  return (
    <ul className={styles.rows}>
      {entries.slice(0, 3).map(([key, item]) => (
        <li key={key}>
          <span>{list ? Number(key) + 1 : key}</span>
          <p className={styles.value}>
            {list ? itemSummary(item) : previewDraftValue(item) || 'Empty value'}
          </p>
        </li>
      ))}
      {entries.length > 3 && <li>+ {entries.length - 3} more</li>}
    </ul>
  );
}

export function ChangeRows({
  cards,
  compact,
}: {
  cards: WorkspaceAuthoringCard[];
  compact?: boolean;
}) {
  const rows = replyRows(cards);
  if (!rows.length) return <p>No content changes.</p>;
  return (
    <ul className={styles.rows}>
      {(compact ? rows.slice(0, 2) : rows).map(({ label, path, title, before, after }) => (
        <li key={JSON.stringify([path, title, before, after])}>
          <span>
            {title ? title + ' · ' : ''}
            {label || 'Document'}
          </span>
          <div className={styles.values}>
            {before !== undefined && <del>{before}</del>}
            {before !== undefined && after !== undefined && (
              <ArrowRight size={15} aria-label="to" />
            )}
            {after !== undefined && <ins>{after}</ins>}
          </div>
          {!compact && label !== path && <code>{path}</code>}
        </li>
      ))}
      {compact && rows.length > 2 && <li>+ {rows.length - 2} more</li>}
    </ul>
  );
}

export function ReadCard({
  tool,
  identity,
  children,
}: {
  tool: Tool;
  identity?: string;
  children: ReactNode;
}) {
  const position = useReadingPosition();
  return (
    <ToolCard>
      <div className={styles.reader} ref={position}>
        <div>
          <h2>
            <tool.icon data-tone={tool.tone} size={20} />
            {tool.label}
          </h2>
          {identity && <p className={styles.identity}>{identity}</p>}
          {children}
        </div>
      </div>
    </ToolCard>
  );
}

export function actionRange(action: WorkspaceAuthoringAction) {
  return 'Content r' + action.beforeRevision + ' → r' + action.afterRevision;
}

export function ActionDetails({
  scope,
  target,
}: {
  scope: ChatScope;
  target: Extract<ReplyTarget, { kind: 'turn' }>;
}) {
  const { changes, error, retry } = useWorkspaceReply(scope.projectId, scope.workspaceId, target);
  if (error)
    return (
      <div role="alert">
        {error}{' '}
        <button className={styles.link} type="button" onClick={retry}>
          Retry lookup
        </button>
      </div>
    );
  if (!changes) return <output>Checking original action…</output>;
  return (
    <>
      <p>{actionRange(changes.action)}</p>
      <ChangeRows cards={changes.cards} />
      <details>
        <summary>Recorded action</summary>
        <code>{changes.action.actionId}</code>
      </details>
    </>
  );
}

// Read the exact snapshot requested by the link. Do not inherit a live Draft
// or expose a decision through a chat reference.
export function FixedReview({ scope, id }: { scope: ChatScope; id: string }) {
  const { state, load } = useWorkspaceReviewSnapshot(scope.projectId, scope.workspaceId, id);
  const snapshot = state.data?.snapshot;
  if (state.loading) return <output>Loading fixed review…</output>;
  if (
    state.error ||
    !snapshot ||
    snapshot.snapshotId !== id ||
    snapshot.projectId !== scope.projectId ||
    snapshot.workspaceId !== scope.workspaceId
  )
    return (
      <p role="alert">
        {state.error ?? 'This fixed review is unavailable.'}{' '}
        <button className={styles.link} type="button" onClick={() => void load()}>
          Retry lookup
        </button>
      </p>
    );
  const subject = snapshot.review.precondition;
  return (
    <>
      <p>
        {subject.refName} · Workspace r{subject.workspaceRevision}
      </p>
      <ul className={styles.rows}>
        <li>
          Snapshot <code>{snapshot.snapshotId}</code>
        </li>
        <li>
          Base <code>{snapshot.objects.base.digest}</code>
        </li>
        <li>
          Result <code>{snapshot.objects.result.digest}</code>
        </li>
      </ul>
      <details>
        <summary>Review evidence</summary>
        <pre>{JSON.stringify(snapshot.review, null, 2)}</pre>
      </details>
    </>
  );
}

export function ToolLink({
  tool,
  open,
  children,
}: {
  tool: Tool;
  open: (tool: Tool, source: HTMLButtonElement) => void;
  children?: ReactNode;
}) {
  return (
    <button type="button" className={styles.link} onClick={(e) => open(tool, e.currentTarget)}>
      {children ?? tool.label}
      <ArrowUpRight size={15} aria-hidden="true" />
    </button>
  );
}
