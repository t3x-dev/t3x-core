import { ClipboardCheck } from 'lucide-react';
import { type Dispatch, type SetStateAction, useState } from 'react';
import { ReviewCard } from '@/components/workspace-shell/cards/ReviewCard';
import type { Tool } from '@/components/workspace-shell/shell';
import { comparisonId } from '@/domain/workspace-shell/changeComparison';
import { contentId } from '@/domain/workspace-shell/content';
import { activityId } from './activityExamples';
import { type ReviewAction, reviewAt, reviewTransition } from './review';
import type { SampleCopy } from './sample';
import { changedValues, type Session } from './session';

function ReviewPreview({
  copy,
  session,
  unapplied,
  dispatch,
  openTool,
  onEdit,
  onSave,
}: {
  copy: SampleCopy;
  session: Session;
  unapplied: boolean;
  dispatch: (action: ReviewAction) => void;
  openTool: (id: string) => void;
  onEdit: () => void;
  onSave: () => void;
}) {
  const [latest] = session;
  const latestId = contentId(latest.saved);
  // An open tab follows only an explicit load, even after our own save.
  const [draftId, inspect] = useState(latestId);
  // Returning to the scope changes only the view. The exact snapshot remains pinned.
  const [returnedFrom, setReturnedFrom] = useState<string | null>(null);
  const scope = session.find((step) => contentId(step.saved) === draftId);
  if (!scope) return <output>{copy.draftMissing}</output>;
  const record = reviewAt(session, draftId);
  const showScope = record?.kind === 'prepared' && returnedFrom === contentId(record.snapshot);
  const target = showScope ? scope.saved : (record?.snapshot ?? scope.saved);
  const { cumulative } = record ?? scope;
  if (cumulative.from.kind !== 'commit') return <output>{copy.baseMissing}</output>;
  const pending = latest.pending;
  const newer = draftId !== latestId;
  return (
    <ReviewCard
      subject={target}
      baseline={cumulative.from.id}
      changes={cumulative.result.changes}
      confirmed={record?.kind === 'confirmed'}
      newer={
        newer
          ? { revision: latest.saved.version.revision, load: () => inspect(latestId) }
          : undefined
      }
      unapplied={unapplied}
      pending={
        pending
          ? {
              basis: comparisonId(pending),
              copy: latest.work.version.id,
              fields: changedValues(pending),
              onSave,
              onDiscard: () => dispatch({ type: 'discard', comparisonId: comparisonId(pending) }),
            }
          : undefined
      }
      onEdit={onEdit}
      onView={() => openTool(contentId(target))}
      onActivity={() => openTool(activityId)}
      preparedId={showScope ? record.snapshot.version.id : undefined}
      onBack={() => {
        if (record?.kind === 'prepared') setReturnedFrom(contentId(record.snapshot));
      }}
      onProceed={() => {
        if (showScope) setReturnedFrom(null);
        else if (record) dispatch({ type: 'confirm', snapshotId: contentId(record.snapshot) });
        else dispatch({ type: 'prepare', comparisonId: comparisonId(cumulative) });
      }}
    />
  );
}

export function reviewTool(
  copy: SampleCopy,
  session: Session,
  unapplied: boolean,
  setSession: Dispatch<SetStateAction<Session>>,
  editorId: string,
  saveId: string
): Tool {
  return {
    id: 'network-review',
    label: copy.review,
    icon: ClipboardCheck,
    tone: 'purple',
    entries: [
      {
        section: 'current',
        keywords: [session[0].saved.name, copy.reviewKeywords].join(' '),
      },
    ],
    render: ({ openTool }) => (
      <ReviewPreview
        copy={copy}
        session={session}
        unapplied={unapplied}
        dispatch={(action) =>
          setSession((previous) => reviewTransition(previous, action, unapplied))
        }
        openTool={openTool}
        onEdit={() => openTool(editorId)}
        onSave={() => openTool(saveId)}
      />
    ),
  };
}
