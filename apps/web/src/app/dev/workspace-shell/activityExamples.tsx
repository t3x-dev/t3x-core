import { ClipboardCheck, Diff, ListChecks, PencilLine, ReceiptText, Save } from 'lucide-react';
import { ChangeDetails } from '@/components/workspace-shell/cards/ChangeDetails';
import { type HistoryItem, HistoryList } from '@/components/workspace-shell/cards/HistoryList';
import type { Tool } from '@/components/workspace-shell/shell';
import { comparisonId } from '@/domain/workspace-shell/changeComparison';
import { contentId } from '@/domain/workspace-shell/content';
import {
  draft,
  fixedReview,
  lastSave,
  local,
  localCopy,
  nextDraft,
  savedDraft,
  savedReceipt,
  updated,
  updatedReceipt,
} from './network';
import type { Session, Step } from './session';

const history = {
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

const secondSave: HistoryItem = {
  id: updatedReceipt,
  icon: Save,
  tone: 'blue',
  time: '09:25',
  title: '保存网络设置',
  context: '模拟更新 · 工作区修订 8',
  summary: '超时时间保存为 90 秒，同时更新了缓存和同步设置。',
  links: [
    { id: comparisonId(lastSave), label: '本次差异' },
    { id: contentId(nextDraft), label: '草稿内容' },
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

const lastSaveComparison: Tool = {
  id: comparisonId(lastSave),
  label: '本次保存 · 7 → 8',
  icon: Diff,
  tone: 'teal',
  entries: [{ section: 'search', keywords: subject + ' 保存差异 修订7 修订8' }],
  render: ({ openTool }) => (
    <ChangeDetails
      comparison={lastSave}
      related={{
        label: '查看草稿累计差异',
        note: '本次只比较工作区修订 7 和 8。',
        open: () => openTool(comparisonId(updated)),
      }}
    />
  ),
};

function applied(step: Step, index: number): HistoryItem {
  const { work, pending, fields } = step;
  return {
    id: 'apply:' + index,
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

export function activityTools(session: Session): Tool[] {
  const hasUpdate = session.some((step) => step.kind === 'sample');
  const timeline = [
    ...session
      .slice(0, -1)
      .map((step, i) => (step.kind === 'sample' ? secondSave : applied(step, session.length - i))),
    edit,
    review,
    firstSave,
  ];
  const items = timeline.map((item) =>
    item.id === savedReceipt || item.id === updatedReceipt
      ? { ...item, links: [...item.links, { id: item.id, label: '保存回执' }] }
      : item
  );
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
    ...(hasUpdate ? [receipt(secondSave, nextDraft.version.revision), lastSaveComparison] : []),
  ];
}
