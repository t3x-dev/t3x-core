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
import {
  draft,
  fixedReview,
  local,
  localCopy,
  receiptId,
  savedDraft,
  savedReceipt,
} from './network';
import { changedValues, type SaveStep, type Session, type Step } from './session';

export const history = {
  id: 'network-activity',
  label: '操作记录',
  icon: ListChecks,
  tone: 'orange',
} as const;
const subject = [savedDraft.workspace, savedDraft.name].join(' / ');

const firstSave: HistoryItem = {
  id: savedReceipt,
  icon: Save,
  tone: 'blue',
  time: '09:12',
  title: '保存对话中的修改',
  context: '你 · 工作区修订 7',
  summary: '超时时间从 30 秒改为 60 秒，一并调整了重试设置和备用地址。',
  links: [
    { id: comparisonId(draft), label: '本次差异' },
    { id: contentId(savedDraft), label: '草稿内容' },
  ],
};

const review: HistoryItem = {
  id: contentId(fixedReview),
  icon: ClipboardCheck,
  tone: 'purple',
  time: '09:16',
  title: '准备固定审阅',
  context: '你 · 快照 S1 · 工作区修订 7',
  summary: '快照中的超时时间为 60 秒。后续编辑不会改动这份快照。',
  links: [{ id: contentId(fixedReview), label: '查看快照' }],
};

const edit: HistoryItem = {
  id: contentId(localCopy),
  icon: PencilLine,
  tone: 'orange',
  time: '09:20',
  title: '修改工作副本',
  context: '你 · 本地副本 L1',
  summary: '超时时间从 60 秒改为 90 秒。这一步只改了本地副本。',
  links: [
    { id: comparisonId(local), label: '本地差异' },
    { id: contentId(localCopy), label: '当时的副本' },
  ],
};

function receipt(item: HistoryItem, revision: number): Tool {
  return {
    id: item.id,
    label: '保存回执 · 修订 ' + revision,
    icon: ReceiptText,
    tone: 'orange',
    entries: [{ section: 'search', keywords: [subject, item.title, item.summary].join(' ') }],
    render: ({ openTool }) => (
      <HistoryList
        icon={ReceiptText}
        tone="orange"
        title="保存回执"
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
    time: sample ? '09:25' : '本次预览',
    title: '保存网络设置',
    context: (sample ? '模拟更新' : '你') + ' · 工作区修订 ' + revision,
    summary: sample
      ? '超时时间保存为 90 秒，同时更新了缓存和同步设置。'
      : '已保存到模拟草稿 · ' + changedValues(delta).join('、'),
    links: [
      { id: comparisonId(delta), label: '本次差异' },
      { id: contentId(saved), label: '草稿内容' },
    ],
  };
}

function saveComparison({ delta, cumulative, saved }: SaveStep): Tool {
  const to = saved.version.revision;
  if (delta.from.kind !== 'draft') throw new Error('Missing draft basis in save example');
  const from = delta.from.revision;
  return {
    id: comparisonId(delta),
    label: '本次保存 · ' + from + ' → ' + to,
    icon: Diff,
    tone: 'teal',
    entries: [
      {
        section: 'search',
        keywords: [
          subject,
          '保存差异',
          '修订' + from,
          '修订' + to,
          ...delta.result.changes.map((item) => item.label),
        ].join(' '),
      },
    ],
    render: ({ openTool }) => (
      <ChangeDetails
        comparison={delta}
        related={{
          note: '本次只比较工作区修订 ' + from + ' 和 ' + to + '。',
          links: [{ label: '查看草稿累计差异', open: () => openTool(comparisonId(cumulative)) }],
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
    title: '应用到工作副本',
    time: '本次预览',
    context: work.version.kind === 'local' ? '你 · 本地副本 ' + work.version.id : '你 · 与草稿一致',
    summary:
      '修改了' +
      fields.map((key) => work.fields[key].label).join('、') +
      '。草稿仍为工作区修订 ' +
      step.saved.version.revision +
      '。',
    links: [
      ...(pending ? [{ id: comparisonId(pending), label: '本地差异' }] : []),
      { id: contentId(work), label: '当时的副本' },
    ],
  };
}

function withReceipt(item: HistoryItem): HistoryItem {
  return { ...item, links: [...item.links, { id: item.id, label: '保存回执' }] };
}

export function activityTools(session: Session): Tool[] {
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
        time: '本次预览',
        title: kind === 'prepared' ? '准备固定审阅' : '确认模拟提交',
        context: `你 · 快照 ${snapshot.version.id} · 工作区修订 ${snapshot.version.revision}`,
        summary:
          kind === 'prepared'
            ? `固定了与基线相比的 ${cumulative.result.changes.length} 项变更。`
            : '仅在本页记录确认，分支和版本历史保持原样。',
        links: [
          { id, label: '查看快照' },
          { id: comparisonId(cumulative), label: '当时的差异' },
        ],
      });
    } else if (step.kind === 'discard') {
      items.push({
        id: 'discard:' + contentId(step.work),
        icon: Undo2,
        tone: 'orange',
        time: '本次预览',
        title: '放弃本地修改',
        context: `你 · 工作区修订 ${step.saved.version.revision}`,
        summary: `已放弃 ${step.discarded.result.changes.length} 项本地修改，草稿保持原样。`,
        links: [{ id: comparisonId(step.discarded), label: '放弃前的差异' }],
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
      entries: [{ section: 'current', keywords: subject + ' 本地修改 固定审阅' }],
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
}
