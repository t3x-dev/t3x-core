import { Diff } from 'lucide-react';
import { ChangeDetails } from '@/components/workspace-shell/cards/ChangeDetails';
import type { Message, Tool } from '@/components/workspace-shell/shell';
import { comparisonId } from '@/domain/workspace-shell/changeComparison';
import { contentId } from '@/domain/workspace-shell/content';
import {
  draft,
  local,
  localCopy,
  nextDraft,
  savedReceipt,
  updated,
  updatedReceipt,
} from './network';

export { draft, local } from './network';

const draftId = comparisonId(draft);
const localId = comparisonId(local);
const updatedId = comparisonId(updated);

export const networkDiscussion: Message[] = [
  { id: 'timeout', author: 'user', text: '超时时间已经改成 90 秒了，为什么草稿里还是 60 秒？' },
  {
    id: 'comparison',
    author: 'assistant',
    text: '草稿里保存的是 60 秒。后来改的 90 秒还在本地。',
    references: [draftId, localId, contentId(localCopy), savedReceipt],
  },
];

export const draftUpdate: Message = {
  id: 'updated-draft',
  author: 'assistant',
  text: '草稿已更新到工作区修订 8，超时时间现在是 90 秒。上面的链接仍指向更新前的版本。',
  references: [updatedId, contentId(nextDraft), updatedReceipt],
};

export function changeTools(hasUpdate: boolean): Tool[] {
  const comparisons = hasUpdate ? [updated, draft, local] : [draft, local];
  return comparisons.map((comparison) => {
    const { to } = comparison;
    const id = comparisonId(comparison);
    const isLocal = to.kind === 'local';
    const scope = isLocal ? '本地差异' : '草稿差异';
    const version = to.kind === 'draft' ? to.revision : to.id;
    const historical = hasUpdate && id !== updatedId;
    const changes = comparison.result.status === 'ready' ? comparison.result.changes : [];
    return {
      id,
      label: `${comparison.name} · ${scope}${hasUpdate ? ' ' + version : ''}`,
      entries: [
        {
          section: historical ? 'search' : isLocal ? 'current' : 'common',
          label: isLocal ? '查看本地修改' : '查看变更',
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
