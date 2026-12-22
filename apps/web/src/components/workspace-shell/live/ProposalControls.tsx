import { AlertTriangle, LoaderCircle } from 'lucide-react';
import { useContext } from 'react';
import type { ProposalBlock } from '@/domain/workspaces/richMessages';
import type { useChatProposal } from '@/hooks/workspaces/useChatProposal';
import { LiveEditing } from './FieldEditor';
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

export function ProposalScope({ proposal }: { proposal: Proposal }) {
  const local = useContext(LiveEditing);
  if (
    !proposal.preview?.canApply ||
    proposal.currentWrite?.phase === 'complete' ||
    proposal.currentWrite?.phase === 'refused'
  )
    return null;
  if (local?.saving.frozen)
    return <p className={styles.note}>Finish the current save before applying this proposal.</p>;
  if (local?.dirty)
    return (
      <p className={styles.note}>
        Resolve your local changes first.{' '}
        <button type="button" className={ui.link} onClick={() => local.open('save')}>
          Review local changes
        </button>
      </p>
    );
  return (
    <p className={styles.note}>
      Applies the entire proposal to the draft, including collapsed groups.
    </p>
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
  return <ApplyButton proposal={proposal} />;
}

function ApplyButton({ proposal }: { proposal: Proposal }) {
  const local = useContext(LiveEditing);
  const allowed = proposal.canApply && !local?.dirty && !local?.saving.frozen;
  return (
    <button
      type="button"
      className={ui.primary}
      disabled={!allowed}
      onClick={() => {
        if (allowed) void proposal.apply();
      }}
    >
      {proposal.currentWrite?.phase === 'unconfirmed' ? 'Retry same save' : 'Apply to draft'}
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
