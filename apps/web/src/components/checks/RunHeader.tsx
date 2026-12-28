import Link from 'next/link';
import type { ReactNode } from 'react';
import { PageTitle } from '@/components/page/PageLayout';
import styles from '@/components/page/PageViews.module.css';
import { runAgentsHref } from '@/domain/evaluationLocation';
import { evaluationListHref } from '@/domain/project/evaluation';

export type RunView = 'checks' | 'evaluations' | 'agents';

/** The one title of Run, and the three things it holds. */
export function RunHeader({
  base,
  view,
  onChoose,
  action,
}: {
  base: string;
  view: RunView;
  onChoose: (view: RunView) => void;
  action?: ReactNode;
}) {
  const sections = [
    { id: 'checks', label: 'Checks', href: `${base}/checks?view=checks` },
    { id: 'evaluations', label: 'Evaluations', href: evaluationListHref(base) },
    { id: 'agents', label: 'Agents', href: runAgentsHref(base) },
  ] as const;
  return (
    <PageTitle title="Run" action={action}>
      <nav aria-label="Run views" className={styles.views}>
        {sections.map(({ id, label, href }) => (
          <Link
            key={id}
            href={href}
            draggable={false}
            onNavigate={() => onChoose(id)}
            aria-current={view === id ? 'page' : undefined}
          >
            {label}
          </Link>
        ))}
      </nav>
    </PageTitle>
  );
}
