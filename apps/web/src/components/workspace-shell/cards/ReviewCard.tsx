import { ArrowUpRight, CheckCircle2, ChevronDown, ClipboardCheck, LockKeyhole } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import type { FieldChange } from '@/domain/workspace-shell/changeComparison';
import type { ContentSnapshot, ContentVersion } from '@/domain/workspace-shell/content';
import { CardDecision, DecisionStart } from '../CardDecision';
import { useShellCopy } from '../copy';
import { ToolCard } from '../ToolCard';
import { ChangeFields } from './ChangeDetails';
import diff from './ChangeDetails.module.css';
import local from './LocalChanges.module.css';
import styles from './ReviewCard.module.css';
import { useLocalChangeFeedback } from './useLocalChangeFeedback';

interface Pending {
  basis: string;
  copy: string;
  fields: readonly string[];
  onSave: () => void;
  onDiscard: () => void;
}

interface ReviewCardProps {
  subject: ContentSnapshot & { version: Extract<ContentVersion, { kind: 'draft' | 'review' }> };
  baseline: string;
  changes: readonly FieldChange[];
  confirmed: boolean;
  newer?: { revision: number; load: () => void };
  unapplied: boolean;
  pending?: Pending;
  onEdit: () => void;
  onView: () => void;
  onActivity: () => void;
  onProceed: () => void;
  onBack: () => void;
  preparedId?: string;
}

function PendingChoice({
  pending,
  revision,
  discard,
}: {
  pending: Pending;
  revision: number;
  discard: () => void;
}) {
  const copy = useShellCopy();
  const [choosing, setChoosing] = useState(false);
  const start = useRef<HTMLButtonElement>(null);
  const restore = useRef(false);
  useLayoutEffect(() => {
    if (!choosing && restore.current) {
      start.current?.focus({ preventScroll: true });
      restore.current = false;
    }
  }, [choosing]);
  if (!choosing) {
    return (
      <DecisionStart ref={start} label={copy.resolveLocal} onStart={() => setChoosing(true)} />
    );
  }
  return (
    <CardDecision
      title={copy.pendingTitle(pending.copy, pending.fields.length)}
      description={copy.discardConsequence(pending.fields, revision)}
      back={{
        label: copy.cancel,
        run: () => {
          restore.current = true;
          setChoosing(false);
        },
      }}
      confirm={{
        label: copy.chooseSave,
        run: () => {
          setChoosing(false);
          pending.onSave();
        },
      }}
      discard={{ label: copy.discardLocal, run: discard }}
    />
  );
}

export function ReviewCard(props: ReviewCardProps) {
  const {
    subject,
    baseline,
    changes,
    confirmed,
    newer,
    unapplied,
    pending,
    onEdit,
    onView,
    onActivity,
    onProceed,
    onBack,
    preparedId,
  } = props;
  const copy = useShellCopy();
  const { reading, feedback, run } = useLocalChangeFeedback();
  const { version } = subject;
  const fixed = version.kind === 'review';
  const notice = newer
    ? copy.draftAdvanced(newer.revision)
    : confirmed
      ? undefined
      : unapplied
        ? copy.editorPending
        : pending
          ? copy.pendingChanges(pending.fields)
          : undefined;

  function action() {
    if (newer)
      return (
        <button className={local.primary} type="button" onClick={() => run(newer.load)}>
          {copy.loadRevision(newer.revision)}
        </button>
      );
    if (confirmed) return null;
    if (unapplied)
      return (
        <button className={local.primary} type="button" onClick={onEdit}>
          {copy.backToEdit}
        </button>
      );
    if (pending)
      return (
        <PendingChoice
          key={pending.basis}
          pending={pending}
          revision={version.revision}
          discard={() => run(pending.onDiscard)}
        />
      );
    if (!changes.length) return null;
    if (fixed) {
      return (
        <CardDecision
          title={copy.snapshotHeading(subject.name, version.id)}
          description={copy.previewOutcome(version.revision, changes.length)}
          back={{ label: copy.backToScope, run: () => run(onBack) }}
          confirm={{ label: copy.confirmMock(version.id), run: () => run(onProceed) }}
          focusBack={false}
        />
      );
    }
    return (
      <div className={local.actions}>
        <span>{copy.reviewScope(version.revision, changes.length)}</span>
        <DecisionStart
          label={preparedId ? copy.viewFixed(preparedId) : copy.prepareReview}
          onStart={() => run(onProceed)}
        />
      </div>
    );
  }

  return (
    <ToolCard action={action()}>
      <div ref={reading} className={`${diff.reading} ${styles.body}`}>
        <div>
          <header className={styles.heading}>
            <h2>
              <ClipboardCheck size={21} data-tone="purple" />
              {copy.review}
            </h2>
            <span>{confirmed ? copy.complete : fixed ? copy.stepReview : copy.stepScope}</span>
            <details>
              <summary>
                {subject.name} · {subject.path}
                <ChevronDown size={15} />
              </summary>
              <p>
                {subject.project} / {subject.branch} / {subject.workspace}
              </p>
              <p>
                {copy.objectId} {subject.objectId}
              </p>
            </details>
          </header>
          <output className={styles.scope} ref={feedback} tabIndex={-1} data-fixed={fixed}>
            <span className={styles.identity}>
              <strong>
                {confirmed ? (
                  <CheckCircle2 size={17} data-tone="teal" />
                ) : fixed ? (
                  <LockKeyhole size={16} data-tone="purple" />
                ) : null}
                {fixed
                  ? (confirmed ? copy.confirmed : copy.fixedReview) + version.id
                  : copy.savedDraft}
              </strong>
              <span>
                {copy.revision} {version.revision}
              </span>
            </span>
            <span className={styles.hint}>
              {copy.base} {baseline} ·{' '}
              {confirmed
                ? copy.receiptOnly
                : fixed
                  ? copy.noWrite
                  : preparedId
                    ? copy.retainedReview(preparedId)
                    : copy.freezeHint}
            </span>
          </output>
          {notice && (
            <p className={styles.notice} aria-live="polite">
              {notice}
            </p>
          )}
          {changes.length ? (
            <ChangeFields key={version.revision} changes={changes} path={subject.path} />
          ) : (
            <p>{copy.nothingToReview}</p>
          )}
          <div className={local.links}>
            <button type="button" onClick={onView}>
              {fixed ? copy.viewSnapshot : copy.viewDraft}
              <ArrowUpRight size={14} />
            </button>
            <button type="button" onClick={onActivity}>
              {copy.activity}
              <ArrowUpRight size={14} />
            </button>
          </div>
        </div>
      </div>
    </ToolCard>
  );
}
