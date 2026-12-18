import {
  ClipboardCheck,
  Diff,
  ListChecks,
  PencilLine,
  ReceiptText,
  Save,
  Undo2,
} from 'lucide-react';
import { ChangeDetails } from '@/components/workspace-shell/cards/ChangeDetails';
import { type HistoryItem, HistoryList } from '@/components/workspace-shell/cards/HistoryList';
import type { Tool } from '@/components/workspace-shell/shell';
import { comparisonId } from '@/domain/workspace-shell/changeComparison';
import { contentId } from '@/domain/workspace-shell/content';
import { receiptId, type Sample } from './network';
import type { SampleCopy } from './sample';
import { changedValues, type SaveStep, type Session, type Step } from './session';

export const activityId = 'network-activity';
export function createActivityTools(
  { draft, fixedReview, local, localCopy, savedDraft, savedReceipt }: Sample,
  copy: SampleCopy
) {
  const history = {
    id: activityId,
    label: copy.activity,
    icon: ListChecks,
    tone: 'orange',
  } as const;
  const subject = [savedDraft.workspace, savedDraft.name].join(' / ');

  const firstSave: HistoryItem = {
    id: savedReceipt,
    icon: Save,
    tone: 'blue',
    time: '09:12',
    title: copy.chatSaveTitle,
    context: copy.sampleUserRevision(7),
    summary: copy.chatSaveDescription,
    links: [
      { id: comparisonId(draft), label: copy.stepDiff },
      { id: contentId(savedDraft), label: copy.draftContent },
    ],
  };

  const review: HistoryItem = {
    id: contentId(fixedReview),
    icon: ClipboardCheck,
    tone: 'purple',
    time: '09:16',
    title: copy.pinReview,
    context: copy.sampleUserSnapshot('S1', 7),
    summary: copy.pinSummary,
    links: [{ id: contentId(fixedReview), label: copy.viewSnapshot }],
  };

  const edit: HistoryItem = {
    id: contentId(localCopy),
    icon: PencilLine,
    tone: 'orange',
    time: '09:20',
    title: copy.modifyCopy,
    context: copy.localPrefix + 'L1',
    summary: copy.copySummary,
    links: [
      { id: comparisonId(local), label: copy.localDiff },
      { id: contentId(localCopy), label: copy.pastCopy },
    ],
  };

  function receipt(item: HistoryItem, revision: number): Tool {
    return {
      id: item.id,
      label: copy.saveReceipt + revision,
      icon: ReceiptText,
      tone: 'orange',
      entries: [{ section: 'search', keywords: [subject, item.title, item.summary].join(' ') }],
      render: ({ openTool }) => (
        <HistoryList
          icon={ReceiptText}
          tone="orange"
          title={copy.receipt}
          subject={subject}
          items={[item]}
          related={history}
          onOpen={openTool}
        />
      ),
    };
  }

  function saveEvent(step: SaveStep): HistoryItem {
    const { kind, saved, delta } = step;
    const sample = kind === 'sample';
    const revision = saved.version.revision;
    return {
      id: receiptId(saved),
      icon: Save,
      tone: 'blue',
      time: sample ? '09:25' : copy.now,
      title: copy.saveNetwork,
      context: (sample ? copy.simulatedUpdate : copy.you) + copy.revSuffix + revision,
      summary: sample
        ? copy.updatedSummary
        : copy.sampleSaved + changedValues(delta).join(copy.joiner),
      links: [
        { id: comparisonId(delta), label: copy.stepDiff },
        { id: contentId(saved), label: copy.draftContent },
      ],
    };
  }

  function saveComparison({ delta, cumulative, saved }: SaveStep): Tool {
    const to = saved.version.revision;
    if (delta.from.kind !== 'draft') throw new Error('Missing draft basis in save example');
    const from = delta.from.revision;
    return {
      id: comparisonId(delta),
      label: copy.thisSave + from + ' → ' + to,
      icon: Diff,
      tone: 'teal',
      entries: [
        {
          section: 'search',
          keywords: [
            subject,
            copy.saveDiff,
            copy.revisionSearch + from,
            copy.revisionSearch + to,
            ...delta.result.changes.map((item) => item.label),
          ].join(' '),
        },
      ],
      render: ({ openTool }) => (
        <ChangeDetails
          comparison={delta}
          related={{
            note: copy.sampleInterval(from, to),
            links: [{ label: copy.cumulative, open: () => openTool(comparisonId(cumulative)) }],
          }}
        />
      ),
    };
  }

  function applied(step: Extract<Step, { kind: 'edit' }>): HistoryItem {
    const { work, pending, fields } = step;
    return {
      id: 'apply:' + contentId(work),
      icon: PencilLine,
      tone: 'orange',
      title: copy.applyToCopy,
      time: copy.now,
      context: work.version.kind === 'local' ? copy.localPrefix + work.version.id : copy.clean,
      summary: copy.sampleEdits(
        fields.map((key) => work.fields[key].label),
        step.saved.version.revision
      ),
      links: [
        ...(pending ? [{ id: comparisonId(pending), label: copy.localDiff }] : []),
        { id: contentId(work), label: copy.pastCopy },
      ],
    };
  }

  function withReceipt(item: HistoryItem): HistoryItem {
    return { ...item, links: [...item.links, { id: item.id, label: copy.receipt }] };
  }

  return function activityTools(session: Session): Tool[] {
    const items: HistoryItem[] = [];
    const details: Tool[] = [];
    for (const step of session) {
      if (step.kind === 'start') continue;
      if (step.kind === 'edit') {
        items.push(applied(step));
      } else if ('snapshot' in step) {
        const { snapshot, cumulative, kind } = step;
        const id = contentId(snapshot);
        items.push({
          id: kind + ':' + id,
          icon: ClipboardCheck,
          tone: 'purple',
          time: copy.now,
          title: kind === 'prepared' ? copy.pinReview : copy.confirmTitle,
          context: copy.sampleUserSnapshot(snapshot.version.id, snapshot.version.revision),
          summary:
            kind === 'prepared'
              ? copy.sampleFrozen(cumulative.result.changes.length)
              : copy.simulatedReceipt,
          links: [
            { id, label: copy.viewSnapshot },
            { id: comparisonId(cumulative), label: copy.pastChanges },
          ],
        });
      } else if (step.kind === 'discard') {
        items.push({
          id: 'discard:' + contentId(step.work),
          icon: Undo2,
          tone: 'orange',
          time: copy.now,
          title: copy.discardLocal,
          context: copy.sampleUserRevision(step.saved.version.revision),
          summary: copy.sampleDiscard(step.discarded.result.changes.length),
          links: [{ id: comparisonId(step.discarded), label: copy.beforeDiscard }],
        });
      } else {
        const event = saveEvent(step);
        items.push(withReceipt(event));
        details.push(receipt(event, step.saved.version.revision), saveComparison(step));
      }
    }
    items.push(edit, review, withReceipt(firstSave));
    return [
      {
        ...history,
        entries: [{ section: 'current', keywords: subject + copy.activityTerms }],
        render: ({ openTool }) => (
          <HistoryList
            icon={history.icon}
            tone={history.tone}
            title={history.label}
            subject={subject}
            items={items}
            onOpen={openTool}
          />
        ),
      },
      receipt(firstSave, savedDraft.version.revision),
      ...details,
    ];
  };
}
