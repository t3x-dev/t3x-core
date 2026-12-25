import type { WorkspaceAuthoringAction, WorkspaceGenerationPreview } from '@t3x-dev/api-client';
import {
  Check,
  ChevronRight,
  CircleAlert,
  Clock3,
  ListChecks,
  ReceiptText,
  RotateCw,
} from 'lucide-react';
import { createContext, type ReactNode, useContext, useEffect, useMemo } from 'react';
import { JsonBlock } from '@/components/shared/JsonView';
import { formatDate } from '@/domain/format/formatters';
import { proposalChanges } from '@/domain/workspaces/proposalChanges';
import { type ChatScope, type ProposalBlock, savedAction } from '@/domain/workspaces/richMessages';
import type { ManualReceipt } from '@/hooks/workspaces/useShellSave';
import { useReplyResult } from '@/hooks/workspaces/useWorkspaceReply';
import type { TabCaption } from '../shell';
import { ToolCard } from '../ToolCard';
import { useReadingPosition } from '../useReadingPosition';
import { ActionSources } from './ActionSources';
import { ActionTime, actionRange } from './ActivityCard';
import styles from './ProposalCards.module.css';
import { ProposalList } from './ProposalChanges';
import {
  applyButton,
  type Proposal,
  ProposalFeedback,
  ProposalScope,
  ProposalWarnings,
  proposalWrite,
} from './ProposalControls';
import ui from './RichMessage.module.css';

export const LiveProposals = createContext<{
  proposal: Proposal;
  actions: WorkspaceAuthoringAction[];
  refreshPending?: string;
  loadLatest: () => void;
  loading: boolean;
} | null>(null);

function Frame({ children, action }: { children: ReactNode; action?: ReactNode }) {
  const position = useReadingPosition();
  return (
    <ToolCard action={action}>
      <div ref={position} className={styles.reader}>
        <div>{children}</div>
      </div>
    </ToolCard>
  );
}

function Heading({
  title,
  identity,
  saved,
  time,
}: {
  title: 'Proposal preview' | 'Proposal receipt' | 'Save receipt';
  identity: string;
  saved?: boolean;
  time?: string;
}) {
  const preview = title === 'Proposal preview';
  const Icon = preview ? ListChecks : ReceiptText;
  return (
    <header className={styles.heading}>
      <div>
        <h2>
          <Icon size={20} data-tone="blue" aria-hidden="true" />
          {title}
        </h2>
        <div className={styles.byline}>
          <p>{identity}</p>
          {time && (
            <span className={styles.timestamp}>
              <Clock3 size={13} aria-hidden="true" />
              <ActionTime value={time} />
            </span>
          )}
        </div>
      </div>
      {saved && (
        <span className={styles.success}>
          <Check size={15} aria-hidden="true" />
          Saved to draft
        </span>
      )}
    </header>
  );
}

function Evidence({
  block,
  action,
  label,
}: {
  block: ProposalBlock;
  action?: WorkspaceAuthoringAction;
  label: string;
}) {
  return (
    <details className={styles.evidence}>
      <summary>
        <ChevronRight size={15} aria-hidden="true" />
        {label}
      </summary>
      <dl>
        {action && (
          <>
            <dt>Action</dt>
            <dd>
              <code>{action.actionId}</code>
            </dd>
          </>
        )}
        <dt>Candidate</dt>
        <dd>
          <code>{block.transitionId}</code>
        </dd>
        <dt>Request</dt>
        <dd>
          <code>{block.operationId}</code>
        </dd>
      </dl>
    </details>
  );
}

// A tab retains only the inspected values. Resolve authority on every render,
// including when a different chat is open or the picker has dropped this tool.
export function DraftPreview({
  projectId,
  block,
  preview,
}: {
  block: ProposalBlock;
  projectId: string;
  preview: WorkspaceGenerationPreview;
}) {
  const live = useContext(LiveProposals);
  const controller = live?.proposal;
  const write = controller && proposalWrite(controller, block);
  const saved = write?.action ?? (live ? savedAction(block, live.actions) : undefined);
  const current =
    controller?.transitionId === block.transitionId &&
    controller.operationId === block.operationId &&
    (!controller.preview ||
      (controller.preview.compositionRevision === preview.compositionRevision &&
        controller.preview.workspaceRevision === preview.workspaceRevision))
      ? controller
      : undefined;
  const changes = useMemo(() => proposalChanges(preview.cards), [preview.cards]);
  const button = !saved && current && applyButton(current);
  const footer = saved ? (
    <output className={styles.footer}>
      <span>{actionRange(saved)}</span>
      {live?.refreshPending === saved.actionId && (
        <button type="button" className={ui.link} onClick={live.loadLatest} disabled={live.loading}>
          Refresh draft
        </button>
      )}
      <span className={styles.success}>
        <Check size={15} aria-hidden="true" />
        Saved to draft
      </span>
    </output>
  ) : write?.phase === 'complete' ? (
    <output>{write.message}</output>
  ) : current && (button || current.error || write?.message || current.busy) ? (
    <div className={styles.footer}>
      {current.busy || current.error || write?.message ? (
        <div className={styles.feedback}>
          <ProposalFeedback proposal={current} />
        </div>
      ) : (
        <span>{changes.total > 1 ? 'All ' + changes.total + ' changes' : 'Draft only'}</span>
      )}
      {button}
    </div>
  ) : null;
  return (
    <Frame action={footer}>
      <Heading
        title="Proposal preview"
        identity={'Content r' + preview.compositionRevision + ' → Proposal'}
      />
      {!saved && write?.phase !== 'complete' && (
        <>
          {current && <ProposalScope proposal={current} />}
          <ProposalWarnings warnings={current?.preview?.warnings ?? preview.warnings} />
          {!current ? (
            <output className={styles.notice}>
              {write?.phase === 'unconfirmed'
                ? 'Save unconfirmed. Check the original receipt.'
                : 'Earlier preview. Only the current proposal can be applied.'}
            </output>
          ) : (
            !footer && <ProposalFeedback proposal={current} />
          )}
        </>
      )}
      <ProposalList changes={changes} />
      {saved && <ActionSources projectId={projectId} action={saved} />}
      <Evidence
        block={block}
        action={saved}
        label={saved ? 'Recorded action' : 'Candidate details'}
      />
    </Frame>
  );
}

export function manualRange({ input, outcome }: ManualReceipt) {
  return outcome.action
    ? actionRange(outcome.action)
    : 'Content r' +
        input.expected_revision +
        ' → r' +
        (outcome.kind === 'no_change' ? input.expected_revision : outcome.compositionRevision);
}
export function SaveReceipt({ receipt }: { receipt: ManualReceipt }) {
  const { input, outcome, cards } = receipt;
  return (
    <Frame>
      <Heading
        title="Save receipt"
        identity={manualRange(receipt)}
        saved={outcome.kind !== 'no_change'}
        time={outcome.action?.publishedAt}
      />
      {outcome.kind === 'no_change' ? (
        <p>Already up to date. No action was added.</p>
      ) : cards.length > 0 ? (
        <ProposalList changes={proposalChanges(cards)} />
      ) : (
        <p>Original save confirmed.</p>
      )}
      <details className={styles.evidence}>
        <summary>
          <ChevronRight size={15} aria-hidden="true" />
          Recorded request
        </summary>
        <dl>
          <dt>Request</dt>
          <dd>
            <code>{input.request_id}</code>
          </dd>
          <dt>From</dt>
          <dd>Workspace r{input.expected_workspace_revision}</dd>
          <dt>Operations</dt>
          <dd>{input.operations.length}</dd>
        </dl>
        <JsonBlock className="whitespace-pre-wrap break-words" value={input.operations} />
      </details>
    </Frame>
  );
}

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
  const rows = useMemo(() => changes && proposalChanges(changes.cards), [changes]);
  const recorded = action?.publishedAt;
  const count = rows?.total;
  useEffect(() => {
    if (!showCaption || !recorded || !Number.isFinite(Date.parse(recorded))) return;
    const date = new Date(recorded).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    const changes =
      count === undefined ? '' : ' · ' + count + (count === 1 ? ' change' : ' changes');
    showCaption({
      label: 'Proposal receipt · ' + date,
      detail: 'Proposal receipt · ' + formatDate(recorded) + changes,
    });
    return () => showCaption();
  }, [recorded, count, showCaption]);
  const summary = action
    ? actionRange(action)
    : workspaceRevision === undefined
      ? 'Original request'
      : 'Workspace r' + workspaceRevision;
  return (
    <Frame>
      <Heading
        title="Proposal receipt"
        identity={summary}
        saved={!!action}
        time={action?.publishedAt}
      />
      {action?.deletionConfirmation?.status === 'required' && (
        <ProposalWarnings warnings={['Confirm the deletions in Workspace before review.']} />
      )}
      {rows ? (
        <ProposalList changes={rows} />
      ) : error || status ? (
        <div className={styles.outcome} role={error ? 'alert' : 'status'}>
          {error ? (
            <CircleAlert size={18} className={styles.error} aria-hidden="true" />
          ) : (
            <Clock3 size={18} aria-hidden="true" />
          )}
          <div>
            <strong>
              {error
                ? action
                  ? 'Save details unavailable'
                  : 'Receipt unavailable'
                : status === 'no_change'
                  ? 'Already up to date'
                  : 'No save recorded'}
            </strong>
            <p>
              {error ??
                (status === 'no_change'
                  ? 'The draft already had these values.'
                  : 'This proposal has no saved action. Ask in chat for a new preview to continue.')}
            </p>
            <button type="button" className={ui.link} onClick={retry}>
              <RotateCw size={14} aria-hidden="true" />
              {error ? 'Retry lookup' : 'Check again'}
            </button>
          </div>
        </div>
      ) : (
        <output className={styles.progress}>Checking receipt…</output>
      )}
      {action && <ActionSources projectId={scope.projectId} action={action} />}
      <Evidence
        block={block}
        action={action}
        label={action ? 'Recorded action' : 'Request details'}
      />
    </Frame>
  );
}
