import { ArrowRight, GitBranch } from 'lucide-react';
import styles from './ProjectReviewsDetail.module.css';

/** The branch that gives its changes, and the branch that takes them. */
export function MergeDirection({ source, target }: { source: string; target: string }) {
  return (
    <p className={styles.direction}>
      <GitBranch aria-hidden="true" />
      <strong title={source}>{source}</strong>
      <ArrowRight aria-hidden="true" />
      <span className="sr-only">into</span>
      <strong title={target}>{target}</strong>
    </p>
  );
}
