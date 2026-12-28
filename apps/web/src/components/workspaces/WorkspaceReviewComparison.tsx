'use client';

import type { TransitionProtocolValue } from '@t3x-dev/api-client';
import { ChevronDown, ChevronRight, Copy } from 'lucide-react';
import { Fragment, useMemo, useState } from 'react';
import { ChangeRow, ChangeRows } from '@/components/changes/ChangeRow';
import { JsonBlock } from '@/components/shared/JsonView';
import { Button } from '@/components/ui/button';
import { changeCrumbs } from '@/domain/changes/changePresentation';
import { moveChange } from '@/domain/changes/moves';
import { workspaceMessage } from '@/domain/format/formatters';
import { authoringSemanticPath } from '@/domain/workspaces/authoringReview';
import type { DraftStructureNode } from '@/domain/workspaces/draftStructure';
import {
  operationsAtReviewPath,
  type ReviewComparisonRow,
  reviewComparisonRows,
  reviewRowId,
} from '@/domain/workspaces/reviewComparison';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import { useSettingsStore } from '@/store/settingsStore';
import { ChangeMarker } from './changeMarkers';
import type { ReviewSources } from './ReviewSources';
import styles from './WorkspaceReviewWorkbench.module.css';

export function WorkspaceReviewComparison({
  before,
  after,
  subject,
  versionLabel,
  operations,
  reviewRationale,
  inlineDetails = false,
  changedFields,
  showEvidence = true,
  committed = false,
  reviewSources,
}: {
  before: unknown;
  after: unknown;
  subject: 'Content' | 'Schema';
  versionLabel: string;
  operations?: readonly TransitionProtocolValue[];
  reviewRationale?: string;
  inlineDetails?: boolean;
  changedFields?: ReviewComparisonRow[];
  showEvidence?: boolean;
  committed?: boolean;
  /** What led to each change, and which sources still need a person. */
  reviewSources?: ReviewSources;
}) {
  const design = useSettingsStore((state) => state.designVariant);
  const rows = useMemo(
    () => changedFields ?? reviewComparisonRows(before, after),
    [before, after, changedFields]
  );
  const { value: fullTree, select: setFullTree } = useViewPreference({
    key: committed ? 't3x.history.full-tree' : 't3x.workspace.review-full-tree',
    options: [false, true],
    defaultValue: committed,
  });
  const affected = useMemo(() => {
    const paths = new Set<string>();
    for (let i = rows.length - 1; i >= 0; i--) {
      const { node, kind } = rows[i];
      if (kind !== 'unchanged' || paths.has(node.path)) {
        paths.add(node.path);
        if (node.parentPath !== null) paths.add(node.parentPath);
      }
    }
    return paths;
  }, [rows]);
  // Undefined follows the review: it opens the next change whose source needs a person.
  const [chosenPath, setSelectedPath] = useState<string | null>();
  const selectedPath =
    chosenPath === undefined
      ? changedFields?.map(reviewRowId).find((id) => reviewSources?.needsPerson(id))
      : chosenPath;
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [copyStatus, setCopyStatus] = useState('');
  const hidden = new Set<string>();
  const visible = rows.filter((row) => {
    const parentHidden = row.node.parentPath !== null && hidden.has(row.node.parentPath);
    if (parentHidden || collapsed.has(row.node.path)) hidden.add(row.node.path);
    return !parentHidden && (fullTree || affected.has(row.node.path));
  });
  const selected =
    visible.find((row) => reviewRowId(row) === selectedPath) ??
    (inlineDetails || changedFields
      ? undefined
      : (visible.find((row) => row.kind !== 'unchanged' && !row.node.expandable) ??
        visible.find((row) => row.kind !== 'unchanged') ??
        visible[0]));
  if (before === undefined || after === undefined)
    return <p>The exact {subject} comparison is unavailable for this revision.</p>;
  if (!rows.length) return <p>No {subject} changes.</p>;
  const path = selected ? (authoringSemanticPath(selected.node.path) ?? selected.node.path) : '';
  const fieldOps =
    selected && operations ? operationsAtReviewPath(operations, selected.node.path) : [];
  const evidence = (
    <>
      {fieldOps.length ? (
        <ol>
          {fieldOps.map((operation, i) => (
            <li key={`${i}-${selected?.node.path}`}>
              <JsonBlock value={operation} />
            </li>
          ))}
        </ol>
      ) : (
        <p>No recorded operation matches this exact field path.</p>
      )}
      {reviewRationale && (
        <p>
          <strong>Review rationale</strong> · {reviewRationale}
        </p>
      )}
    </>
  );
  const copyPath = (
    <>
      <Button
        size="sm"
        variant="canvas-ghost"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(path);
            setCopyStatus('Path copied');
          } catch {
            setCopyStatus('Could not copy. Select the path above.');
          }
        }}
      >
        <Copy size={13} aria-hidden="true" />
        Copy path
      </Button>
      <output className={styles.copyStatus}>{copyStatus}</output>
    </>
  );
  const expandValues =
    showEvidence ||
    [selected?.before, selected?.after].some(
      (node) => node && (node.kind !== 'scalar' || node.preview.length > 100)
    );
  const details = (
    <>
      {selected ? (
        <aside
          className={styles.comparisonDetails}
          data-compact={(committed && !expandValues) || undefined}
          aria-label={`${subject} field Details`}
        >
          {showEvidence && (
            <>
              <header>
                <h2>{selected.node.key}</h2>
                <span>{versionLabel}</span>
              </header>
              <code className={styles.exactPath}>{path || '(root)'}</code>
            </>
          )}
          {!showEvidence && <span>{versionLabel}</span>}
          {copyPath}
          {expandValues && (
            <div
              className={styles.comparisonValues}
              data-single-side={showEvidence && (!selected.before || !selected.after)}
            >
              {!showEvidence && !selected.before && (
                <section>
                  <h3>Before</h3>Not present
                </section>
              )}
              {selected.before ? (
                <section data-change={selected.kind === 'unchanged' ? undefined : 'removed'}>
                  <h3>Before</h3>
                  {typeof selected.before.value === 'string' ? (
                    <pre>{selected.before.value || '""'}</pre>
                  ) : (
                    <JsonBlock value={selected.before.value} />
                  )}
                </section>
              ) : null}
              {selected.after ? (
                <section data-change={selected.kind === 'unchanged' ? undefined : 'added'}>
                  <h3>After</h3>
                  {typeof selected.after.value === 'string' ? (
                    <pre>{selected.after.value || '""'}</pre>
                  ) : (
                    <JsonBlock value={selected.after.value} />
                  )}
                </section>
              ) : null}
              {!showEvidence && !selected.after && (
                <section>
                  <h3>After</h3>Not present
                </section>
              )}
            </div>
          )}
          {showEvidence && (inlineDetails || design !== 'design3') && (
            <details className={styles.missingMetadata}>
              <summary>Field evidence{fieldOps.length ? ` · ${fieldOps.length}` : ''}</summary>
              {evidence}
            </details>
          )}
        </aside>
      ) : null}
      {showEvidence && !inlineDetails && selected && design === 'design3' && (
        <aside className={styles.evidenceCard} aria-label="Field evidence">
          <header>
            <h2>Field evidence</h2>
            <span>{fieldOps.length}</span>
          </header>
          {evidence}
        </aside>
      )}
    </>
  );
  if (changedFields)
    return (
      <div className={styles.changedFields}>
        {reviewRationale && !workspaceMessage.test(reviewRationale.trim()) && (
          <h3>{reviewRationale}</h3>
        )}
        {reviewSources && reviewSources.total > 0 && (
          <p className={styles.sourceCount}>
            {reviewSources.verified} of {reviewSources.total} sources verified
          </p>
        )}
        <ChangeRows label={`${subject} changes`}>
          {changedFields.map((row) => {
            const id = reviewRowId(row);
            const expanded = !!selected && reviewRowId(selected) === id;
            const semanticPath =
              authoringSemanticPath(row.node.path) || row.node.path || row.node.key;
            const from = row.move && (authoringSemanticPath(row.move.from) ?? row.move.from);
            const moved = from === undefined ? undefined : moveChange({ from, to: semanticPath });
            return (
              <ChangeRow
                key={id}
                {...(moved ?? {
                  crumbs: changeCrumbs(semanticPath),
                  kind: row.kind === 'added' || row.kind === 'removed' ? row.kind : 'edited',
                  before: row.before?.value,
                  after: row.after?.value,
                })}
                expanded={expanded}
                toggleLabel={`Inspect ${row.node.path || '(root)'}`}
                onToggle={() => {
                  setSelectedPath(expanded ? null : id);
                  setCopyStatus('');
                }}
                source={reviewSources?.line(id)}
              >
                {reviewSources?.details(id, () => setSelectedPath(undefined))}
                <div className={styles.fieldPath}>
                  {moved && (
                    <>
                      <code>{from}</code> to{' '}
                    </>
                  )}
                  <code>{path || '(root)'}</code>
                  {copyPath}
                </div>
                {showEvidence && (
                  <details className={styles.fieldEvidence}>
                    <summary>
                      Field evidence{fieldOps.length ? ` · ${fieldOps.length}` : ''}
                    </summary>
                    {evidence}
                  </details>
                )}
                <p>{versionLabel}</p>
              </ChangeRow>
            );
          })}
        </ChangeRows>
      </div>
    );
  return (
    <div className={styles.comparison} data-layout={inlineDetails ? 'inline' : design}>
      <div className={styles.comparisonTree}>
        <div className={styles.comparisonFilter}>
          <strong>{subject} fields</strong>
          <label>
            <input
              type="checkbox"
              checked={fullTree}
              onChange={(event) => setFullTree(event.target.checked)}
            />{' '}
            Full tree
          </label>
        </div>
        {!affected.size && !fullTree ? (
          <p className={styles.empty}>No {subject} changes.</p>
        ) : (
          <table className={styles.comparisonTable} aria-label={`${subject} field changes`}>
            <thead>
              <tr>
                <th>Path</th>
                <th>Change</th>
                <th>Before</th>
                <th>After</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <Fragment key={row.node.path}>
                  <tr data-selected={selected?.node.path === row.node.path}>
                    <td>
                      <div
                        className={styles.comparisonField}
                        style={{
                          paddingInlineStart: Math.min(row.node.depth, 4) * (committed ? 12 : 6),
                        }}
                      >
                        {row.node.expandable || (committed && row.before?.expandable) ? (
                          <button
                            type="button"
                            data-toggle=""
                            aria-label={`Toggle ${row.node.path || '(root)'}`}
                            aria-expanded={!collapsed.has(row.node.path)}
                            onClick={() =>
                              setCollapsed((old) => {
                                const next = new Set(old);
                                if (next.has(row.node.path)) next.delete(row.node.path);
                                else next.add(row.node.path);
                                return next;
                              })
                            }
                          >
                            {collapsed.has(row.node.path) ? (
                              <ChevronRight aria-hidden="true" size={14} />
                            ) : (
                              <ChevronDown aria-hidden="true" size={14} />
                            )}
                          </button>
                        ) : committed ? (
                          <span aria-hidden="true" className={styles.commitLeaf} />
                        ) : null}
                        <button
                          type="button"
                          aria-label={`Inspect ${row.node.path}`}
                          aria-pressed={
                            inlineDetails ? undefined : selected?.node.path === row.node.path
                          }
                          aria-expanded={
                            inlineDetails ? selected?.node.path === row.node.path : undefined
                          }
                          onClick={() => {
                            setSelectedPath(
                              inlineDetails && selectedPath === row.node.path ? null : row.node.path
                            );
                            setCopyStatus('');
                          }}
                        >
                          {authoringSemanticPath(row.node.path) || row.node.path || row.node.key}
                        </button>
                      </div>
                    </td>
                    <td className={styles.comparisonKind}>
                      <ChangeMarker kind={row.kind === 'changed' ? 'modified' : row.kind} />
                    </td>
                    <td
                      data-change={row.before && row.kind !== 'unchanged' ? 'removed' : undefined}
                    >
                      <ComparisonValue node={row.before} />
                    </td>
                    <td data-change={row.after && row.kind !== 'unchanged' ? 'added' : undefined}>
                      <ComparisonValue node={row.after} />
                    </td>
                  </tr>
                  {inlineDetails && selected?.node.path === row.node.path && (
                    <tr className={styles.inlineDetails}>
                      <td colSpan={4}>{details}</td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {!inlineDetails && details}
    </div>
  );
}

function ComparisonValue({ node }: { node?: DraftStructureNode }) {
  return (
    <span className={styles.comparisonValue}>
      {node ? node.preview || (node.value === '' ? '""' : 'empty') : 'Not present'}
    </span>
  );
}
