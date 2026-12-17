import { Diff } from 'lucide-react';
import { ChangeDetails } from '@/components/workspace-shell/cards/ChangeDetails';
import type { Message, Tool } from '@/components/workspace-shell/shell';
import {
  type ChangeComparison,
  comparisonId,
  type FieldChange,
} from '@/domain/workspace-shell/changeComparison';

const network = {
  project: 't3x-dev/project-notes',
  branch: 'main',
  workspace: '产品需求',
  objectId: 'network-settings',
  name: '网络设置',
  path: 'client.network',
};

const timeout = { key: 'timeoutSeconds', label: '超时时间', unit: '秒' };
const retrySettings: FieldChange[] = [
  { key: 'maxRetries', label: '最大重试次数', unit: '次', before: 2, after: 3 },
  { key: 'retryDelayMs', label: '重试间隔', unit: '毫秒', after: 500 },
  { key: 'fallbackHost', label: '备用地址', before: '' },
];

export const draft: ChangeComparison = {
  ...network,
  from: { kind: 'commit', id: 'A' },
  to: { kind: 'draft', revision: 7 },
  result: { status: 'ready', changes: [{ ...timeout, before: 30, after: 60 }, ...retrySettings] },
};

export const local: ChangeComparison = {
  ...network,
  from: draft.to,
  to: { kind: 'local', id: 'L1' },
  result: { status: 'ready', changes: [{ ...timeout, before: 60, after: 90 }] },
};

const updated: ChangeComparison = {
  ...network,
  from: draft.from,
  to: { kind: 'draft', revision: 8 },
  result: {
    status: 'ready',
    changes: [
      { ...timeout, before: 30, after: 90 },
      ...retrySettings,
      {
        key: 'retryPolicy',
        label: '重试策略',
        before: null,
        after:
          '网络恢复后重试，连续失败三次后暂停。下次打开项目时，先检查上次同步时间，再询问是否继续。',
      },
      { key: 'syncOnReconnect', label: '联网后同步', before: false, after: true },
      { key: 'syncIntervalMinutes', label: '同步间隔', unit: '分钟', before: 5, after: 10 },
      { key: 'cacheTtlHours', label: '缓存有效期', unit: '小时', before: 24, after: 48 },
      { key: 'prefetchLimit', label: '预取上限', unit: '项', after: 20 },
      { key: 'allowMetered', label: '按流量计费时下载', before: true, after: false },
      { key: 'maxParallelDownloads', label: '并行下载数', before: 6, after: 3 },
      { key: 'backgroundSync', label: '后台同步', before: false, after: true },
    ],
  },
};

const draftId = comparisonId(draft);
const localId = comparisonId(local);
const updatedId = comparisonId(updated);

export const networkDiscussion: Message[] = [
  { id: 'timeout', author: 'user', text: '超时时间已经改成 90 秒了，为什么草稿里还是 60 秒？' },
  {
    id: 'comparison',
    author: 'assistant',
    text: '草稿里保存的是 60 秒。后来改的 90 秒还在本地。',
    references: [draftId, localId],
  },
];

export const draftUpdate: Message = {
  id: 'updated-draft',
  author: 'assistant',
  text: '草稿已更新到工作区修订 8，超时时间现在是 90 秒。上面的链接仍指向更新前的版本。',
  references: [updatedId],
};

export function changeTools(hasUpdate: boolean): Tool[] {
  const comparisons = hasUpdate ? [updated, draft, local] : [draft, local];
  return comparisons.map((comparison) => {
    const { to } = comparison;
    const id = comparisonId(comparison);
    const isLocal = to.kind === 'local';
    const scope = isLocal ? '本地' : '草稿';
    const version = to.kind === 'draft' ? to.revision : to.id;
    const historical = hasUpdate && id !== updatedId;
    const changes = comparison.result.status === 'ready' ? comparison.result.changes : [];
    return {
      id,
      label: `${comparison.name} · ${scope}${hasUpdate ? ' ' + version : ''}`,
      entries: [
        {
          section: historical ? 'search' : isLocal ? 'current' : 'common',
          label: isLocal ? '本地差异' : '查看变更',
          keywords: [
            comparison.path,
            '变更详情',
            isLocal ? '本地 ' + version : '修订 ' + version,
            ...changes.flatMap(({ key, label, before, after }) => [
              comparison.path + '.' + key,
              label,
              before,
              after,
            ]),
          ].join(' '),
        },
      ],
      icon: Diff,
      tone: 'teal',
      render: ({ openTool }) => (
        <ChangeDetails
          comparison={comparison}
          historicalLocal={isLocal && hasUpdate}
          newer={
            hasUpdate && id !== updatedId
              ? {
                  label: '查看修订 8',
                  open: () => openTool(updatedId),
                }
              : undefined
          }
          related={
            id === draftId
              ? {
                  note: hasUpdate ? undefined : '另有 1 项本地修改未保存。',
                  label: hasUpdate ? '查看当时的本地差异' : '查看本地差异',
                  open: () => openTool(localId),
                }
              : {
                  note: isLocal && !hasUpdate ? '本地修改尚未写入草稿。' : undefined,
                  label: hasUpdate ? '查看修订 7' : '查看草稿差异',
                  open: () => openTool(draftId),
                }
          }
        />
      ),
    };
  });
}
