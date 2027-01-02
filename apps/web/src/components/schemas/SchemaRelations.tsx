'use client';

import type { SchemaAction } from '@t3x-dev/yschema/edit';
import { ArrowRight, Plus, Trash2, Waypoints } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { NodeRow, NodeRows } from '@/components/changes/NodeRow';
import { type SchemaDefinition, schemaRecord } from '@/domain/schemas/schemaFieldEditing';
import { relationEndpoints, relationName, relationRules } from '@/domain/schemas/schemaRelations';
import { EditButton } from './EditButton';
import { SchemaFieldName } from './SchemaDefinitionStructure';
import s from './SchemaRelations.module.css';

function text(value: unknown) {
  return typeof value === 'string' ? value : '';
}

export function RelationEndpoint({
  id,
  label,
  options,
  current,
  onChange,
}: {
  id: string;
  label: string;
  options: string[];
  current: string;
  onChange: (value: string) => void;
}) {
  const known = options.includes(current);
  return (
    <select id={id} aria-label={label} value={current} onChange={(e) => onChange(e.target.value)}>
      {!known && (
        <option value={current}>{current ? current + ' · missing node' : 'Choose a node'}</option>
      )}
      {options.map((value) => (
        <option key={value} value={value}>
          {value}
        </option>
      ))}
    </select>
  );
}

function RelationForm({
  name,
  value,
  definition,
  options,
  act,
  open,
}: {
  name: string;
  value: SchemaDefinition;
  definition: SchemaDefinition;
  options: string[];
  act: (action: SchemaAction) => void;
  open: (key: string) => void;
}) {
  const prefix = useId();
  function set(key: string, next: unknown) {
    const updated = { ...value };
    if (next === undefined || next === '') delete updated[key];
    else updated[key] = next;
    act({ action: 'set_relation', name, definition: updated });
  }
  return (
    <div className={s.form}>
      <div className={s.name}>
        <span>Relation</span>
        <SchemaFieldName
          kind="relation"
          label={'Relationship type name ' + name}
          name={name}
          names={Object.keys(schemaRecord(definition.relationTypes))}
          onChange={(next) => {
            open(next);
            act({ action: 'rename_relation', name, to: next });
          }}
        />
      </div>
      {(['from', 'to'] as const).map((key) => (
        <label htmlFor={prefix + key} key={key}>
          {key === 'from' ? 'From node' : 'To node'}
          <RelationEndpoint
            id={prefix + key}
            label={key + ' for relation ' + name}
            options={options}
            current={text(value[key])}
            onChange={(v) => set(key, v)}
          />
        </label>
      ))}
      <label>
        Prevent cycles
        <select
          aria-label={'acyclic for relation ' + name}
          value={typeof value.acyclic === 'boolean' ? String(value.acyclic) : ''}
          onChange={(e) =>
            set('acyclic', e.target.value === '' ? undefined : e.target.value === 'true')
          }
        >
          <option value="">Not set</option>
          <option value="true">Yes</option>
          <option value="false">No</option>
        </select>
      </label>
      {(['description', 'contentGuidance'] as const).map((key) => (
        <label key={key} className={s.long}>
          {key === 'description' ? 'Description' : 'Usage guidance'}
          <textarea
            rows={2}
            aria-label={key + ' for relation ' + name}
            value={text(value[key])}
            onChange={(e) => set(key, e.target.value)}
          />
        </label>
      ))}
      <div className={s.formFooter}>
        <span>
          <code>/*</code> targets each item in a repeated node.
        </span>
        <button
          type="button"
          aria-label={'Remove relationship type ' + name}
          onClick={() => act({ action: 'remove_relation', name })}
        >
          <Trash2 size={14} aria-hidden="true" />
          Remove type
        </button>
      </div>
    </div>
  );
}

export function SchemaRelations({
  definition,
  onAction,
  invalid,
}: {
  definition: SchemaDefinition;
  onAction?: (action: SchemaAction) => void;
  /** An input holds a value that cannot be saved, so its row stays open. */
  invalid?: boolean;
}) {
  const types = schemaRecord(definition.relationTypes);
  const entries = Object.entries(types);
  const options = useMemo(() => relationEndpoints(definition), [definition]);
  const [opened, setOpened] = useState<string>();
  const [editing, setEditing] = useState(false);
  function add() {
    const name = relationName(types);
    const first = options[0];
    if (!first || !onAction) return;
    setOpened(name);
    setEditing(true);
    onAction({ action: 'set_relation', name, definition: { from: first, to: first } });
  }
  return (
    <section className={s.relations} aria-label="Relationship types">
      <header>
        <h2>Relations</h2>
        <span>{entries.length}</span>
        {onAction && (
          <button type="button" disabled={!options.length || invalid} onClick={add}>
            <Plus size={14} aria-hidden="true" />
            Add relation
          </button>
        )}
      </header>
      {!entries.length ? (
        <div className={s.empty}>
          <h3>{onAction ? 'No relations yet' : 'No relations'}</h3>
          <p>
            {onAction && !options.length
              ? 'Add a section first.'
              : 'A relation says which sections can point to each other.'}
          </p>
        </div>
      ) : (
        <NodeRows value="From and to" aside="Cycle check">
          <div role="tree" aria-label="Relations">
            {entries.map(([name, raw]) => {
              const value = schemaRecord(raw);
              const rules = relationRules(definition, name);
              const description = text(value.description);
              const guidance = text(value.contentGuidance ?? value.content_guidance);
              const from = text(value.from);
              const to = text(value.to);
              const missing = [from, to].some((path) => !options.includes(path));
              const open = opened === name;
              const edit = open && editing && !!onAction;
              return (
                <NodeRow
                  key={name}
                  name={name}
                  path={name}
                  icon={<Waypoints size={16} aria-hidden="true" />}
                  value={
                    <span className={s.ends}>
                      {from || 'Missing'}
                      <ArrowRight size={14} aria-hidden="true" />
                      <span className="sr-only">to</span>
                      {to || 'Missing'}
                    </span>
                  }
                  aside={
                    value.acyclic === true
                      ? 'Prevents cycles'
                      : value.acyclic === false
                        ? 'Off'
                        : 'Not set'
                  }
                  open={open}
                  onOpen={() => {
                    if (invalid) return;
                    setOpened(open ? undefined : name);
                    setEditing(false);
                  }}
                >
                  <div className={s.detail}>
                    {missing && <p role="alert">Choose a section for each end.</p>}
                    {!!rules.length && (
                      <p>
                        Required by {rules.join(', ')}.{' '}
                        {edit ? 'Review these rules before renaming or removing this type.' : ''}
                      </p>
                    )}
                    {!edit && (
                      <dl>
                        <div>
                          <dt>Description</dt>
                          <dd>{description || 'No description supplied.'}</dd>
                        </div>
                        {guidance && (
                          <div>
                            <dt>Usage guidance</dt>
                            <dd>{guidance}</dd>
                          </div>
                        )}
                        {(from.endsWith('/*') || to.endsWith('/*')) && (
                          <div>
                            <dt>Endpoints</dt>
                            <dd>
                              <code>/*</code> targets each item in a repeated node.
                            </dd>
                          </div>
                        )}
                        <div>
                          <dt>Cycle check</dt>
                          <dd>
                            {value.acyclic === true
                              ? 'A chain of these connections cannot lead back to its starting node.'
                              : 'This type does not enforce a cycle check.'}
                          </dd>
                        </div>
                      </dl>
                    )}
                    {onAction && (
                      <EditButton
                        what={`relation ${name}`}
                        editing={edit}
                        disabled={invalid}
                        onChange={setEditing}
                      />
                    )}
                    {edit && (
                      <RelationForm
                        name={name}
                        value={value}
                        definition={definition}
                        options={options}
                        act={onAction}
                        open={setOpened}
                      />
                    )}
                  </div>
                </NodeRow>
              );
            })}
          </div>
        </NodeRows>
      )}
    </section>
  );
}
