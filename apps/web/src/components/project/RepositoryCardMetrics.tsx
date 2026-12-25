import { GitBranch, GitCommitHorizontal } from 'lucide-react';
import type { ProjectSummary } from '@/store/projectStore';
import s from './RepositoryCards.module.css';

export function RepositoryCardMetrics({
  entry,
}: {
  entry: Pick<ProjectSummary, 'branchesCount' | 'commitsCount'>;
}) {
  return (
    <div className={s.metrics}>
      <span title={`${entry.commitsCount} ${entry.commitsCount === 1 ? 'commit' : 'commits'}`}>
        <GitCommitHorizontal aria-hidden="true" size={16} />
        {entry.commitsCount}
        <span className="sr-only">{entry.commitsCount === 1 ? ' commit' : ' commits'}</span>
      </span>
      <span title={`${entry.branchesCount} ${entry.branchesCount === 1 ? 'branch' : 'branches'}`}>
        <GitBranch aria-hidden="true" size={14} />
        {entry.branchesCount}
        <span className="sr-only">{entry.branchesCount === 1 ? ' branch' : ' branches'}</span>
      </span>
    </div>
  );
}
