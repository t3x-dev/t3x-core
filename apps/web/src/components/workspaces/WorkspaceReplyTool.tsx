import type { WorkspaceAuthoringCard, WorkspaceGenerationPreview } from '@t3x-dev/api-client';
import { ArrowRight, GitCompareArrows } from 'lucide-react';
import { JsonBlock, JsonDetails } from '@/components/shared/JsonView';
import { Button } from '@/components/ui/button';
import {
  type OpenChatTarget,
  type ReplyTarget,
  replyRows,
} from '@/domain/workspaces/chatReferences';
import { useWorkspaceReply } from '@/hooks/workspaces/useWorkspaceReply';
import { ChangeMarker } from './changeMarkers';
import styles from './WorkspaceReplyTool.module.css';
import { WorkspaceSnapshotReview } from './WorkspaceSnapshotReview';
import { WorkspaceToolFrame } from './WorkspaceToolFrame';

function ReplyDiff({
  cards,
  compact = false,
}: {
  cards: WorkspaceAuthoringCard[];
  compact?: boolean;
}) {
  const rows = replyRows(cards);
  return (
    <ul className={styles.diff} data-compact={compact || undefined}>
      {(compact ? rows.slice(0, 2) : rows).map(({ label, path, title, before, after }, index) => {
        const kind = before === undefined ? 'added' : after === undefined ? 'removed' : 'modified';
        return (
          <li key={index + '-' + path}>
            <div className={styles.line}>
              <span data-kind={kind}>
                <ChangeMarker kind={kind} />
              </span>
              <strong>{title ?? label}</strong>
            </div>
            {title && <code>{label}</code>}
            <div className={styles.values}>
              {before !== undefined && <del>{before}</del>}
              {before !== undefined && after !== undefined && (
                <ArrowRight aria-hidden="true" size={14} />
              )}
              {after !== undefined && <ins>{after}</ins>}
            </div>
            {!compact && label !== path && (
              <details>
                <summary>Original path</summary>
                <code>{path}</code>
              </details>
            )}
          </li>
        );
      })}
      {compact && rows.length > 2 && <li>+ {rows.length - 2} more</li>}
    </ul>
  );
}

export function ProposalCard({
  transitionId,
  preview,
  error,
  blocked,
  retry,
  apply,
  open,
}: {
  transitionId: string;
  preview?: WorkspaceGenerationPreview;
  error?: string;
  blocked: boolean;
  retry: () => void;
  apply: () => void;
  open?: OpenChatTarget;
}) {
  return (
    <section className={styles.card} aria-label="Draft preview">
      <strong>Draft preview{preview ? ' · Content r' + preview.compositionRevision : ''}</strong>
      {error ? (
        <p role="alert">
          {error}{' '}
          <Button size="sm" variant="outline" onClick={retry}>
            Retry preview
          </Button>
        </p>
      ) : preview ? (
        <>
          {preview.warnings.length > 0 && (
            <details open>
              <summary>Skipped changes and warnings ({preview.warnings.length})</summary>
              <ul>
                {preview.warnings.map((warning, index) => (
                  <li key={index + '-' + warning}>{warning}</li>
                ))}
              </ul>
            </details>
          )}
          <ReplyDiff cards={preview.cards} compact={!!open} />
          <footer>
            {open && (
              <Button
                size="sm"
                variant="outline"
                data-reply-id={transitionId}
                onClick={(e) => open({ kind: 'candidate', transitionId, preview }, e.currentTarget)}
              >
                <GitCompareArrows aria-hidden="true" />
                View diff
              </Button>
            )}
            {preview.canApply === undefined ? (
              <span>Unable to confirm edit access. Refresh the Draft to check your access.</span>
            ) : preview.canApply === false ? (
              <span>Read only. Edit access is required to apply this proposal.</span>
            ) : (
              <Button size="sm" disabled={blocked} onClick={apply}>
                Apply to Draft
              </Button>
            )}
          </footer>
        </>
      ) : (
        <output>Loading Draft changes…</output>
      )}
    </section>
  );
}

export function WorkspaceReplyTool({
  target,
  projectId,
  workspaceId,
  currentRevision,
  hidden,
  onAll,
  onReturn,
}: {
  target: ReplyTarget;
  projectId: string;
  workspaceId: string;
  currentRevision?: number;
  hidden: boolean;
  onAll: () => void;
  onReturn: () => void;
}) {
  const { changes, error, retry } = useWorkspaceReply(projectId, workspaceId, target);
  if (target.kind === 'snapshot') {
    return (
      <WorkspaceSnapshotReview
        projectId={projectId}
        workspaceId={workspaceId}
        snapshotId={target.snapshotId}
        tool={{ hidden, onReturn }}
      />
    );
  }
  const preview = target.kind === 'candidate' ? target.preview : undefined;
  const failure = target.kind === 'unavailable' ? target.message : error;
  const action = changes?.action;
  const cards = preview?.cards ?? changes?.cards;
  return (
    <WorkspaceToolFrame
      hidden={hidden}
      title={preview ? 'Proposal preview' : 'This reply'}
      identity={
        preview
          ? 'Based on Content r' + preview.compositionRevision
          : action
            ? 'Saved to Draft · Content r' + action.beforeRevision + ' → r' + action.afterRevision
            : undefined
      }
      secondary={
        <Button variant="outline" size="sm" onClick={onReturn}>
          Back to chat
        </Button>
      }
      primary={
        <Button variant="outline" size="sm" onClick={onAll}>
          All changes
        </Button>
      }
    >
      <div className={styles.detail}>
        {failure ? (
          <div role="alert">
            {failure}{' '}
            {error && (
              <Button variant="outline" size="sm" onClick={retry}>
                Retry receipt
              </Button>
            )}
          </div>
        ) : !cards ? (
          <output>Reading saved action…</output>
        ) : (
          <>
            {preview && currentRevision !== preview.compositionRevision && (
              <p>This preview is historical. Check the current Draft before continuing.</p>
            )}
            {preview?.warnings.map((warning, index) => (
              <p key={index + '-' + warning}>{warning}</p>
            ))}
            {cards.length ? (
              <ReplyDiff cards={cards} />
            ) : (
              <p>Detailed changes are unavailable for this reply.</p>
            )}
            {action && (
              <JsonDetails summary={<>Recorded operations ({action.operations.length})</>}>
                <code>{action.actionId}</code>
                <JsonBlock value={action.operations} />
              </JsonDetails>
            )}
          </>
        )}
      </div>
    </WorkspaceToolFrame>
  );
}
