import { Diff, GitCommitHorizontal, History } from 'lucide-react';
import { ChangeDetails } from '@/components/workspace-shell/cards/ChangeDetails';
import { type HistoryItem, HistoryList } from '@/components/workspace-shell/cards/HistoryList';
import type { Tool } from '@/components/workspace-shell/shell';
import { comparisonId } from '@/domain/workspace-shell/changeComparison';
import { contentId } from '@/domain/workspace-shell/content';
import type { Sample } from './network';
import type { SampleCopy } from './sample';

export const versionHistoryId = 'network-versions';

export function createVersionTools(
  { baseline, committedChanges, previousCommit }: Sample,
  copy: SampleCopy
): Tool[] {
  const commits: HistoryItem[] = [
    {
      id: contentId(baseline),
      title: copy.increase,
      time: copy.dec16,
      context: copy.baseContext,
      summary: copy.increaseSummary,
      icon: GitCommitHorizontal,
      tone: 'teal',
      links: [
        { id: contentId(baseline), label: copy.viewA },
        { id: comparisonId(committedChanges), label: copy.viewChanges },
      ],
    },
    {
      id: contentId(previousCommit),
      title: copy.addSettings,
      time: copy.dec15,
      context: copy.initialCommit,
      summary: copy.initialSummary,
      icon: GitCommitHorizontal,
      tone: 'teal',
      links: [{ id: contentId(previousCommit), label: copy.viewP }],
    },
  ];

  const subject = [baseline.name, baseline.project, baseline.branch].join(' / ');

  return [
    {
      id: versionHistoryId,
      label: copy.versionHistory,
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
          title={copy.versionHistory}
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
      label: copy.committedDiff,
      icon: Diff,
      tone: 'teal',
      entries: [{ section: 'search', keywords: subject + copy.commitTerms }],
      render: ({ openTool }) => (
        <ChangeDetails
          comparison={committedChanges}
          related={{
            links: [{ label: copy.viewA, open: () => openTool(contentId(baseline)) }],
          }}
        />
      ),
    },
  ];
}
