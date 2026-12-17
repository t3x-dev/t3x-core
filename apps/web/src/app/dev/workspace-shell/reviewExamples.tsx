import { ClipboardCheck } from 'lucide-react';
import { type Dispatch, type SetStateAction, useState } from 'react';
import { ReviewCard } from '@/components/workspace-shell/cards/ReviewCard';
import type { Tool } from '@/components/workspace-shell/shell';
import { comparisonId } from '@/domain/workspace-shell/changeComparison';
import { contentId } from '@/domain/workspace-shell/content';
import { history } from './activityExamples';
import { type ReviewAction, reviewAt, reviewTransition } from './review';
import { changedValues, type Session } from './session';

function ReviewPreview({
  session,
  unapplied,
  dispatch,
  openTool,
  onEdit,
  onSave,
}: {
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
  const scope = session.find((step) => contentId(step.saved) === draftId);
  if (!scope) return <output>无法找到这份草稿，请重新打开审阅。</output>;
  const record = reviewAt(session, draftId);
  const target = record?.snapshot ?? scope.saved;
  const { cumulative } = record ?? scope;
  if (cumulative.from.kind !== 'commit') return <output>无法定位这份草稿的基线提交。</output>;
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
      onActivity={() => openTool(history.id)}
      onProceed={
        record
          ? () => dispatch({ type: 'confirm', snapshotId: contentId(record.snapshot) })
          : () => dispatch({ type: 'prepare', comparisonId: comparisonId(cumulative) })
      }
    />
  );
}

export function reviewTool(
  session: Session,
  unapplied: boolean,
  setSession: Dispatch<SetStateAction<Session>>,
  editorId: string,
  saveId: string
): Tool {
  return {
    id: 'network-review',
    label: '审阅与提交',
    icon: ClipboardCheck,
    tone: 'purple',
    entries: [
      {
        section: 'current',
        keywords: [session[0].saved.name, '核对范围 固定版本 草稿 模拟提交'].join(' '),
      },
    ],
    render: ({ openTool }) => (
      <ReviewPreview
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
