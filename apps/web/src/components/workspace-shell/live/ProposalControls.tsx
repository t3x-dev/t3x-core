import { AlertTriangle, LoaderCircle } from 'lucide-react';
import type { ProposalBlock } from '@/domain/workspaces/richMessages';
import type { useChatProposal } from '@/hooks/workspaces/useChatProposal';
import styles from './ProposalCards.module.css';
import ui from './RichMessage.module.css';

export type Proposal = ReturnType<typeof useChatProposal>;

export function proposalWrite(proposal: Proposal, block: ProposalBlock) {
  const write = proposal.write;
  return write?.id === block.transitionId && write.operationId === block.operationId
    ? write
    : undefined;
}

export function ProposalWarnings({ warnings }: { warnings: string[] }) {
  if (!warnings.length) return null;
  return (
    <ul className={styles.warnings}>
      {warnings.map((warning) => (
        <li key={warning}>
          <AlertTriangle size={16} aria-label="Warning" />
          {warning}
        </li>
      ))}
    </ul>
  );
}

// Both surfaces use the same controller, including its in-flight guard and retry identity.
export function applyButton(proposal: Proposal) {
  const write = proposal.currentWrite;
  if (
    proposal.preview?.canApply !== true ||
    write?.phase === 'refused' ||
    write?.phase === 'complete'
  )
    return null;
  return (
    <button
      type="button"
      className={ui.primary}
      disabled={!proposal.canApply}
      onClick={() => void proposal.apply()}
    >
      {write?.phase === 'unconfirmed' ? 'Retry same save' : 'Apply to draft'}
    </button>
  );
}

export function ProposalFeedback({ proposal }: { proposal: Proposal }) {
  const { preview, currentWrite: write, error } = proposal;
  return (
    <>
      {preview && !preview.canApply && (
        <p className={styles.note}>Read only. Applying this proposal is unavailable.</p>
      )}
      {error && (
        <div role="alert" className={styles.error}>
          {error}{' '}
          <button className={ui.link} onClick={proposal.retry} type="button">
            Retry preview
          </button>
        </div>
      )}
      {write?.message && (
        <div role="alert" className={styles.error}>
          {write.phase === 'unconfirmed' && 'Save unconfirmed. '}
          {write.message}
        </div>
      )}
      {proposal.busy ? (
        <output className={styles.progress}>
          <LoaderCircle size={15} aria-hidden="true" />
          {write?.phase === 'checking' ? 'Checking save…' : 'Applying to draft…'}
        </output>
      ) : (
        !preview &&
        !error &&
        !write?.message && <output className={styles.progress}>Checking proposal…</output>
      )}
    </>
  );
}
