'use client';

import type { MergeSchemaResolution } from '@t3x-dev/api-client';
import { useState } from 'react';
import { formatChangeValue } from '@/domain/diff/structuredStateDiff';
import { pullRequestChanges } from '@/domain/project/pullRequestChanges';
import {
  type ApiPullRequestMergeReview,
  type MergeChoices,
  savedChoices,
} from '@/domain/project/pullRequestMergeReview';
import styles from './PullRequestMergeReview.module.css';

type LocalChoices = { content: MergeChoices; schema: MergeSchemaResolution };

const shownValue = (value: unknown) => (value === undefined ? 'Absent' : formatChangeValue(value));

/** The conflicts, and every other change that one of these reviews did not simply approve. */
function decisionRows(
  review: ApiPullRequestMergeReview,
  { content, schema }: LocalChoices,
  other: MergeChoices = {}
) {
  const refused = new Set(
    [content, other].flatMap((choices) =>
      pullRequestChanges(review, choices)
        .filter(
          ({ conflict, decision }) =>
            conflict || (decision !== 'approved' && decision !== 'included')
        )
        .map(({ id }) => id)
    )
  );
  const rows = pullRequestChanges(review, content)
    .filter(({ id }) => refused.has(id))
    .map(({ name, decision, before, after }): [string, string] => [
      name,
      decision === 'open' ? 'No decision' : shownValue(decision === 'kept' ? before : after),
    ]);
  const conflicts = review.schema_merge?.conflicts ?? [];
  for (const field of conflicts) {
    const choice = schema.choices[field.path];
    const resolved =
      choice === 'source' || choice === 'target'
        ? field[choice]
        : choice && 'value' in choice
          ? choice.value
          : undefined;
    rows.push(['Schema · ' + field.path, !choice ? 'No decision' : shownValue(resolved)]);
  }
  if (review.schema_merge) rows.push(['Content changes', formatChangeValue(schema.commands)]);
  return rows;
}

export function MergeDecisionConflict({
  review,
  local,
  moved,
  fetchLatest,
  onAdopt,
}: {
  review: ApiPullRequestMergeReview;
  local: LocalChoices;
  moved: boolean;
  fetchLatest: () => Promise<ApiPullRequestMergeReview>;
  onAdopt: (latest: ApiPullRequestMergeReview) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState('');
  const [latest, setLatest] = useState<ApiPullRequestMergeReview | null>(null);
  const savedContent = latest ? savedChoices(latest) : undefined;
  const localValues = decisionRows(review, local, savedContent);
  const saved = latest
    ? decisionRows(
        review,
        {
          content: savedContent!,
          schema: latest.decisions?.schemaResolution ?? { choices: {}, commands: [] },
        },
        local.content
      )
    : null;
  const compare = async () => {
    setLoading(true);
    setFailure('');
    try {
      const result = await fetchLatest();
      if (
        result.draft_id !== review.draft_id ||
        result.source_commit_id !== review.source_commit_id ||
        result.target_commit_id !== review.target_commit_id ||
        result.merge_base_commit_id !== review.merge_base_commit_id
      ) {
        setFailure('This comparison changed. Copy your local choices before refreshing the PR.');
      } else setLatest(result);
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : 'Could not load saved decisions.');
    } finally {
      setLoading(false);
    }
  };
  return (
    <section className={styles.recovery} aria-label="Unsaved changes">
      <p role="alert">
        {moved
          ? 'Not saved. The PR comparison changed. Copy your choices before refreshing the PR.'
          : 'Not saved. Another reviewer updated these decisions. Compare both versions before continuing.'}
      </p>
      {!moved && !latest && (
        <button
          type="button"
          className={styles.secondaryButton}
          disabled={loading}
          onClick={() => void compare()}
        >
          {loading ? 'Loading saved decisions…' : 'Compare saved decisions'}
        </button>
      )}
      {failure && <p role="alert">{failure}</p>}
      {(latest || moved || failure) && (
        <div className={styles.comparison}>
          <table>
            <thead>
              <tr>
                <th>Field</th>
                <th>Your local choices</th>
                {latest && <th>Saved · revision {latest.decision_revision}</th>}
              </tr>
            </thead>
            <tbody>
              {localValues.map(([label, value], index) => (
                <tr key={label} data-changed={(saved && saved[index]?.[1] !== value) || undefined}>
                  <th scope="row">{label}</th>
                  <td>
                    <pre>{value}</pre>
                  </td>
                  {saved && (
                    <td>
                      <pre>{saved[index]?.[1] ?? 'No decision'}</pre>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {latest && (
            <>
              <p>
                Load the saved choices to edit again. Your previous inputs will stay available here
                for reference.
              </p>
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() => onAdopt(latest)}
              >
                Load saved choices
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}

export function PreviousChoices({
  review,
  local,
}: {
  review: ApiPullRequestMergeReview;
  local: LocalChoices;
}) {
  return (
    <details className={styles.previousChoices}>
      <summary>Previous local choices · reference only</summary>
      <dl>
        {decisionRows(review, local).map(([field, value]) => (
          <div key={field}>
            <dt>{field}</dt>
            <dd>
              <pre>{value}</pre>
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
