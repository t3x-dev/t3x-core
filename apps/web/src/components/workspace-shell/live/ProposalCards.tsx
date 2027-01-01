import type { WorkspaceAuthoringAction, WorkspaceGenerationPreview } from '@t3x-dev/api-client';
import { ChevronRight } from 'lucide-react';
import { createContext, useContext, useMemo } from 'react';
import { ChangeStatus } from '@/components/changes/ChangeStatus';
import { proposalChanges } from '@/domain/workspaces/proposalChanges';
import { type ProposalBlock, savedAction } from '@/domain/workspaces/richMessages';
import { ToolCard } from '../ToolCard';
import { ActionSources } from './ActionSources';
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

// The panel keeps only the values it was opened with. Resolve authority on every render,
// including when a different chat is open or the live list has dropped this proposal.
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
  const refresh = !!saved && live?.refreshPending === saved.actionId;
  const open = !saved && write?.phase !== 'complete';
  return (
    <ToolCard
      title={changes.name}
      status={(saved || open) && <ChangeStatus stage={saved ? 'draft' : 'proposed'} />}
      action={
        refresh ? (
          <button
            type="button"
            className={ui.primary}
            onClick={live.loadLatest}
            disabled={live.loading}
          >
            Refresh draft
          </button>
        ) : (
          button
        )
      }
    >
      {!saved && write?.phase === 'complete' && <output>{write.message}</output>}
      {open && (
        <>
          {current && <ProposalFeedback proposal={current} />}
          {current && <ProposalScope proposal={current} />}
          <ProposalWarnings warnings={current?.preview?.warnings ?? preview.warnings} />
          {!current && (
            <output className={styles.notice}>
              {write?.phase === 'unconfirmed'
                ? 'Save unconfirmed. Check the original receipt.'
                : 'Earlier preview. Only the current proposal can be applied.'}
            </output>
          )}
        </>
      )}
      <ProposalList changes={changes} />
      {/* The quoted words come before the decision, and stay open after it. */}
      <ActionSources expanded projectId={projectId} action={saved ?? preview} />
      <Evidence
        block={block}
        action={saved}
        label={saved ? 'Recorded action' : 'Proposal details'}
      />
    </ToolCard>
  );
}
