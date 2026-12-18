import { comparisonId } from '@/domain/workspace-shell/changeComparison';
import { contentId } from '@/domain/workspace-shell/content';
import { discardLocal, type ReviewCopy, type ReviewStep, type Session } from './session';

export type ReviewAction =
  | { type: 'prepare'; comparisonId: string }
  | { type: 'confirm'; snapshotId: string }
  | { type: 'discard'; comparisonId: string };

export function reviewAt(session: Session, draftId: string) {
  return session.find(
    (step): step is ReviewStep =>
      (step.kind === 'prepared' || step.kind === 'confirmed') && contentId(step.saved) === draftId
  );
}

// This preview freezes only sample data. It makes no claims about server checks,
// permissions or the head of a real branch. Confirming records a local receipt.
export function reviewTransition(
  session: Session,
  action: ReviewAction,
  unapplied: boolean
): Session {
  if (unapplied) return session;
  if (action.type === 'discard') return discardLocal(session, action.comparisonId);
  const { baseline, saved, work, cumulative, pending } = session[0];
  const draftId = contentId(saved);
  if (
    pending ||
    work.version.kind !== 'working' ||
    work.version.revision !== saved.version.revision ||
    contentId({ ...work, version: saved.version }) !== draftId ||
    cumulative.from.kind !== 'commit' ||
    contentId({ ...cumulative, version: cumulative.to }) !== draftId
  )
    return session;
  const previous = reviewAt(session, draftId);
  if (action.type === 'prepare') {
    if (
      previous ||
      action.comparisonId !== comparisonId(cumulative) ||
      !cumulative.result.changes.length
    )
      return session;
    const n = session.filter((step) => step.kind === 'prepared').length + 2;
    const snapshot: ReviewCopy = {
      ...saved,
      version: { kind: 'review', id: 'S' + n, revision: saved.version.revision },
    };
    return [{ kind: 'prepared', baseline, snapshot, saved, work, cumulative }, ...session];
  }
  if (
    !previous ||
    previous.kind !== 'prepared' ||
    contentId(previous.snapshot) !== action.snapshotId
  )
    return session;
  if (comparisonId(previous.cumulative) !== comparisonId(cumulative)) return session;
  return [
    {
      kind: 'confirmed',
      baseline,
      snapshot: previous.snapshot,
      work,
      saved,
      cumulative: previous.cumulative,
    },
    ...session,
  ];
}
