import type { WorkspaceAuthoringAction, WorkspaceAuthoringCard } from '@t3x-dev/api-client';
import { CircleAlert, Clock3, RotateCw } from 'lucide-react';
import { type ReactNode, useContext, useMemo } from 'react';
import { ChangeStatus } from '@/components/changes/ChangeStatus';
import { JsonBlock, JsonDetails } from '@/components/shared/JsonView';
import type { ReplyTarget } from '@/domain/workspaces/chatReferences';
import { proposalChanges } from '@/domain/workspaces/proposalChanges';
import type { ChatScope, ProposalBlock } from '@/domain/workspaces/richMessages';
import type { ManualReceipt } from '@/hooks/workspaces/useShellSave';
import { useReplyResult, useWorkspaceReply } from '@/hooks/workspaces/useWorkspaceReply';
import { ToolCard } from '../ToolCard';
import { ActionRecord, actionRange } from './ActivityCard';
import { LiveProposals } from './ProposalCards';
import styles from './ProposalCards.module.css';
import { proposalWrite } from './ProposalControls';
import ui from './RichMessage.module.css';

type Action = WorkspaceAuthoringAction;

/** One card for every save, whether it came from chat, the editor or Activity. */
function ReceiptFrame({
  title = 'Receipt',
  saved,
  children,
}: {
  title?: string;
  saved?: boolean;
  children: ReactNode;
}) {
  return (
    <ToolCard title={title} status={saved && <ChangeStatus stage="draft" />}>
      {children}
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
    <ReceiptFrame title={proposalChanges(cards).name} saved>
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
    <ReceiptFrame saved={!!known}>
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
      {known && (
        <details>
          <summary>Recorded action</summary>
          <p>{actionRange(known)}</p>
        </details>
      )}
    </ReceiptFrame>
  );
}

/** A save that recorded no action, because the draft already had these values. */
export function UnchangedReceipt({ receipt }: { receipt: ManualReceipt }) {
  const { input, outcome } = receipt;
  return (
    <ReceiptFrame saved={outcome.kind !== 'no_change'}>
      <p>
        {outcome.kind === 'no_change'
          ? 'Already up to date. No action was added.'
          : 'Original save confirmed.'}
      </p>
      <JsonDetails summary={'Recorded request · ' + input.operations.length}>
        <p>Based on content version {input.expected_revision}</p>
        <code>{input.request_id}</code>
        <JsonBlock value={input.operations} />
      </JsonDetails>
    </ReceiptFrame>
  );
}

/** Find what happened to an earlier proposal. This never saves it again. */
export function ProposalReceipt({ scope, block }: { scope: ChatScope; block: ProposalBlock }) {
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
  if (changes)
    return (
      <ActionReceipt projectId={scope.projectId} action={changes.action} cards={changes.cards} />
    );
  return (
    <ReceiptFrame saved={!!action}>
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
        {action ? (
          <p>{actionRange(action)}</p>
        ) : (
          workspaceRevision !== undefined && <p>Draft version {workspaceRevision}</p>
        )}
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
