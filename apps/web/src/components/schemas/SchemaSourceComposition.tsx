'use client';

import type { StudioCandidate, StudioPreview } from '@t3x-dev/api-client';
import { useMemo, useRef, useState } from 'react';
import { JsonBlock } from '@/components/shared/JsonView';
import { Button } from '@/components/ui/button';
import { mergeSchemaDraft } from '@/domain/schemas/schemaDraftMerge';
import type { SchemaDefinition } from '@/domain/schemas/schemaFieldEditing';
import { reviewChangedFields } from '@/domain/workspaces/reviewComparison';
import { useStudioPreview } from '@/hooks/schemas/useStudioPreview';
import { SchemaDefinitionChanges } from './SchemaDefinitionChanges';
import s from './SchemaSourceManager.module.css';

export function SchemaSourceComposition({
  projectId,
  workspaceId,
  candidates,
  selection,
  previousSelection = [],
  initialComposition,
  baseDefinition,
  currentDefinition,
  preserveRootEdits = false,
  onBack,
  onSaved,
  onSavingChange,
  onSave,
}: {
  projectId: string;
  workspaceId: string;
  candidates: StudioCandidate[];
  selection: string[];
  previousSelection?: string[];
  initialComposition?: Record<string, string>;
  baseDefinition?: SchemaDefinition;
  currentDefinition?: SchemaDefinition;
  preserveRootEdits?: boolean;
  onBack: () => void;
  onSaved: () => void;
  onSavingChange: (saving: boolean) => void;
  onSave: (
    ids: string[],
    composition: Record<string, string>,
    preview: StudioPreview,
    definition: SchemaDefinition
  ) => Promise<void>;
}) {
  const ids = selection;
  const scroll = useRef<HTMLDivElement>(null);
  function showSection(event: React.SyntheticEvent<HTMLDetailsElement>) {
    const section = event.currentTarget;
    const body = scroll.current;
    if (!section.open || !body) return;
    const content = section.getBoundingClientRect();
    const viewport = body.getBoundingClientRect();
    if (content.bottom > viewport.bottom)
      body.scrollTop += Math.min(
        content.top - viewport.top - 8,
        content.bottom - viewport.bottom + 8
      );
  }
  const busy = useRef(false);
  const [composition, setComposition] = useState(initialComposition ?? {});
  const [choices, setChoices] = useState<Record<string, 'current' | 'incoming'>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // A source-combination preview always uses source bytes; no bound Workspace substitution.
  const preview = useStudioPreview(projectId, { candidateIds: ids, composition });
  const sourceConflicts = preview.data?.compositionConflicts ?? [];
  const unanswered = sourceConflicts.filter((conflict) => !conflict.selected).length;
  const merged = useMemo(
    () =>
      !unanswered && preview.data?.report.valid
        ? mergeSchemaDraft(
            baseDefinition ?? {},
            currentDefinition ?? baseDefinition ?? {},
            preview.data.schema,
            choices,
            preserveRootEdits
          )
        : undefined,
    [preview.data, baseDefinition, currentDefinition, choices, preserveRootEdits, unanswered]
  );
  const name = (id: string) => {
    const item = candidates.find((candidate) => candidate.id === id);
    const duplicate = candidates.some(
      (other) =>
        other.id !== id &&
        other.title === item?.title &&
        other.source?.version === item?.source?.version
    );
    const label = duplicate ? item?.source?.canonicalName : item?.title;
    return `${label ?? item?.source?.canonicalName ?? id} @ ${item?.source?.version ?? '?'}`;
  };
  const ready = !!merged && !merged.conflicts.length && !preview.loading && !preview.error;
  const omitted = previousSelection.filter((id) => !ids.includes(id));
  const current = currentDefinition ?? baseDefinition;
  const changes = useMemo(
    () => (ready && merged && current ? reviewChangedFields(current, merged.definition) : []),
    [current, ready, merged]
  );
  const autoName = changes.find(
    (row) =>
      row.node.path === 'name' &&
      [row.before?.value, row.after?.value].every(
        (value) => typeof value === 'string' && /^studio:sha256:[a-f0-9]{64}$/.test(value)
      )
  );
  const visibleChanges = changes.filter((row) => row !== autoName);
  const localChoices = Object.entries(choices);
  const total = unanswered || merged?.conflicts.length || 0;
  const issues = preview.data?.report.issues.filter((issue) => issue.blocking) ?? [];
  return (
    <>
      <div className={s.scroll} ref={scroll}>
        <fieldset disabled={saving} className={s.combination}>
          <legend className="sr-only">Combined sources</legend>
          <div className={s.summary}>
            <h3>Review combination</h3>
            <ul>
              {[...ids, ...omitted].map((id) => {
                const item = candidates.find((candidate) => candidate.id === id);
                return (
                  <li key={id}>
                    <span>{name(id)}</span>
                    <small>{item?.source?.canonicalName}</small>
                    <span>
                      {omitted.includes(id)
                        ? 'Excluded'
                        : previousSelection.includes(id)
                          ? 'Current'
                          : 'Added'}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
          {unanswered > 0 && (
            <p className={s.instructions}>
              Choose which source to use at each path. Existing edits are checked against those
              choices next.
            </p>
          )}
          {preview.loading ? <output>Checking source definitions…</output> : null}
          {sourceConflicts.map((conflict) => (
            <div key={conflict.path} className={s.conflict}>
              <label className="block text-sm font-medium">
                {conflict.path === '$metadata'
                  ? 'Root metadata and constraints'
                  : `Definition conflict: ${conflict.path}`}
                <select
                  aria-label={`Source for ${conflict.path}`}
                  className="mt-2 h-9 w-full rounded-md border px-2"
                  value={composition[conflict.path] ?? ''}
                  onChange={(event) => {
                    setComposition((current) => {
                      const next = { ...current };
                      if (event.target.value) next[conflict.path] = event.target.value;
                      else delete next[conflict.path];
                      return next;
                    });
                    setChoices({});
                  }}
                >
                  <option value="">Choose a source</option>
                  {conflict.candidates.map((id) => (
                    <option key={id} value={id}>
                      {name(id)}
                    </option>
                  ))}
                </select>
              </label>

              <SourceDifferences conflict={conflict} name={name} />
              <details onToggle={showSection}>
                <summary className="cursor-pointer text-sm">Compare source definitions</summary>
                <div className={s.compare}>
                  {conflict.candidates.map((id) => (
                    <div key={id} className="mt-2">
                      <b className="text-xs">{name(id)}</b>
                      <JsonBlock
                        className="max-h-40 overflow-auto whitespace-pre-wrap text-xs"
                        value={conflict.definitions?.[id]}
                      />
                    </div>
                  ))}
                </div>
              </details>
            </div>
          ))}
          {localChoices.length > 0 && (
            <ul className={s.decisions}>
              {localChoices.map(([path, choice]) => (
                <li key={path}>
                  <code>{path}</code>
                  <span>{choice === 'current' ? 'Keep my changes' : 'Use source definition'}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setChoices((previous) => {
                        const next = { ...previous };
                        delete next[path];
                        return next;
                      })
                    }
                  >
                    Change
                  </button>
                </li>
              ))}
            </ul>
          )}
          {merged?.conflicts.map((conflict) => (
            <div key={conflict.path} className={s.conflict}>
              <p className="text-sm font-medium">
                Your edit overlaps the new sources: {conflict.path}
              </p>
              <div className={s.compare}>
                {(['current', 'incoming'] as const).map((side) => (
                  <div key={side}>
                    <b>{side === 'current' ? 'Current candidate' : 'New sources'}</b>
                    <JsonBlock
                      className="max-h-40 overflow-auto whitespace-pre-wrap"
                      value={conflict[side]}
                      fallback="(removed)"
                    />
                    <Button
                      variant="canvas-outline"
                      size="sm"
                      onClick={() => setChoices((value) => ({ ...value, [conflict.path]: side }))}
                    >
                      {side === 'current' ? 'Keep my changes' : 'Use source definition'}
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          ))}
          {issues.length > 0 &&
            (unanswered ? (
              <details>
                <summary>Source check details ({issues.length})</summary>
                {issues.map((issue, index) => (
                  <p key={`${issue.code}:${index}`} className={s.feedback}>
                    {issue.message}
                  </p>
                ))}
              </details>
            ) : (
              issues.map((issue, index) => (
                <p
                  role="alert"
                  key={`${issue.code}:${index}`}
                  className="text-sm text-[var(--status-error)]"
                >
                  {issue.message}
                </p>
              ))
            ))}
          {preview.error || error ? (
            <p role="alert" className="text-sm text-[var(--status-error)]">
              {error || preview.error}
            </p>
          ) : null}
          {ready &&
            merged &&
            current &&
            (visibleChanges.length ? (
              <details className={s.changes} onToggle={showSection}>
                <summary>
                  Changes to this definition · {visibleChanges.length}{' '}
                  {visibleChanges.length === 1 ? 'path' : 'paths'}
                </summary>
                <p className={s.instructions}>Current definition → Combined candidate</p>
                <SchemaDefinitionChanges
                  before={current}
                  fields={visibleChanges}
                  after={merged.definition}
                  label="Current definition → Combined candidate"
                />
              </details>
            ) : (
              <p className={s.feedback}>
                {autoName
                  ? 'No structural changes. Only the generated name changes.'
                  : 'No changes to the definition. Check the selected sources before saving.'}
              </p>
            ))}
          {ready && autoName && (
            <details onToggle={showSection}>
              <summary>Generated name change</summary>
              <div className={s.compare}>
                <div>
                  Current definition<pre>{String(autoName.before?.value)}</pre>
                </div>
                <div>
                  Combined candidate<pre>{String(autoName.after?.value)}</pre>
                </div>
              </div>
            </details>
          )}
          {ready && merged ? (
            <details onToggle={showSection}>
              <summary className="cursor-pointer text-sm">Preview combined definition</summary>
              <JsonBlock className="max-h-64 overflow-auto text-xs" value={merged.definition} />
            </details>
          ) : null}
        </fieldset>
      </div>
      <footer className={s.footer}>
        <Button variant="ghost" size="sm" disabled={saving} onClick={onBack}>
          Back
        </Button>
        <output aria-live="polite">
          {total
            ? `${total} ${unanswered ? 'source' : 'edit'} ${total === 1 ? 'conflict' : 'conflicts'} to resolve`
            : ready
              ? 'Ready to save as a candidate'
              : null}
        </output>
        <Button
          variant="commit"
          size="sm"
          disabled={saving || !ready || !ids.length || !workspaceId}
          onClick={async () => {
            if (busy.current || !ready || !preview.data || !merged) return;
            busy.current = true;
            setSaving(true);
            onSavingChange(true);
            setError('');
            try {
              await onSave(ids, composition, preview.data, merged.definition);
              onSaved();
            } catch (cause) {
              setError(
                cause instanceof Error ? cause.message : 'Could not save the combined candidate.'
              );
            } finally {
              busy.current = false;
              setSaving(false);
              onSavingChange(false);
            }
          }}
        >
          {saving ? 'Saving…' : 'Save combined candidate'}
        </Button>
      </footer>
    </>
  );
}

function SourceDifferences({
  conflict,
  name,
}: {
  conflict: StudioPreview['compositionConflicts'][number];
  name: (id: string) => string;
}) {
  const [base, ...others] = conflict.candidates;
  if (
    !base ||
    !others.length ||
    !conflict.candidates.every((id) => Object.hasOwn(conflict.definitions ?? {}, id))
  )
    return null;
  return others.map((id) => {
    const diff = reviewChangedFields(conflict.definitions[base], conflict.definitions[id]);
    if (!diff.length)
      return (
        <p key={id} className={s.instructions}>
          {others.length > 1 ? `${name(base)} and ${name(id)} match. ` : 'Identical definitions. '}
          Choose the source to record for this path.
        </p>
      );
    const showPaths = ({ node, before, after }: (typeof diff)[number]) => (
      <div key={node.path} className={s.pair}>
        <code>{node.path}</code>
        <span>{before ? before.preview || '""' : 'Not set'}</span>
        <span>{after ? after.preview || '""' : 'Not set'}</span>
      </div>
    );
    return (
      <div key={id} className={s.differences}>
        <div className={s.pair}>
          <b>Path</b>
          <b>{name(base)}</b>
          <b>{name(id)}</b>
        </div>
        {diff.slice(0, 3).map(showPaths)}
        {diff.length > 3 && (
          <details>
            <summary>{diff.length - 3} more differences</summary>
            {diff.slice(3).map(showPaths)}
          </details>
        )}
      </div>
    );
  });
}
