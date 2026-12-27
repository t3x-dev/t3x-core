import { AlertTriangle, LoaderCircle } from 'lucide-react';
import { useContext } from 'react';
import type { ProposalBlock } from '@/domain/workspaces/richMessages';
import type { useChatProposal } from '@/hooks/workspaces/useChatProposal';
import { LiveEditing } from './FieldEditor';
import styles from './ProposalCards.module.css';
import ui from './RichMessage.module.css';
import { SaveFailureDetails } from './SaveFailureDetails';

export type Proposal = ReturnType<typeof useChatProposal>;

export function proposalWrite(proposal: Proposal, block: ProposalBlock) {
  const write = proposal.write;
  return write?.id === block.transitionId && write.operationId === block.operationId
    ? write
    : undefined;
}

/** A card in chat says how many there are. The proposal beside it always lists them in full. */
export function ProposalWarnings({ warnings, brief }: { warnings: string[]; brief?: boolean }) {
  if (!warnings.length) return null;
  if (brief && warnings.length > 1)
    return (
      <details className={styles.concerns}>
        <summary>
          <AlertTriangle size={16} aria-label="Warning" />
          {warnings.length} things to check
        </summary>
        <ProposalWarnings warnings={warnings} />
      </details>
    );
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
    return (
      <p className={styles.note}>
        Resolve the previous save first.{' '}
        <button type="button" className={ui.link} onClick={() => local.open('save')}>
          Check save status
        </button>
      </p>
    );
  if (local?.dirty)
    return (
      <p className={styles.note}>
        Resolve your local changes first.{' '}
        <button type="button" className={ui.link} onClick={() => local.open('save')}>
          View changes
        </button>
      </p>
    );
  return <p className={styles.note}>Nothing is saved yet.</p>;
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
  const unconfirmed = proposal.currentWrite?.phase === 'unconfirmed';
  return (
    <>
      <button
        type="button"
        className={unconfirmed ? ui.link : ui.primary}
        disabled={!allowed}
        onClick={() => {
          if (allowed) void proposal.apply();
        }}
      >
        {unconfirmed ? 'Retry same save' : 'Apply to draft'}
      </button>
      {unconfirmed && (
        <button type="button" className={ui.primary} onClick={proposal.retry}>
          Check save status
        </button>
      )}
    </>
  );
}

export function ProposalFeedback({ proposal }: { proposal: Proposal }) {
  const { preview, currentWrite: write, error, checking } = proposal;
  return (
    <>
      {preview && !preview.canApply && (
        <p className={styles.note}>Read only. You can compare these changes.</p>
      )}
      {error && (
        <div role="alert" className={styles.error}>
          {error}{' '}
          <button className={ui.link} onClick={proposal.retry} type="button">
            {write?.phase === 'unconfirmed' ? 'Check save status' : 'Retry preview'}
          </button>
        </div>
      )}
      {write?.message && !checking && (
        <div role="alert" className={styles.error}>
          {write.message}{' '}
          {write.phase === 'unconfirmed' && !error && preview && !preview.canApply && (
            <button className={ui.link} onClick={proposal.retry} type="button">
              Check save status
            </button>
          )}
          <SaveFailureDetails error={write.refusal} />
        </div>
      )}
      {proposal.busy || checking ? (
        <output className={styles.progress}>
          <LoaderCircle size={15} aria-hidden="true" />
          {checking ? 'Checking save…' : 'Applying to draft…'}
        </output>
      ) : (
        !preview &&
        !error &&
        !write?.message && <output className={styles.progress}>Checking proposal…</output>
      )}
    </>
  );
}
