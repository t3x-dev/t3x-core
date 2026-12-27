'use client';

import { ArrowRight, ChevronRight, Plus, Trash2 } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { type SchemaDefinition, schemaRecord } from '@/domain/schemas/schemaFieldEditing';
import {
  changeRelation,
  relationEndpoints,
  relationName,
  relationRules,
} from '@/domain/schemas/schemaRelations';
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
  change,
  open,
}: {
  name: string;
  value: SchemaDefinition;
  definition: SchemaDefinition;
  options: string[];
  change: (value: SchemaDefinition) => void;
  open: (key: string) => void;
}) {
  const prefix = useId();
  function set(key: string, next: unknown) {
    const updated = { ...value };
    if (next === undefined || next === '') delete updated[key];
    else updated[key] = next;
    change(changeRelation(definition, name, updated));
  }
  return (
    <div className={s.form}>
      <div className={s.name}>
        <span>Relationship type</span>
        <SchemaFieldName
          kind="relation"
          label={'Relationship type name ' + name}
          name={name}
          names={Object.keys(schemaRecord(definition.relationTypes))}
          onChange={(next) => {
            open(next);
            change(changeRelation(definition, name, value, next));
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
          onClick={() => change(changeRelation(definition, name))}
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
  onChange,
}: {
  definition: SchemaDefinition;
  onChange?: (value: SchemaDefinition) => void;
}) {
  const types = schemaRecord(definition.relationTypes);
  const entries = Object.entries(types);
  const options = useMemo(() => relationEndpoints(definition), [definition]);
  const [opened, setOpened] = useState<string>();
  function add() {
    const name = relationName(types);
    const first = options[0];
    if (!first || !onChange) return;
    setOpened(name);
    onChange(changeRelation(definition, name, { from: first, to: first }));
  }
  return (
    <section className={s.relations} aria-label="Relationship types">
      <header>
        <h2>Relations</h2>
        <span>
          {entries.length} {entries.length === 1 ? 'type' : 'types'}
        </span>
        {onChange && (
          <button type="button" disabled={!options.length} onClick={add}>
            <Plus size={14} aria-hidden="true" />
            Add relationship type
          </button>
        )}
      </header>
      {!entries.length ? (
        <div className={s.empty}>
          <h3>
            {onChange
              ? 'No relationship types in this candidate'
              : 'This version has no relationship types'}
          </h3>
          <p>
            {onChange && !options.length
              ? 'Add nodes in Structure to define a connection.'
              : 'A relationship type specifies which nodes can be connected and in which direction.'}
          </p>
        </div>
      ) : (
        <>
          <div className={s.columns} aria-hidden="true">
            <span>Relationship type</span>
            <span>From</span>
            <span>To</span>
            <span>Cycle check</span>
          </div>
          {entries.map(([name, raw]) => {
            const value = schemaRecord(raw);
            const rules = relationRules(definition, name);
            const description = text(value.description);
            const guidance = text(value.contentGuidance ?? value.content_guidance);
            const from = text(value.from);
            const to = text(value.to);
            const missing = [from, to].filter((path) => !options.includes(path));
            return (
              <details
                key={name}
                className={s.row}
                open={opened === name}
                onToggle={(event) => {
                  if (event.currentTarget.open) setOpened(name);
                  else setOpened((previous) => (previous === name ? undefined : previous));
                }}
              >
                <summary>
                  <strong>
                    <ChevronRight size={14} aria-hidden="true" />
                    <code>{name}</code>
                  </strong>
                  <code>
                    <span className="sr-only">From </span>
                    {from || 'Missing'}
                  </code>
                  <code className={s.to}>
                    <ArrowRight size={15} aria-hidden="true" />
                    <span className="sr-only">To </span>
                    {to || 'Missing'}
                  </code>
                  <span>
                    {value.acyclic === true
                      ? 'Prevent cycles'
                      : value.acyclic === false
                        ? 'Off'
                        : 'Not set'}
                  </span>
                </summary>
                <div className={s.detail}>
                  {!!missing.length && (
                    <p role="alert">Choose an existing node for each endpoint.</p>
                  )}
                  {!!rules.length && (
                    <p>
                      Required by {rules.join(', ')}.{' '}
                      {onChange ? 'Review these rules before renaming or removing this type.' : ''}
                    </p>
                  )}
                  {onChange ? (
                    <RelationForm
                      name={name}
                      value={value}
                      definition={definition}
                      options={options}
                      change={onChange}
                      open={setOpened}
                    />
                  ) : (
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
                </div>
              </details>
            );
          })}
        </>
      )}
      <aside className={s.example}>
        <h3>Example · Task dependencies</h3>
        <p>
          A → B means task A waits for task B. With cycle checks on, B → A is rejected because the
          two tasks would wait for each other.
        </p>
        <p>
          {onChange
            ? 'Define allowed connections here.'
            : 'Use Edit in Studio to change allowed connections when available.'}{' '}
          Use Rules to require a connection.
        </p>
      </aside>
    </section>
  );
}
