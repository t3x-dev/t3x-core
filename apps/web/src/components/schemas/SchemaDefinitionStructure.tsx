'use client';

import { isSchemaKey } from '@t3x-dev/yschema/names';
import { ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useState,
} from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { fieldFormat } from '@/domain/schemas/fieldTypes';
import { fieldConstraintLabels, fieldPropertyLabels } from '@/domain/schemas/fieldValidation';
import { editedSettings } from '@/domain/schemas/schemaProposals';
import styles from './SchemaDefinitionStructure.module.css';

type Definition = Record<string, unknown>;
type Field = {
  key: string;
  label?: string;
  hint?: string;
  /** Lines hold one value on each line. */
  kind?: 'text' | 'number' | 'json' | 'array' | 'boolean' | 'lines';
  numbers?: boolean;
  options?: string[];
};
const contentKind: Field = { key: 'contentKind', options: ['prose', 'structured'] };
const descriptions: Field[] = [
  { key: 'description', kind: 'text' },
  { key: 'contentGuidance', kind: 'text' },
];
const slotFields: Field[] = [
  ...descriptions,
  contentKind,
  { key: 'provenanceRequired', kind: 'boolean' },
  { key: 'enum', kind: 'array' },
  { key: 'const', kind: 'json' },
  { key: 'default', kind: 'json' },
  { key: 'examples', kind: 'array' },
  ...['minimum', 'maximum', 'minLength', 'maxLength', 'maxWords'].map(
    (key): Field => ({ key, kind: 'number' })
  ),
  { key: 'pattern' },
  { key: 'format' },
  { key: 'gapQuestion', kind: 'text' },
];
const panelClass =
  'space-y-3 rounded-xl border border-[var(--stroke-divider)] bg-[var(--surface-card)] p-3';
const disclosureClass =
  'cursor-pointer select-none rounded-md text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]';
const reportErrorContext = createContext<(id: string, error?: string) => void>(() => {});

function record(value: unknown): Definition {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Definition) : {};
}

function withField(value: Definition, key: string, next: unknown): Definition {
  const result = { ...value };
  if (next === undefined) delete result[key];
  else result[key] = next;
  return result;
}

function freshKey(value: Definition, prefix: string) {
  let key = prefix;
  for (let i = 2; Object.hasOwn(value, key); i++) key = `${prefix}_${i}`;
  return key;
}

function rename(value: Definition, oldKey: string, key: string, next: unknown) {
  return Object.fromEntries(
    Object.entries(value).map(([name, item]) => [
      name === oldKey ? key : name,
      name === oldKey ? next : item,
    ])
  );
}

export function SchemaDefinitionStructure({
  value,
  onChange,
  onValidationChange,
  showNodes = true,
  embedded = false,
  progressive = false,
}: {
  showNodes?: boolean;
  embedded?: boolean;
  progressive?: boolean;
  value: Definition;
  onChange: (value: Definition) => void;
  onValidationChange: (error?: string) => void;
}) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const reportError = useCallback((id: string, error?: string) => {
    setErrors((current) =>
      current[id] === error ? current : (withField(current, id, error) as Record<string, string>)
    );
  }, []);
  useEffect(() => {
    onValidationChange(Object.values(errors)[0]);
  }, [errors, onValidationChange]);
  useEffect(() => () => onValidationChange(undefined), [onValidationChange]);
  const [newItems, setNewItems] = useState<string[]>([]);
  const relations = record(value.relationTypes);
  // YAML drafts can still contain invalid rule entries while the server preview
  // reports their errors. Keep Structure usable without rewriting those drafts.
  const rules = Array.isArray(value.rules) ? value.rules.map(record) : [];
  return (
    <reportErrorContext.Provider value={reportError}>
      <div className={embedded ? 'space-y-6' : 'min-h-0 flex-1 space-y-6 overflow-y-auto p-4'}>
        {showNodes && value.yschema !== undefined ? (
          <details className={panelClass}>
            <summary className={disclosureClass}>Schema metadata (read-only)</summary>
            <p className="text-xs text-[var(--text-tertiary)]">
              Root metadata and constraints belong to the immutable Base.
            </p>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 text-xs">
              {['yschema', 'name', 'version', 'description', 'strict'].map((key) => (
                <div className="contents" key={key}>
                  <dt className="font-mono">{key}</dt>
                  <dd className="break-words">{String(value[key] ?? 'Not set')}</dd>
                </div>
              ))}
            </dl>
          </details>
        ) : null}
        {showNodes ? (
          <NodesEditor
            nodes={record(value.nodes)}
            onChange={(nodes) => onChange({ ...value, nodes })}
          />
        ) : null}
        <section aria-label="Relationship types" className="space-y-3">
          <SectionHeader
            title="Relationship types"
            action="Add relationship type"
            onAdd={() => {
              const name = freshKey(relations, 'new_relation');
              setNewItems((items) => [...items, `relation:${name}`]);
              const endpoint = Object.keys(record(value.nodes))[0] ?? '';
              onChange({
                ...value,
                relationTypes: { ...relations, [name]: { from: endpoint, to: endpoint } },
              });
            }}
          />
          {progressive ? (
            <p className="text-xs text-[var(--text-secondary)]">
              Define which objects can connect and what the connection means.
            </p>
          ) : null}
          {progressive && !Object.keys(relations).length ? (
            <p className="text-xs text-[var(--text-secondary)]">No relationship types defined.</p>
          ) : null}
          {Object.entries(relations).map(([name, relation]) => (
            <DefinitionDisclosure
              key={name}
              enabled={progressive}
              label={name}
              summary={`${String(record(relation).from ?? '')} → ${String(record(relation).to ?? '')}`}
              initiallyOpen={newItems.includes(`relation:${name}`)}
            >
              <article aria-label={`Relation ${name}`} className={panelClass} key={name}>
                <div className="flex items-start gap-2">
                  <NameField
                    kind="relation"
                    label={`Relationship type name ${name}`}
                    name={name}
                    names={Object.keys(relations)}
                    onChange={(next) =>
                      onChange({ ...value, relationTypes: rename(relations, name, next, relation) })
                    }
                  />
                  <RemoveButton
                    label={`Remove relationship type ${name}`}
                    onClick={() =>
                      onChange({ ...value, relationTypes: withField(relations, name, undefined) })
                    }
                  />
                </div>
                <Fields
                  context={`relation ${name}`}
                  value={record(relation)}
                  fields={
                    progressive
                      ? [
                          { key: 'from', label: 'From node' },
                          { key: 'to', label: 'To node' },
                          { key: 'description', label: 'Description', kind: 'text' },
                          { key: 'contentGuidance', label: 'Usage guidance', kind: 'text' },
                          {
                            key: 'acyclic',
                            label: 'Prevent circular relationships',
                            hint: 'Disallow chains that lead back to their starting object.',
                            kind: 'boolean',
                          },
                        ]
                      : [
                          { key: 'from' },
                          { key: 'to' },
                          ...descriptions,
                          { key: 'acyclic', kind: 'boolean' },
                        ]
                  }
                  onChange={(next) =>
                    onChange({ ...value, relationTypes: { ...relations, [name]: next } })
                  }
                />
              </article>
            </DefinitionDisclosure>
          ))}
        </section>
        <section aria-label="Schema rules" className="space-y-3">
          <SectionHeader
            title="Rules"
            action="Add rule"
            onAdd={() => {
              const ids = Object.fromEntries(rules.map((rule) => [String(rule.id), true]));
              const id = freshKey(ids, 'new_rule');
              setNewItems((items) => [...items, `rule:${id}`]);
              onChange({ ...value, rules: [...rules, { id }] });
            }}
          />
          {progressive ? (
            <p className="text-xs text-[var(--text-secondary)]">
              Require a connection, or keep a written guideline. Written guidelines are not
              automatically checked.
            </p>
          ) : null}
          {progressive && !rules.length ? (
            <p className="text-xs text-[var(--text-secondary)]">No rules defined.</p>
          ) : null}
          {rules.map((rule, index) => (
            <DefinitionDisclosure
              key={String(rule.id)}
              enabled={progressive}
              label={String(rule.id)}
              summary={rule.kind === 'required_relation' ? 'Required relationship' : 'Guideline'}
              initiallyOpen={newItems.includes(`rule:${rule.id}`)}
            >
              <RuleEditor
                friendly={progressive}
                key={String(rule.id)}
                rule={rule}
                rules={rules}
                relations={relations}
                onChange={(next) =>
                  onChange({ ...value, rules: rules.map((item, i) => (i === index ? next : item)) })
                }
                onRemove={() => onChange({ ...value, rules: rules.filter((_, i) => i !== index) })}
              />
            </DefinitionDisclosure>
          ))}
        </section>
      </div>
    </reportErrorContext.Provider>
  );
}

/** Same property controls and input validation in Studio and the Assistant confirmation card. */
export function SchemaChangeSettingsEditor({
  value,
  referenceRelations = {},
  onChange,
  onValidationChange,
  onCancel,
}: {
  value: import('@t3x-dev/api-client').AssistantSchemaSettingsInput;
  referenceRelations?: Definition;
  onChange: (value: import('@t3x-dev/api-client').AssistantSchemaSettingsInput) => void;
  onValidationChange: (error?: string) => void;
  onCancel: () => void;
}) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const reportError = useCallback((id: string, error?: string) => {
    setErrors((current) =>
      current[id] === error ? current : (withField(current, id, error) as Record<string, string>)
    );
  }, []);
  useEffect(() => {
    onValidationChange(Object.values(errors)[0]);
  }, [errors, onValidationChange]);
  const path = [value.nodePath, value.name].filter(Boolean).join('/');
  const changeDefinition = (name: string, definition: Definition) =>
    onChange(editedSettings(value, name, definition));
  if (value.action.endsWith('_relation') || value.action.endsWith('_rule')) {
    const relation = value.action.endsWith('_relation');
    return (
      <reportErrorContext.Provider value={reportError}>
        {relation ? (
          <Fields
            context={`relation ${value.name}`}
            value={value.definition}
            fields={[
              { key: 'from' },
              { key: 'to' },
              ...descriptions,
              { key: 'acyclic', kind: 'boolean' },
            ]}
            onChange={(definition) => changeDefinition(value.name, definition)}
          />
        ) : (
          <RuleEditor
            rule={{ ...value.definition, id: value.name }}
            rules={[{ id: value.name }]}
            lockName
            relations={referenceRelations}
            onChange={(definition) =>
              changeDefinition(value.name, { ...definition, id: value.name })
            }
            onRemove={onCancel}
          />
        )}
      </reportErrorContext.Provider>
    );
  }
  return (
    <reportErrorContext.Provider value={reportError}>
      {value.action.endsWith('_slot') ? (
        <SlotEditor
          name={value.name}
          path={path}
          slot={value.definition}
          names={[value.name]}
          required={value.required ?? false}
          lockName={!value.action.startsWith('add_')}
          initiallyExpanded
          onRequired={(required) => onChange({ ...value, required })}
          onChange={changeDefinition}
          onRemove={onCancel}
        />
      ) : (
        <NodeEditor
          name={value.name}
          attributesOnly={value.action === 'add_node'}
          path={path}
          node={{
            ...value.definition,
            ...(value.required !== undefined ? { required: value.required } : {}),
          }}
          lockName={!value.action.startsWith('add_')}
          names={[value.name]}
          onChange={changeDefinition}
          onRemove={onCancel}
        />
      )}
    </reportErrorContext.Provider>
  );
}

function SectionHeader({
  title,
  action,
  onAdd,
}: {
  title: string;
  action: string;
  onAdd: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
        {title}
      </h3>
      <Button onClick={onAdd} size="sm" type="button" variant="canvas-outline">
        <Plus className="size-3.5" />
        {action}
      </Button>
    </div>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button aria-label={label} onClick={onClick} size="icon-sm" type="button" variant="ghost">
      <Trash2 className="size-3.5" />
    </Button>
  );
}

function SettingsToggle({
  expanded,
  label,
  controls,
  onToggle,
}: {
  expanded: boolean;
  label: string;
  controls: string;
  onToggle: () => void;
}) {
  return (
    <button
      aria-label={`${expanded ? 'Collapse' : 'Expand'} settings for ${label}`}
      aria-expanded={expanded}
      aria-controls={controls}
      className="inline-flex size-6 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--hover-bg)] focus-visible:outline-2 focus-visible:outline-[var(--color-brand)]"
      onClick={onToggle}
      type="button"
    >
      {expanded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
    </button>
  );
}

function NodesEditor({
  nodes,
  path = '',
  onChange,
}: {
  nodes: Definition;
  path?: string;
  onChange: (nodes: Definition) => void;
}) {
  return (
    <section aria-label={path ? `Children of ${path}` : 'Schema nodes'} className="space-y-3">
      <SectionHeader
        title={path ? 'Child nodes' : 'Schema nodes'}
        action={path ? 'Add section inside' : 'Add node'}
        onAdd={() => onChange({ ...nodes, [freshKey(nodes, 'new_node')]: { slots: {} } })}
      />
      {!path ? (
        <p className="text-xs text-[var(--text-tertiary)]">
          Edit nodes, Slots, relationships and rules above the immutable Base. Renames may require
          updating relation endpoints.
        </p>
      ) : null}
      {Object.entries(nodes).map(([name, node]) => (
        <NodeEditor
          key={name}
          name={name}
          path={path ? `${path}/${name}` : name}
          node={record(node)}
          names={Object.keys(nodes)}
          onChange={(nextName, next) => onChange(rename(nodes, name, nextName, next))}
          onRemove={() => onChange(withField(nodes, name, undefined))}
        />
      ))}
      {!Object.keys(nodes).length ? (
        <p className="rounded-lg border border-dashed border-[var(--stroke-strong)] p-6 text-center text-xs text-[var(--text-tertiary)]">
          No {path ? 'child' : 'local'} nodes yet.
        </p>
      ) : null}
    </section>
  );
}

function NodeEditor({
  name,
  path,
  node,
  names,
  lockName = false,
  attributesOnly = false,
  onChange,
  onRemove,
}: {
  name: string;
  path: string;
  node: Definition;
  names: string[];
  lockName?: boolean;
  attributesOnly?: boolean;
  onChange: (name: string, node: Definition) => void;
  onRemove: () => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const settingsId = useId();
  const slots = record(node.slots);
  const required = Array.isArray(node.requiredSlots) ? (node.requiredSlots as string[]) : [];
  const updateSlot = (oldName: string, nextName: string, slot: Definition | undefined) => {
    const nextRequired = required
      .filter((key) => slot !== undefined || key !== oldName)
      .map((key) => (key === oldName ? nextName : key));
    onChange(name, {
      ...withField(node, 'requiredSlots', nextRequired.length ? nextRequired : undefined),
      slots:
        slot === undefined
          ? withField(slots, oldName, undefined)
          : rename(slots, oldName, nextName, slot),
    });
  };
  return (
    <article
      aria-label={`Node ${path}`}
      className="overflow-hidden rounded-xl border border-[var(--stroke-divider)] bg-[var(--surface-card)]"
    >
      <div className="grid grid-cols-[24px_minmax(0,1fr)_minmax(80px,110px)_32px] items-center gap-2 border-b border-[var(--stroke-divider)] bg-[var(--surface-elevated)] px-3 py-2">
        <SettingsToggle
          expanded={expanded}
          label={`node ${path}`}
          controls={settingsId}
          onToggle={() => setExpanded(!expanded)}
        />
        <NameField
          label={`Node name ${path}`}
          readOnly={lockName}
          name={name}
          names={names}
          onChange={(next) => onChange(next, node)}
        />
        <span className="justify-self-start rounded-full bg-[var(--accent-commit-soft)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--accent-commit)]">
          node
        </span>
        <RemoveButton label={`Remove node ${path}`} onClick={onRemove} />
      </div>
      <div id={settingsId} hidden={!expanded} className="space-y-3 p-3">
        <details className="space-y-3 rounded-lg border border-dashed border-[var(--stroke-default)] px-3 py-2 open:border-solid open:bg-[var(--surface-panel)]">
          <summary className={disclosureClass}>Node settings</summary>
          <div className="flex flex-wrap gap-4">
            {['required', 'repeated'].map((key) => (
              <label className="flex h-9 items-center gap-1 text-xs" key={key}>
                <input
                  aria-label={`${key} for node ${path}`}
                  type="checkbox"
                  checked={node[key] === true}
                  onChange={(event) => onChange(name, { ...node, [key]: event.target.checked })}
                />
                {key}
              </label>
            ))}
          </div>
          <Fields
            context={`node ${path}`}
            value={node}
            fields={[...descriptions, contentKind]}
            onChange={(next) => onChange(name, next)}
          />
          <fieldset hidden={attributesOnly} disabled={attributesOnly} className="space-y-3">
            <label className="block space-y-1 text-xs">
              Children mode
              <select
                aria-label={`Children mode ${path}`}
                className="w-full min-w-0"
                value={
                  node.children === 'any' ? 'any' : node.children !== undefined ? 'defined' : ''
                }
                onChange={(event) =>
                  onChange(
                    name,
                    withField(
                      node,
                      'children',
                      event.target.value === 'any'
                        ? 'any'
                        : event.target.value === 'defined'
                          ? {}
                          : undefined
                    )
                  )
                }
              >
                <option value="">Not set</option>
                <option value="defined">Defined child nodes</option>
                <option value="any">Any children</option>
              </select>
            </label>
            <p className="text-xs text-[var(--text-tertiary)]">
              Changing children mode replaces its current definition. A repeated node cannot also
              define children.
            </p>
            {node.children !== undefined && node.children !== 'any' ? (
              <div className="border-l border-[var(--stroke-divider)] pl-3">
                <NodesEditor
                  nodes={record(node.children)}
                  path={path}
                  onChange={(children) => onChange(name, { ...node, children })}
                />
              </div>
            ) : null}
          </fieldset>
        </details>
        <div className="space-y-2" hidden={attributesOnly}>
          {Object.entries(slots).map(([slotName, value]) => (
            <SlotEditor
              key={slotName}
              name={slotName}
              path={`${path}/${slotName}`}
              slot={record(value)}
              names={Object.keys(slots)}
              required={required.includes(slotName)}
              onRequired={(checked) => {
                const next = new Set(required);
                if (checked) next.add(slotName);
                else next.delete(slotName);
                onChange(
                  name,
                  withField(node, 'requiredSlots', next.size ? [...next].sort() : undefined)
                );
              }}
              onChange={(nextName, slot) => updateSlot(slotName, nextName, slot)}
              onRemove={() => updateSlot(slotName, slotName, undefined)}
            />
          ))}
          <Button
            onClick={() =>
              onChange(name, {
                ...node,
                slots: { ...slots, [freshKey(slots, 'new_slot')]: { type: 'string' } },
              })
            }
            className="w-full justify-center border border-dashed border-[var(--stroke-default)] text-[var(--text-secondary)] hover:border-[var(--accent-commit)] hover:text-[var(--accent-commit)]"
            size="sm"
            type="button"
            variant="ghost"
          >
            <Plus className="size-3.5" />
            Add Slot
          </Button>
        </div>
      </div>
    </article>
  );
}

function SlotEditor({
  name,
  path,
  slot,
  names,
  required,
  onRequired,
  onChange,
  onRemove,
  initiallyExpanded = false,
  lockName = false,
}: {
  name: string;
  path: string;
  slot: Definition;
  names: string[];
  required: boolean;
  onRequired: (required: boolean) => void;
  onChange: (name: string, slot: Definition) => void;
  onRemove: () => void;
  initiallyExpanded?: boolean;
  lockName?: boolean;
}) {
  const [expanded, setExpanded] = useState(initiallyExpanded);
  const settingsId = useId();
  return (
    <section
      aria-label={`Slot ${path}`}
      className={`rounded-lg border p-2 transition-colors ${expanded ? 'border-[var(--stroke-default)] bg-[var(--surface-panel)]' : 'border-[var(--stroke-divider)] bg-[var(--surface-card)] hover:border-[var(--stroke-default)]'}`}
    >
      <div className="grid grid-cols-[24px_minmax(0,1fr)_minmax(80px,110px)_32px] items-center gap-2">
        <SettingsToggle
          expanded={expanded}
          label={`slot ${path}`}
          controls={settingsId}
          onToggle={() => setExpanded(!expanded)}
        />
        <NameField
          label={`Slot name ${name}`}
          readOnly={lockName}
          name={name}
          names={names}
          onChange={(next) => onChange(next, slot)}
        />
        <select
          aria-label={`Slot type ${name}`}
          className="w-full min-w-0"
          value={typeof slot.type === 'string' ? slot.type : ''}
          onChange={(event) =>
            onChange(name, withField(slot, 'type', event.target.value || undefined))
          }
        >
          <option value="">Any type</option>
          {['string', 'number', 'integer', 'boolean', 'array', 'object', 'null'].map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </select>
        <RemoveButton label={`Remove slot ${name}`} onClick={onRemove} />
      </div>
      <div
        id={settingsId}
        hidden={!expanded}
        className="mt-2 space-y-3 border-t border-[var(--stroke-divider)] px-1 pt-3"
      >
        <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">
          Slot settings
        </h4>
        <label className="flex h-9 items-center gap-1 text-xs">
          <input
            aria-label={`required for slot ${path}`}
            type="checkbox"
            checked={required}
            onChange={(event) => onRequired(event.target.checked)}
          />
          required
        </label>
        <Fields
          context={`slot ${path}`}
          value={slot}
          fields={slotFields}
          onChange={(next) => onChange(name, next)}
        />
        <fieldset className="space-y-2">
          <legend className="text-xs font-medium">YOps hint</legend>
          <Fields
            context={`YOps hint ${path}`}
            value={record(slot.yopsHint)}
            fields={[
              { key: 'preferredOp', options: ['define', 'set', 'populate', 'append'] },
              { key: 'path' },
              { key: 'slot' },
            ]}
            onChange={(hint) =>
              onChange(
                name,
                withField(slot, 'yopsHint', Object.keys(hint).length ? hint : undefined)
              )
            }
          />
        </fieldset>
      </div>
    </section>
  );
}

export function RuleEditor({
  endpoints,
  friendly = false,
  rule,
  rules,
  relations,
  lockName = false,
  onChange,
  onRemove,
}: {
  endpoints?: string[];
  friendly?: boolean;
  rule: Definition;
  rules: Definition[];
  relations: Definition;
  lockName?: boolean;
  onChange: (rule: Definition) => void;
  onRemove: () => void;
}) {
  const id = String(rule.id ?? '');
  return (
    <article
      aria-label={`Rule ${id}`}
      className={endpoints ? styles.ruleForm : panelClass}
      data-relation={rule.kind === 'required_relation' || undefined}
    >
      <div className="flex items-start gap-2">
        {endpoints && <span>Rule ID</span>}
        <NameField
          label={`Rule id ${id}`}
          readOnly={lockName}
          name={id}
          names={rules.filter((item) => item !== rule).map((item) => String(item.id))}
          kind="rule"
          onChange={(next) => onChange({ ...rule, id: next })}
        />
        {!endpoints && <RemoveButton label={`Remove rule ${id}`} onClick={onRemove} />}
      </div>
      <label className="block space-y-1 text-xs">
        {friendly ? 'Rule type' : 'kind'}
        <select
          aria-label={`kind for rule ${id}`}
          className="w-full min-w-0"
          value={rule.kind === 'required_relation' ? 'required_relation' : ''}
          onChange={(event) => {
            if (event.target.value) {
              const relationType = Object.keys(relations)[0] ?? '';
              const endpoints = record(relations[relationType]);
              onChange({
                ...rule,
                kind: 'required_relation',
                relationType,
                from: endpoints.from ?? '',
                to: endpoints.to ?? '',
              });
            } else {
              const {
                kind: _kind,
                relationType: _relationType,
                from: _from,
                to: _to,
                ...reserved
              } = rule;
              onChange(reserved);
            }
          }}
        >
          <option value="">
            {friendly
              ? 'Guideline — not automatically checked'
              : 'Reserved rule (description only)'}
          </option>
          <option
            value="required_relation"
            disabled={!!endpoints && !Object.keys(relations).length}
          >
            {friendly ? 'Required relationship' : 'required_relation'}
          </option>
        </select>
      </label>
      <Fields
        context={`rule ${id}`}
        value={rule}
        fields={
          rule.kind === 'required_relation'
            ? [
                {
                  key: 'relationType',
                  label: friendly ? 'Relationship type' : undefined,
                  options: Object.keys(relations),
                },
                { key: 'from', label: friendly ? 'From node' : undefined, options: endpoints },
                { key: 'to', label: friendly ? 'To node' : undefined, options: endpoints },
                { key: 'description', label: friendly ? 'Description' : undefined, kind: 'text' },
              ]
            : [{ key: 'description', label: friendly ? 'Description' : undefined, kind: 'text' }]
        }
        onChange={onChange}
      />
      {endpoints && (
        <Button
          size="sm"
          variant="ghost"
          type="button"
          aria-label={`Remove rule ${id}`}
          onClick={onRemove}
        >
          <Trash2 size={14} aria-hidden="true" />
          Remove rule
        </Button>
      )}
    </article>
  );
}

function DefinitionDisclosure({
  enabled,
  label,
  summary,
  initiallyOpen = false,
  children,
}: {
  enabled: boolean;
  label: string;
  summary: string;
  initiallyOpen?: boolean;
  children: import('react').ReactNode;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  if (!enabled) return children;
  return (
    <details
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="border-t border-[var(--stroke-divider)] py-2"
    >
      <summary className="cursor-pointer text-xs">
        <strong className="font-medium">{label}</strong>
        <span className="mt-1 block text-[var(--text-secondary)]">{summary}</span>
      </summary>
      <div className="pt-3">{children}</div>
    </details>
  );
}

function Fields({
  context,
  value,
  fields,
  onChange,
  onRemove,
}: {
  context: string;
  value: Definition;
  fields: Field[];
  onChange: (value: Definition) => void;
  onRemove?: (key: string) => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {fields.map((field) => (
        <DefinitionField
          key={field.key}
          context={context}
          field={field}
          value={value[field.key]}
          onChange={(next) => onChange(withField(value, field.key, next))}
          onRemove={onRemove && (() => onRemove(field.key))}
        />
      ))}
    </div>
  );
}

function DefinitionField({
  context,
  field,
  value,
  onChange,
  onRemove,
}: {
  context: string;
  field: Field;
  value: unknown;
  onChange: (value: unknown) => void;
  onRemove?: () => void;
}) {
  const label = `${field.label ?? field.key} for ${context}`;
  const id = useId();
  const reportError = useContext(reportErrorContext);
  const serialized =
    field.kind === 'json' || field.kind === 'array'
      ? value === undefined
        ? ''
        : JSON.stringify(value, null, 2)
      : field.kind === 'lines'
        ? ((value as unknown[] | undefined) ?? []).join('\n')
        : String(value ?? '');
  const [draft, setDraft] = useState(serialized);
  const [error, setError] = useState<string>();
  useEffect(() => {
    setDraft(serialized);
    setError(undefined);
    reportError(id);
  }, [serialized, id, reportError]);
  useEffect(() => () => reportError(id), [id, reportError]);
  const edit = (text: string) => {
    setDraft(text);
    try {
      let next: unknown = text || undefined;
      if (text.trim() && field.kind === 'number') {
        next = Number(text);
        if (!Number.isFinite(next)) throw Error('Enter a finite number.');
        if (
          ['minLength', 'maxLength', 'maxWords'].includes(field.key) &&
          (!Number.isInteger(next) || Number(next) < (field.key === 'maxWords' ? 1 : 0))
        )
          throw Error(
            field.key === 'maxWords' ? 'Enter a positive integer.' : 'Enter a non-negative integer.'
          );
      } else if (field.kind === 'number') next = undefined;
      if (field.kind === 'lines') {
        const lines = text
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean);
        const values = field.numbers ? lines.map(Number) : lines;
        if (field.numbers && !values.every(Number.isFinite))
          throw Error('Enter one number per line.');
        next = values.length ? values : undefined;
      }
      if (field.kind === 'json' || field.kind === 'array') {
        next = text.trim() ? JSON.parse(text) : undefined;
        if (next !== undefined && field.kind === 'array' && !Array.isArray(next))
          throw Error('Enter a JSON array.');
        if (field.key === 'enum' && Array.isArray(next) && next.length === 0)
          throw Error('Enum must contain at least one value.');
        if (next !== undefined && !finiteJson(next)) throw Error('JSON numbers must be finite.');
      }
      setError(undefined);
      reportError(id);
      onChange(next);
    } catch (cause) {
      const message = `${label}: ${cause instanceof Error ? cause.message : 'Invalid value.'}`;
      setError(message);
      reportError(id, message);
    }
  };
  const multiline = ['text', 'json', 'array', 'lines'].includes(field.kind ?? '');
  return (
    <div className={`min-w-0 space-y-1 ${multiline || field.hint ? 'sm:col-span-2' : ''}`}>
      <span className="flex items-center justify-between gap-2">
        <label className="block text-xs font-medium text-[var(--text-secondary)]" htmlFor={id}>
          {field.label ?? field.key}
          {field.kind === 'json' || field.kind === 'array' ? ' (JSON)' : ''}
          {field.kind === 'lines' ? ', one per line' : ''}
        </label>
        {onRemove ? (
          <button
            type="button"
            className="cursor-pointer text-xs text-[var(--text-secondary)] underline underline-offset-2 hover:text-[var(--text-primary)]"
            aria-label={`Remove ${label}`}
            onClick={onRemove}
          >
            Remove
          </button>
        ) : null}
      </span>
      {field.hint ? <p className="text-xs text-[var(--text-secondary)]">{field.hint}</p> : null}
      {field.options || field.kind === 'boolean' ? (
        <select
          id={id}
          aria-label={label}
          className="w-full min-w-0"
          value={value === undefined ? '' : String(value)}
          onChange={(event) =>
            onChange(
              event.target.value === ''
                ? undefined
                : field.kind === 'boolean'
                  ? event.target.value === 'true'
                  : event.target.value
            )
          }
        >
          <option value="">Not set</option>
          {field.options &&
            typeof value === 'string' &&
            value &&
            !field.options.includes(value) && <option value={value}>{value} · unavailable</option>}
          {(field.options ?? ['true', 'false']).map((option) => (
            <option key={option} value={option}>
              {field.kind === 'boolean' ? (option === 'true' ? 'Yes' : 'No') : option}
            </option>
          ))}
        </select>
      ) : multiline ? (
        <Textarea
          id={id}
          aria-label={label}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          className="min-h-16 text-xs md:text-xs"
          onChange={(event) => edit(event.target.value)}
          rows={2}
          value={draft}
        />
      ) : (
        <Input
          id={id}
          aria-label={label}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          className="text-xs"
          inputMode={field.kind === 'number' ? 'decimal' : undefined}
          onChange={(event) => edit(event.target.value)}
          value={draft}
        />
      )}
      {error ? (
        <p id={`${id}-error`} className="text-xs text-[var(--destructive)]" role="alert">
          {error}
        </p>
      ) : null}
      {field.kind === 'json' || field.kind === 'array' ? (
        <p className="text-[10px] text-[var(--text-tertiary)]">
          Blank removes this setting. Use JSON quotes for strings. null, false and 0 are explicit
          values.
        </p>
      ) : null}
    </div>
  );
}

function finiteJson(value: unknown): boolean {
  if (typeof value === 'number') return Number.isFinite(value);
  if (value && typeof value === 'object') return Object.values(value).every(finiteJson);
  return true;
}

function NameField({
  label,
  name,
  names,
  kind = 'field',
  readOnly = false,
  onChange,
}: {
  label: string;
  name: string;
  names: string[];
  kind?: 'field' | 'relation' | 'rule';
  readOnly?: boolean;
  onChange: (name: string) => void | boolean;
}) {
  const id = useId();
  const reportError = useContext(reportErrorContext);
  const [draft, setDraft] = useState(name);
  const [error, setError] = useState<string>();
  useEffect(() => {
    setDraft(name);
  }, [name]);
  useEffect(() => () => reportError(id), [id, reportError]);
  const validate = (text: string) =>
    !text.trim()
      ? 'Name is required.'
      : kind === 'field' && !isSchemaKey(text)
        ? 'Start with a letter, then use letters, numbers, _ or -.'
        : kind === 'relation' && !/^[a-z][a-z0-9_]*$/.test(text)
          ? !/^[a-z]/.test(text)
            ? 'Start with a lowercase letter.'
            : text.includes('-')
              ? 'Use _ instead of -.'
              : 'Use lowercase letters, numbers or _.'
          : text !== name && names.includes(text)
            ? 'This name is already in use.'
            : undefined;
  return (
    <div className={styles.nameField}>
      <Input
        aria-label={label}
        disabled={readOnly}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        className="font-mono text-xs"
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
          const message = validate(event.target.value);
          setError(message);
          reportError(id, message);
        }}
        onBlur={() => {
          const message = validate(draft);
          setError(message);
          reportError(id, message);
          if (!message && draft !== name && onChange(draft) === false) setDraft(name);
        }}
      />
      {error ? (
        <p id={`${id}-error`} className={styles.nameFeedback} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Shared validation and attribute controls for the main Studio data editor. */
export function SchemaFieldValidation({
  children,
  onValidationChange,
}: {
  children: import('react').ReactNode;
  onValidationChange: (error?: string) => void;
}) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const reportError = useCallback((id: string, error?: string) => {
    setErrors((current) =>
      current[id] === error ? current : (withField(current, id, error) as Record<string, string>)
    );
  }, []);
  useEffect(() => {
    onValidationChange(Object.values(errors)[0]);
  }, [errors, onValidationChange]);
  return <reportErrorContext.Provider value={reportError}>{children}</reportErrorContext.Provider>;
}

export { NameField as SchemaFieldName };

const propertyHints: Record<string, string> = {
  enum: 'Only these values are accepted.',
  const: 'Every value must match this exactly.',
  default: 'Suggested when preparing changes; not filled in automatically.',
  maxWords: 'Counts words separated by whitespace, not individual Chinese characters.',
  pattern: 'A regular expression that the text must match.',
  format: 'A note for people and AI. To have T3X check a format, choose it as the type.',
  provenanceRequired: 'Every value must say where it comes from.',
  gapQuestion: 'The question to ask when required information is missing.',
};
const propertyGroups = [
  {
    label: 'Content guidance',
    keys: ['contentGuidance', 'contentKind', 'examples', 'gapQuestion'],
  },
  {
    label: 'Values and limits',
    keys: [
      'enum',
      'const',
      'default',
      'minimum',
      'maximum',
      'minLength',
      'maxLength',
      'maxWords',
      'pattern',
      'repeated',
    ],
  },
  { label: 'Source', keys: ['provenanceRequired'] },
  { label: 'Advanced', keys: ['format'] },
];

/** The rules that can hold a value of this type. */
function fitsType(key: string, type: unknown): boolean {
  const types: Record<string, string[]> = {
    minimum: ['number', 'integer'],
    maximum: ['number', 'integer'],
    minLength: ['string', 'array'],
    maxLength: ['string', 'array'],
    maxWords: ['string'],
    pattern: ['string'],
    enum: ['string', 'number', 'integer'],
  };
  return typeof type !== 'string' || !types[key] || types[key].includes(type);
}

/** Plain text for the values that need no JSON. */
function plainInput(field: Field, value: Definition): Partial<Field> {
  const numbers = value.type === 'number' || value.type === 'integer';
  if (value.type !== 'string' && !numbers) return {};
  const kind = numbers ? 'number' : 'string';
  const current = value[field.key];
  if (field.key === 'enum' || field.key === 'examples')
    return current === undefined ||
      (Array.isArray(current) &&
        current.every((item) => typeof item === kind && !String(item).includes('\n')))
      ? { kind: 'lines', numbers }
      : {};
  if (field.key === 'const' || field.key === 'default')
    return current === undefined || typeof current === kind
      ? { kind: numbers ? 'number' : 'text' }
      : {};
  return {};
}

export function SchemaFieldProperties({
  kind,
  path,
  value,
  onChange,
  children,
  rules: leading,
  trying,
  studio = false,
}: {
  kind: 'node' | 'slot';
  path: string;
  value: Definition;
  onChange: (next: Definition) => void;
  children?: ReactNode;
  /** The rules that every field has, such as its type. */
  rules?: ReactNode;
  /** A place to try a value, right below the rules. */
  trying?: ReactNode;
  studio?: boolean;
}) {
  const [added, setAdded] = useState<string[]>([]);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const fields: Field[] = (
    kind === 'slot'
      ? slotFields
      : [...descriptions, contentKind, { key: 'repeated', kind: 'boolean' } as Field]
  ).map((field) => ({
    ...field,
    ...(studio ? plainInput(field, value) : {}),
    label:
      value.type === 'array' && ['minLength', 'maxLength'].includes(field.key)
        ? `${field.key === 'minLength' ? 'Fewest' : 'Most'} items`
        : (fieldConstraintLabels[field.key] ?? fieldPropertyLabels[field.key]),
    hint: propertyHints[field.key],
  }));
  const configured = fields.filter(
    (field) =>
      field.key !== 'description' &&
      !(field.key === 'format' && fieldFormat(value)) &&
      (value[field.key] !== undefined || added.includes(field.key))
  );
  const available = fields.filter(
    (field) =>
      field.key !== 'description' &&
      !(field.key === 'format' && fieldFormat(value)) &&
      !configured.includes(field)
  );
  const context = `${kind} ${path}`;
  const ruleKeys = [
    'enum',
    'const',
    'minimum',
    'maximum',
    'minLength',
    'maxLength',
    'maxWords',
    'pattern',
    'repeated',
    'provenanceRequired',
  ];
  const rules = configured.filter((field) => ruleKeys.includes(field.key));
  const advanced = configured.filter((field) => !ruleKeys.includes(field.key));
  const advancedCount = advanced.length + (value.yopsHint ? 1 : 0);
  const addSetting = (choices: Field[], label = 'Add a setting') =>
    choices.length ? (
      <label className="block space-y-1 text-xs">
        <span>{label}</span>
        <select
          className="w-full min-w-0"
          value=""
          onChange={(event) => {
            const key = event.target.value;
            if (key) {
              // A yes or no rule is meant as soon as it is added.
              if (['provenanceRequired', 'repeated'].includes(key))
                onChange(withField(value, key, true));
              setAdded((current) => [...current, key]);
              if (!ruleKeys.includes(key)) setAdvancedOpen(true);
            }
          }}
        >
          <option value="">{label === 'Add rule' ? 'Choose a rule…' : 'Choose a setting…'}</option>
          {propertyGroups.map((group) => {
            const grouped = choices.filter((field) => group.keys.includes(field.key));
            return grouped.length ? (
              <optgroup key={group.label} label={group.label}>
                {grouped.map((field) => (
                  <option key={field.key} value={field.key}>
                    {field.label}
                  </option>
                ))}
              </optgroup>
            ) : null;
          })}
        </select>
      </label>
    ) : null;
  const about = (
    <section aria-label="Basic properties" className={panelClass}>
      <h3 className="text-xs font-medium">
        {studio ? 'Name and description' : 'Basic properties'}
      </h3>
      {children}
      <Fields
        context={context}
        value={value}
        fields={fields.filter((field) => field.key === 'description')}
        onChange={onChange}
      />
    </section>
  );
  return (
    <div className={studio ? 'grid items-start gap-3 md:grid-cols-2' : 'space-y-3'}>
      {studio ? null : about}
      <section aria-label="Validation rules" className={panelClass}>
        <h3 className="text-xs font-medium">{studio ? 'Rules' : 'Validation rules'}</h3>
        {leading}
        {rules.length ? (
          <Fields
            context={context}
            value={value}
            fields={rules}
            onChange={onChange}
            onRemove={
              studio
                ? (key) => {
                    setAdded((current) => current.filter((item) => item !== key));
                    onChange(withField(value, key, undefined));
                  }
                : undefined
            }
          />
        ) : leading ? null : (
          <p className="text-xs text-[var(--text-secondary)]">No additional rules.</p>
        )}
        {studio
          ? addSetting(
              available.filter(
                (field) => ruleKeys.includes(field.key) && fitsType(field.key, value.type)
              ),
              'Add rule'
            )
          : null}
        {trying}
      </section>
      {studio ? about : null}
      {!studio ? addSetting(available) : null}
      <details
        className={panelClass}
        open={advancedOpen}
        onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}
      >
        <summary className={disclosureClass}>
          Advanced settings{advancedCount ? ` · ${advancedCount}` : ''}
        </summary>
        <Fields context={context} value={value} fields={advanced} onChange={onChange} />
        {studio ? addSetting(available.filter((field) => !ruleKeys.includes(field.key))) : null}
        {kind === 'slot' ? (
          <section aria-label="YOps hints" className="space-y-3">
            <h4 className="text-xs font-medium">YOps hints</h4>
            <p className="text-xs text-[var(--text-secondary)]">
              Optional hints for generating write operations. These do not change validation.
            </p>
            <Fields
              context={`YOps hint ${path}`}
              value={record(value.yopsHint)}
              fields={[
                {
                  key: 'preferredOp',
                  label: 'Preferred YOps operation',
                  options: ['define', 'set', 'populate', 'append'],
                },
                { key: 'path', label: 'Target path' },
                { key: 'slot', label: 'Target field' },
              ]}
              onChange={(hint) =>
                onChange(withField(value, 'yopsHint', Object.keys(hint).length ? hint : undefined))
              }
            />
          </section>
        ) : null}
      </details>
    </div>
  );
}
