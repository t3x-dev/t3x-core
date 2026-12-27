import type { WorkspaceAuthoringAction, WorkspaceGenerationPreview } from '@t3x-dev/api-client';
import { Check, ChevronRight, ListChecks } from 'lucide-react';
import { createContext, type ReactNode, useContext, useMemo } from 'react';
import { proposalChanges } from '@/domain/workspaces/proposalChanges';
import { type ProposalBlock, savedAction } from '@/domain/workspaces/richMessages';
import { ToolCard } from '../ToolCard';
import { useReadingPosition } from '../useReadingPosition';
import { ActionSources } from './ActionSources';
import { actionRange } from './ActivityCard';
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
      <header className={styles.heading}>
        <div>
          <h2>
            <ListChecks size={20} data-tone="blue" aria-hidden="true" />
            Proposal preview
          </h2>
          <p className={styles.byline}>
            {'Content r' + preview.compositionRevision + ' → Proposal'}
          </p>
        </div>
      </header>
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
