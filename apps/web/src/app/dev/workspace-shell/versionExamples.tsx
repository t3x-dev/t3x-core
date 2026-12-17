import { Diff, GitCommitHorizontal, History } from 'lucide-react';
import { ChangeDetails } from '@/components/workspace-shell/cards/ChangeDetails';
import { type HistoryItem, HistoryList } from '@/components/workspace-shell/cards/HistoryList';
import type { Tool } from '@/components/workspace-shell/shell';
import { comparisonId } from '@/domain/workspace-shell/changeComparison';
import { contentId } from '@/domain/workspace-shell/content';
import { baseline, committedChanges, previousCommit } from './network';

const commits: HistoryItem[] = [
  {
    id: contentId(baseline),
    title: '延长连接超时',
    time: '12 月 16 日',
    context: '提交 A · 草稿基线',
    summary: '将超时时间从 15 秒调整到 30 秒。',
    icon: GitCommitHorizontal,
    tone: 'teal',
    links: [
      { id: contentId(baseline), label: '查看提交 A' },
      { id: comparisonId(committedChanges), label: '查看变更' },
    ],
  },
  {
    id: contentId(previousCommit),
    title: '添加网络设置',
    time: '12 月 15 日',
    context: '提交 P',
    summary: '超时时间为 15 秒，最多重试 2 次。',
    icon: GitCommitHorizontal,
    tone: 'teal',
    links: [{ id: contentId(previousCommit), label: '查看提交 P' }],
  },
];

const subject = [baseline.name, baseline.project, baseline.branch].join(' / ');

export const versionTools: Tool[] = [
  {
    id: 'network-versions',
    label: '版本历史',
    icon: History,
    tone: 'purple',
    entries: [
      {
        section: 'common',
        keywords: [subject, ...commits.map((commit) => commit.title)].join(' '),
      },
    ],
    render: ({ openTool }) => (
      <HistoryList
        title="版本历史"
        subject={subject}
        icon={History}
        tone="purple"
        items={commits}
        onOpen={openTool}
      />
    ),
  },
  {
    id: comparisonId(committedChanges),
    label: '提交差异 · P → A',
    icon: Diff,
    tone: 'teal',
    entries: [{ section: 'search', keywords: subject + ' 版本变更 超时时间 提交 P 提交 A' }],
    render: ({ openTool }) => (
      <ChangeDetails
        comparison={committedChanges}
        related={{
          links: [{ label: '查看提交 A', open: () => openTool(contentId(baseline)) }],
        }}
      />
    ),
  },
];
