import type { ReactNode } from 'react';
import tally from '@/components/changes/ChangeTally.module.css';
import { Ribbon, type RibbonTone } from '@/components/changes/Ribbon';
import type { ChangeDecision, PullRequestChange } from '@/domain/project/pullRequestChanges';

const looks: Record<
  ChangeDecision,
  { tone: RibbonTone; kind?: string; sign: string; word: string }
> = {
  open: { tone: 'edited', sign: '?', word: 'to decide' },
  approved: { tone: 'added', kind: 'added', sign: '✓', word: 'approved' },
  own: { tone: 'own', kind: 'own', sign: '✓', word: 'rewritten' },
  kept: { tone: 'removed', kind: 'removed', sign: '✕', word: 'not approved' },
};

/** How far the review is: one piece of ribbon for each change, grouped by its answer. */
export function DecisionTally({
  changes,
  children,
}: {
  changes: readonly PullRequestChange[];
  children?: ReactNode;
}) {
  const order: ChangeDecision[] = ['approved', 'own', 'kept', 'open'];
  const parts = order
    .map((decision) => ({
      ...looks[decision],
      count: changes.filter((change) => change.decision === decision).length,
    }))
    .filter(({ count }) => count);
  return (
    <div className={tally.tally}>
      {parts.length > 0 && <Ribbon parts={parts} />}
      <p>
        {parts.map(({ kind, sign, word, count }) => (
          <span key={word} className={tally.count} data-kind={kind}>
            <span aria-hidden="true">{sign}</span>
            {count} {word}
          </span>
        ))}
        {children}
      </p>
    </div>
  );
}
