'use client';

import type {
  WorkspaceReconciliationConflict,
  WorkspaceReconciliationPreparation,
  WorkspaceReconciliationResolution,
  WorkspaceReconciliationValue,
} from '@t3x-dev/api-client';
import { useMemo, useState } from 'react';
import { ChangeRow, ChangeRows } from '@/components/changes/ChangeRow';
import { StatusLabel } from '@/components/page/PageLayout';
import decisionStyles from '@/components/project/ChangeDecision.module.css';
import { Button } from '@/components/ui/button';
import { displayName } from '@/domain/changes/changePresentation';
import { conflictValueEditor } from '@/domain/workspaces/conflictValueEditor';
import styles from './WorkspaceReconciliationResolver.module.css';

type Side = { present: boolean; value?: unknown };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** The parts of a value by name. Items of a keyed list have the name of their key. */
function parts(value: unknown): Map<string, unknown> | undefined {
  if (isRecord(value))
    return new Map(
      Object.entries(value).filter(([key]) => key !== 'key' || Object.keys(value).length === 1)
    );
  if (
    Array.isArray(value) &&
    value.length &&
    value.every((item) => isRecord(item) && typeof item.key === 'string')
  )
    return new Map(value.map((item) => [item.key as string, item]));
}

/** Follows the difference down to the one part that is not the same on every side. */
function focus(sides: Side[], crumbs: string[]): { sides: Side[]; crumbs: string[] } {
  const maps = sides.map((side) => (side.present ? parts(side.value) : undefined));
  if (!maps.every((map) => map !== undefined)) return { sides, crumbs };
  const read = (map: Map<string, unknown>, key: string): Side =>
    map.has(key) ? { present: true, value: map.get(key) } : { present: false };
  const changed = [...new Set(maps.flatMap((map) => [...map.keys()]))].filter((key) => {
    const found = maps.map((map) => JSON.stringify(read(map, key)));
    return found.some((value) => value !== found[0]);
  });
  if (changed.length !== 1) return { sides, crumbs };
  const key = changed[0]!;
  return focus(
    maps.map((map) => read(map, key)),
    key === 'slots' || key === 'children' ? crumbs : [...crumbs, key]
  );
}

function schemaName({ present, value }: WorkspaceReconciliationValue): Side {
  if (!present || !isRecord(value)) return { present: false };
  const binding = Array.isArray(value.bindings) ? value.bindings[0] : null;
  const named = isRecord(value.definition) ? value.definition.name : undefined;
  const name =
    typeof named === 'string'
      ? named
      : isRecord(binding) && typeof binding.schemaName === 'string'
        ? binding.schemaName
        : 'Schema';
  const version = isRecord(binding) && typeof binding.version === 'string' ? binding.version : null;
  return { present: true, value: version ? `${name} · ${version}` : name };
}

/** The names in a place. `[date=2 March]` is the list item that is known as `2 March`. */
function placeNames(path: string): string[] {
  const steps = path
    .split('/')
    .filter(Boolean)
    .map((step) => step.replace(/~1/g, '/').replace(/~0/g, '~'));
  const name = (step: string) => {
    const item = /^\[[^=]*=(?:"(.*)"|(.*))\]$/.exec(step);
    return item ? (item[1] ?? item[2]!) : step;
  };
  // A document that is stored as trees has levels that nobody named.
  if (steps[0] !== 'content' || steps[1] !== 'trees') return steps.map(name);
  const slots = steps.indexOf('slots');
  return [
    ...steps.slice(2, slots < 0 ? undefined : slots).filter((step) => step !== 'children'),
    ...(slots < 0 ? [] : steps.slice(slots + 1)),
  ].map(name);
}

function conflictRow({ scope, path, base, ours, theirs }: WorkspaceReconciliationConflict) {
  if (scope === 'schema')
    return { crumbs: ['Schema'], ours: schemaName(ours), theirs: schemaName(theirs) };
  const found = focus([base, ours, theirs], []);
  // Where one side has nothing at all, the row shows the whole part.
  const [, mine, other] = found.sides;
  const names = [...placeNames(path), ...found.crumbs];
  if (names.length > 1 && names[0] === 'candidate') names.shift();
  return {
    crumbs: names.length ? names.map(displayName) : ['Document'],
    ours: mine!,
    theirs: other!,
  };
}

/** The values that the branch and a draft both changed. The person picks one for each. */
export function WorkspaceReconciliationResolver({
  disabled,
  preparation,
  onResolve,
}: {
  disabled: boolean;
  preparation: WorkspaceReconciliationPreparation;
  onResolve: (resolutions: WorkspaceReconciliationResolution[]) => void;
}) {
  const [choices, setChoices] = useState<
    Record<string, WorkspaceReconciliationResolution['choice']>
  >({});
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const editors = useMemo(
    () => preparation.conflicts.map(conflictValueEditor),
    [preparation.conflicts]
  );
  const resolutions: WorkspaceReconciliationResolution[] = [];
  const errors = new Map<string, string>();
  for (const [index, conflict] of preparation.conflicts.entries()) {
    const choice = choices[conflict.id];
    if (!choice) continue;
    if (choice !== 'custom') {
      resolutions.push({ conflict_id: conflict.id, choice });
      continue;
    }
    const editor = editors[index];
    if (!editor) continue;
    try {
      const value = editor.parse(inputs[conflict.id] ?? editor.initial);
      resolutions.push({ conflict_id: conflict.id, choice, value });
    } catch (error) {
      errors.set(conflict.id, error instanceof Error ? error.message : 'Enter a valid value.');
    }
  }
  const total = preparation.conflicts.length;
  const complete = resolutions.length === total;
  const target = preparation.refName;

  return (
    <fieldset className={styles.resolver} aria-label="Values that both sides changed">
      <ChangeRows label="Values that both sides changed" columns={false}>
        {preparation.conflicts.map((conflict, index) => {
          const editor = editors[index];
          const choice = choices[conflict.id];
          const error = errors.get(conflict.id);
          const inputId = `conflict-value-${conflict.id}`;
          const row = conflictRow(conflict);
          const name = row.crumbs.join(' › ');
          const choose = (next: WorkspaceReconciliationResolution['choice']) =>
            setChoices((current) => ({ ...current, [conflict.id]: next }));
          return (
            <ChangeRow
              key={conflict.id}
              crumbs={row.crumbs}
              kind={!row.theirs.present ? 'added' : !row.ours.present ? 'removed' : 'edited'}
              before={row.theirs.value}
              after={row.ours.value}
              decision={
                choice === 'theirs' ? 'kept' : choice === 'ours' ? 'reviewed' : choice && 'own'
              }
              status={!choice || error ? <StatusLabel status="Needs decision" /> : undefined}
              aside={
                <fieldset
                  className={decisionStyles.decision}
                  aria-label={`Choose ${name}`}
                  disabled={disabled}
                >
                  <button
                    type="button"
                    data-side="source"
                    aria-pressed={choice === 'ours'}
                    onClick={() => choose('ours')}
                  >
                    Use mine
                  </button>
                  <button
                    type="button"
                    aria-pressed={choice === 'theirs'}
                    onClick={() => choose('theirs')}
                  >
                    Keep {target}
                  </button>
                  {editor && (
                    <button
                      type="button"
                      className={decisionStyles.own}
                      aria-pressed={choice === 'custom'}
                      onClick={() => choose('custom')}
                    >
                      Write my own
                    </button>
                  )}
                  {editor && choice === 'custom' && (
                    <textarea
                      id={inputId}
                      aria-label={`My own value for ${name}`}
                      aria-invalid={Boolean(error)}
                      aria-describedby={error ? `${inputId}-error` : undefined}
                      rows={2}
                      value={inputs[conflict.id] ?? editor.initial}
                      onChange={({ target: { value } }) =>
                        setInputs((current) => ({ ...current, [conflict.id]: value }))
                      }
                    />
                  )}
                  {error && (
                    <p role="alert" id={`${inputId}-error`} className={styles.error}>
                      {error}
                    </p>
                  )}
                </fieldset>
              }
            />
          );
        })}
      </ChangeRows>
      <div className={styles.end}>
        <span>
          {resolutions.length} of {total} chosen
        </span>
        <Button
          disabled={disabled || !complete}
          onClick={() => onResolve(resolutions)}
          type="button"
        >
          Update draft
        </Button>
      </div>
    </fieldset>
  );
}
