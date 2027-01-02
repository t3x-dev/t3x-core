import Link from 'next/link';
import { ChangeRow, ChangeRows } from '@/components/changes/ChangeRow';
import { StatusLabel } from '@/components/page/PageLayout';
import type { BrokenRule } from '@/domain/project/pullRequestChanges';
import { getProjectIdRepoPath, workspaceShellLocation } from '@/domain/project/repoPath';
import styles from './BrokenRules.module.css';

/** The rules that both branches break only together, and what each branch did. */
export function BrokenRules({
  rules,
  projectId,
  repositoryPath,
  sourceBranch,
  targetBranch,
}: {
  rules: readonly BrokenRule[];
  projectId: string;
  repositoryPath?: string;
  sourceBranch: string;
  targetBranch: string;
}) {
  const branches = { source: sourceBranch, target: targetBranch, own: 'Own value' };
  return (
    <ul className={styles.rules} aria-label="Broken rules">
      {rules.map(({ id, crumbs, message, causes, ruleFrom }) => (
        <li key={id}>
          <div className={styles.rule}>
            <strong title={crumbs.join(' › ')}>{crumbs.slice(-2).join(' › ')}</strong>
            <StatusLabel status="Blocked" />
            <span className={styles.message}>{message}</span>
            {ruleFrom && <span className={styles.from}>Rule from {branches[ruleFrom]}</span>}
            <Link
              href={workspaceShellLocation(
                repositoryPath ?? getProjectIdRepoPath(projectId),
                sourceBranch
              )}
            >
              Open in Workspace
            </Link>
          </div>
          {causes.length > 0 && (
            <ChangeRows columns={false} label={`What led to it: ${crumbs.join(' › ')}`}>
              {causes.map((cause) => (
                <ChangeRow
                  key={cause.id}
                  crumbs={cause.crumbs}
                  kind={cause.kind}
                  before={cause.before}
                  after={cause.after}
                  status={<span className={styles.from}>{branches[cause.from]}</span>}
                />
              ))}
            </ChangeRows>
          )}
        </li>
      ))}
    </ul>
  );
}
