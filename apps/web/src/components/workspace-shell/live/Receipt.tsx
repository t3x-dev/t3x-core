import type { WorkspaceAuthoringAction, WorkspaceAuthoringCard } from '@t3x-dev/api-client';
import { CircleAlert, Clock3, ReceiptText, RotateCw } from 'lucide-react';
import { type ReactNode, useContext, useEffect, useMemo } from 'react';
import { ChangeStatus } from '@/components/changes/ChangeStatus';
import { JsonBlock, JsonDetails } from '@/components/shared/JsonView';
import { formatDate } from '@/domain/format/formatters';
import type { ReplyTarget } from '@/domain/workspaces/chatReferences';
import type { ChatScope, ProposalBlock } from '@/domain/workspaces/richMessages';
import type { ManualReceipt } from '@/hooks/workspaces/useShellSave';
import { useReplyResult, useWorkspaceReply } from '@/hooks/workspaces/useWorkspaceReply';
import type { TabCaption } from '../shell';
import { ToolCard } from '../ToolCard';
import { useReadingPosition } from '../useReadingPosition';
import { ActionRecord, actionRange } from './ActivityCard';
import { LiveProposals } from './ProposalCards';
import styles from './ProposalCards.module.css';
import { proposalWrite } from './ProposalControls';
import ui from './RichMessage.module.css';

type Action = WorkspaceAuthoringAction;

export function manualRange({ input, outcome }: ManualReceipt) {
  return outcome.action
    ? actionRange(outcome.action)
    : 'Content r' +
        input.expected_revision +
        ' → r' +
        (outcome.kind === 'no_change' ? input.expected_revision : outcome.compositionRevision);
}

/** One card for every save, whether it came from chat, the editor or Activity. */
function ReceiptFrame({
  identity,
  saved,
  children,
}: {
  identity?: string;
  saved?: boolean;
  children: ReactNode;
}) {
  const position = useReadingPosition();
  return (
    <ToolCard>
      <div ref={position} className={styles.reader}>
        <div>
          <header className={styles.heading}>
            <div>
              <h2>
                <ReceiptText size={20} data-tone="teal" aria-hidden="true" />
                Receipt
              </h2>
              {identity && <p className={styles.byline}>{identity}</p>}
            </div>
            {saved && (
              <span className={styles.saved}>
                <ChangeStatus stage="draft" />
              </span>
            )}
          </header>
          {children}
        </div>
      </div>
    </ToolCard>
  );
}

function Outcome({
  title,
  message,
  failed,
  retry,
}: {
  title: string;
  message: string;
  failed?: boolean;
  retry: () => void;
}) {
  return (
    <div className={styles.outcome} role={failed ? 'alert' : 'status'}>
      {failed ? (
        <CircleAlert size={18} className={styles.error} aria-hidden="true" />
      ) : (
        <Clock3 size={18} aria-hidden="true" />
      )}
      <div>
        <strong>{title}</strong>
        <p>{message}</p>
        <button type="button" className={ui.link} onClick={retry}>
          <RotateCw size={14} aria-hidden="true" />
          {failed ? 'Retry lookup' : 'Check again'}
        </button>
      </div>
    </div>
  );
}

/** A save whose record is already loaded. */
export function ActionReceipt({
  projectId,
  action,
  cards,
}: {
  projectId: string;
  action: Action;
  cards: WorkspaceAuthoringCard[];
}) {
  return (
    <ReceiptFrame identity={actionRange(action)} saved>
      <ActionRecord projectId={projectId} action={action} cards={cards} />
    </ReceiptFrame>
  );
}

/** A save known only by its address. Look up the exact action and nothing else. */
export function ActionLookup({
  scope,
  actionId,
  known,
}: {
  scope: ChatScope;
  actionId: string;
  known?: Action;
}) {
  const target = useMemo<Extract<ReplyTarget, { kind: 'turn' }>>(
    () => ({ kind: 'turn', actionId }),
    [actionId]
  );
  const { changes, error, retry } = useWorkspaceReply(scope.projectId, scope.workspaceId, target);
  if (changes)
    return (
      <ActionReceipt projectId={scope.projectId} action={changes.action} cards={changes.cards} />
    );
  return (
    <ReceiptFrame identity={known && actionRange(known)} saved={!!known}>
      {error ? (
        <Outcome
          failed
          title={known ? 'Save details unavailable' : 'Receipt unavailable'}
          message={error}
          retry={retry}
        />
      ) : (
        <output className={styles.progress}>Checking receipt…</output>
      )}
    </ReceiptFrame>
  );
}

/** A save that recorded no action, because the draft already had these values. */
export function UnchangedReceipt({ receipt }: { receipt: ManualReceipt }) {
  const { input, outcome } = receipt;
  return (
    <ReceiptFrame identity={manualRange(receipt)} saved={outcome.kind !== 'no_change'}>
      <p>
        {outcome.kind === 'no_change'
          ? 'Already up to date. No action was added.'
          : 'Original save confirmed.'}
      </p>
      <JsonDetails summary={'Recorded request · ' + input.operations.length}>
        <code>{input.request_id}</code>
        <JsonBlock value={input.operations} />
      </JsonDetails>
    </ReceiptFrame>
  );
}

/** Find what happened to an earlier proposal. This never saves it again. */
export function ProposalReceipt({
  scope,
  block,
  showCaption,
}: {
  scope: ChatScope;
  block: ProposalBlock;
  showCaption?: (caption?: TabCaption) => void;
}) {
  const live = useContext(LiveProposals);
  // A prior acknowledgement of this exact request survives a failed detail read.
  const known = live ? proposalWrite(live.proposal, block)?.action : undefined;
  const { transitionId, operationId } = block;
  const actionId = known?.actionId;
  const target = useMemo(
    () => ({ kind: 'turn' as const, operationId, transitionId, actionId }),
    [operationId, transitionId, actionId]
  );
  const result = useReplyResult(scope.projectId, scope.workspaceId, target);
  const { changes, error, retry, status, workspaceRevision } = result;
  const action = changes?.action ?? known;
  const recorded = action?.publishedAt;
  const revision = action?.afterRevision;
  useEffect(() => {
    if (!showCaption || revision === undefined) return;
    const label = 'Receipt · r' + revision;
    showCaption({ label, detail: recorded ? label + ' · ' + formatDate(recorded) : label });
    return () => showCaption();
  }, [recorded, revision, showCaption]);
  if (changes)
    return (
      <ActionReceipt projectId={scope.projectId} action={changes.action} cards={changes.cards} />
    );
  return (
    <ReceiptFrame
      identity={
        action
          ? actionRange(action)
          : workspaceRevision === undefined
            ? 'Original request'
            : 'Workspace r' + workspaceRevision
      }
      saved={!!action}
    >
      {error ? (
        <Outcome
          failed
          title={action ? 'Save details unavailable' : 'Receipt unavailable'}
          message={error}
          retry={retry}
        />
      ) : status ? (
        <Outcome
          title={status === 'no_change' ? 'Already up to date' : 'No save recorded'}
          message={
            status === 'no_change'
              ? 'The draft already had these values.'
              : 'This proposal has no saved action. Ask in chat for a new preview to continue.'
          }
          retry={retry}
        />
      ) : (
        <output className={styles.progress}>Checking receipt…</output>
      )}
      <details>
        <summary>Request details</summary>
        <p>
          Candidate <code>{transitionId}</code>
        </p>
        <p>
          Request <code>{operationId}</code>
        </p>
      </details>
    </ReceiptFrame>
  );
}
