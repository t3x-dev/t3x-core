import { GitMerge } from 'lucide-react';
import type { ReactNode } from 'react';
import { ItemRow } from '@/components/page/PageLayout';
import { type HistoryRow, revisionLabel } from '@/domain/history/historySearch';

export function CommitHistoryRow({
  item,
  isActive,
  open,
  who,
  onOpen,
  children,
}: {
  item: HistoryRow;
  isActive?: boolean;
  open?: boolean;
  /** Who committed or merged it. */
  who?: string;
  onOpen: (hash: string) => void;
  children?: ReactNode;
}) {
  const { commit, title, value } = item;
  return (
    <ItemRow
      id={commit.hash}
      name={title}
      icon={commit.parents.length > 1 ? <GitMerge aria-label="Merge commit" /> : undefined}
      value={value || revisionLabel(commit)}
      quiet={!value}
      who={commit.branchUnavailable ? undefined : commit.branch}
      second={who}
      time={commit.committed_at}
      active={isActive}
      open={!!open}
      onOpen={() => onOpen(commit.hash)}
    >
      {children}
    </ItemRow>
  );
}
