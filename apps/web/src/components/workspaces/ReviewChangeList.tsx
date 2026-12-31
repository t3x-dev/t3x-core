'use client';

import type { TransitionProtocolValue } from '@t3x-dev/api-client';
import { useState } from 'react';
import { ChangeRow, ChangeRows } from '@/components/changes/ChangeRow';
import { type DraftBase, DraftStory } from '@/components/changes/DraftStory';
import { StoryRow } from '@/components/changes/ValueStory';
import { JsonBlock } from '@/components/shared/JsonView';
import { type ChangeKind, changeCrumbs } from '@/domain/changes/changePresentation';
import { authoringSemanticPath } from '@/domain/workspaces/authoringSemanticPath';
import type { ChangedPlace } from '@/domain/workspaces/changeEdits';
import { operationsAtReviewPath } from '@/domain/workspaces/reviewComparison';
import type { ReviewSources } from './ReviewSources';
import styles from './WorkspaceReviewWorkbench.module.css';

export interface ReviewedChange {
  path: string;
  /** Where a moved or renamed item was. */
  beforePath?: string;
  kind: ChangeKind;
  before?: unknown;
  after?: unknown;
  /** The place as the rest of the product names it. */
  crumbs?: readonly string[];
}

/** A moved item that was also edited has two rows at one path. */
export function changedPlace({ path, beforePath, kind }: ReviewedChange): ChangedPlace {
  return (kind === 'moved' || kind === 'renamed') && beforePath !== undefined
    ? { id: `moved:${path}`, path, move: { from: beforePath, to: path } }
    : { id: path, path };
}

/** Every change of a review, one row each. A row opens to its sources, path and evidence. */
export function ReviewChangeList({
  changes,
  label,
  versionLabel,
  operations,
  sources,
  base,
  proposed,
  columns,
  rules,
}: {
  changes: readonly ReviewedChange[];
  label: string;
  versionLabel?: string;
  /** Leave this out where no operations were recorded. */
  operations?: readonly TransitionProtocolValue[];
  /** What led to each change, and which sources still need a person. */
  sources?: ReviewSources;
  /** The version that these changes start from, so a row can say what it replaces. */
  base?: DraftBase;
  /** The branch that already holds the changes, such as the source of a pull request. */
  proposed?: DraftBase;
  /** Leave the column names out inside another list. */
  columns?: boolean;
  /** The changes are in the rules of a schema. */
  rules?: boolean;
}) {
  // Undefined follows the review: it opens the next change whose source needs a person.
  const [chosen, setChosen] = useState<string | null>();
  const open =
    chosen === undefined
      ? changes.map((change) => changedPlace(change).id).find((id) => sources?.needsPerson(id))
      : chosen;
  return (
    <div className={styles.changedFields} data-inside={columns === false || undefined}>
      {sources && sources.total > 0 && (
        <p className={styles.sourceCount}>
          {sources.checked} of {sources.total} sources checked
        </p>
      )}
      <ChangeRows label={label} columns={columns}>
        {changes.map((change) => {
          const { path, kind, before, after, crumbs } = change;
          const { id, move } = changedPlace(change);
          const expanded = open === id;
          const shown = authoringSemanticPath(path) || path;
          const recorded = expanded && operations ? operationsAtReviewPath(operations, path) : [];
          return (
            <ChangeRow
              key={id}
              crumbs={crumbs ?? changeCrumbs(shown)}
              kind={kind}
              before={before}
              after={after}
              rule={rules}
              expanded={expanded}
              toggleLabel={`Inspect ${path || '(root)'}`}
              onToggle={() => setChosen(expanded ? null : id)}
              source={sources?.line(id)}
            >
              <DraftStory
                base={base}
                proposed={proposed}
                path={shown}
                beforePath={move && (authoringSemanticPath(move.from) || move.from)}
                added={kind === 'added'}
                removed={kind === 'removed'}
                after={rules ? undefined : after}
                words={sources?.story(id, () => setChosen(undefined))}
              >
                {recorded.length > 0 && (
                  <StoryRow name="Evidence">
                    <details className={styles.fieldEvidence}>
                      <summary>Field evidence · {recorded.length}</summary>
                      <ol>
                        {recorded.map((operation) => (
                          <li key={JSON.stringify(operation)}>
                            <JsonBlock value={operation} />
                          </li>
                        ))}
                      </ol>
                    </details>
                  </StoryRow>
                )}
                {versionLabel && <StoryRow name="Versions">{versionLabel}</StoryRow>}
              </DraftStory>
            </ChangeRow>
          );
        })}
      </ChangeRows>
    </div>
  );
}
