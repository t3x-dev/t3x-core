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
import type { Session, Step } from './session';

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

export function changeTools(session: Session, save?: Pick<Tool, 'id' | 'label'>): Tool[] {
  // Show a saved range once even when several local edits share its basis.
  const result: Tool[] = [];
  const revisions = new Set<number>();
  for (const step of session) {
    const revision = step.saved.version.revision;
    if (!revisions.has(revision)) {
      result.push(changeTool(session, step, step.cumulative));
      revisions.add(revision);
    }
    if (step.pending) result.push(changeTool(session, step, step.pending, save));
  }
  return result;
}

function changeTool(
  session: Session,
  step: Step,
  comparison: Step['cumulative'],
  save?: Pick<Tool, 'id' | 'label'>
): Tool {
  const [latest] = session;
  const { to } = comparison;
  const isLocal = to.kind === 'local';
  const scope = isLocal ? '本地差异' : '草稿差异';
  const version = to.kind === 'draft' ? to.revision : to.id;
  const historical = step !== latest;
  const behind = latest.saved.version.revision !== step.saved.version.revision;
  const prior = session.find((item) => item.saved.version.revision < step.saved.version.revision);
  const changes = comparison.result.changes;
  return {
    id: comparisonId(comparison),
    label: `${comparison.name} · ${scope}${session.length > 1 ? ' ' + version : ''}`,
    entries: [
      {
        section: historical || isLocal ? 'search' : 'common',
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
        historicalLocal={isLocal && historical}
        newer={
          behind
            ? {
                label: '查看修订 ' + latest.saved.version.revision,
                open: () => openTool(comparisonId(latest.cumulative)),
              }
            : undefined
        }
        related={
          isLocal
            ? {
                note: historical ? undefined : '本地修改尚未写入草稿。',
                links: [
                  { label: '查看草稿差异', open: () => openTool(comparisonId(step.cumulative)) },
                  ...(save && !historical
                    ? [{ label: save.label, open: () => openTool(save.id) }]
                    : []),
                ],
              }
            : step.pending
              ? localLink(step.pending, historical, openTool)
              : prior
                ? {
                    links: [
                      {
                        label: '查看修订 ' + prior.saved.version.revision,
                        open: () => openTool(comparisonId(prior.cumulative)),
                      },
                    ],
                  }
                : undefined
        }
      />
    ),
  };
}

function localLink(
  pending: Step['cumulative'],
  historical: boolean,
  openTool: (id: string) => void
) {
  return {
    note: historical ? undefined : '另有 ' + pending.result.changes.length + ' 项本地修改未保存。',
    links: [
      {
        label: historical ? '查看当时的本地差异' : '查看本地差异',
        open: () => openTool(comparisonId(pending)),
      },
    ],
  };
}
