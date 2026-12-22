'use client';

import { FileDiff, GitFork, ListChecks, ListTree, Tags } from 'lucide-react';
import type { ReactNode } from 'react';
import { StateValueReader } from '@/components/project/StateValueReader';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { shortHash } from '@/domain/format/formatters';
import { type SchemaDefinition, schemaRecord } from '@/domain/schemas/schemaFieldEditing';
import { type SchemaSection, schemaSections } from '@/domain/schemas/schemaSections';
import { SchemaRelations } from './SchemaRelations';
import s from './SchemaSections.module.css';

const icons = {
  Structure: ListTree,
  Relations: GitFork,
  Rules: ListChecks,
  Changes: FileDiff,
  Versions: Tags,
};

export type SchemaViewContext = {
  definition?: SchemaDefinition;
  name?: string;
  hash?: string | null;
  adopted?: string | null;
  candidate?: string;
  onSettings?: () => void;
  editing?: boolean;
  invalid?: boolean;
  invalidArea?: SchemaSection;
};

export function SchemaSections({
  active,
  onSelect,
  children,
  actions,
  ...context
}: SchemaViewContext & {
  active: SchemaSection;
  onSelect: (value: SchemaSection) => void;
  children: ReactNode;
  actions?: ReactNode;
}) {
  const inEditor = active === 'Structure' || (context.editing && active === 'Relations');
  return (
    <Tabs
      className={s.sections}
      value={active}
      onValueChange={(value) => onSelect(value as SchemaSection)}
    >
      <div className={s.nav}>
        <TabsList className={s.list} aria-label="Schema views">
          {schemaSections.map((label) => {
            const Icon = icons[label];
            return (
              <TabsTrigger className={s.tab} key={label} value={label}>
                <Icon size={14} aria-hidden="true" />
                {label}
              </TabsTrigger>
            );
          })}
        </TabsList>
        {actions && <div className={s.actions}>{actions}</div>}
      </div>
      {/* Keep the editor, its validation state, undo history and the read position alive. */}
      <TabsContent
        value={inEditor ? active : 'Structure'}
        forceMount
        hidden={!inEditor}
        className={s.structure}
      >
        {children}
      </TabsContent>
      {!inEditor && (
        <TabsContent value={active} className={s.panel} key={active}>
          <SchemaSectionView section={active} {...context} />
        </TabsContent>
      )}
    </Tabs>
  );
}

function SchemaSectionView({
  section,
  definition,
  name,
  hash,
  adopted,
  candidate,
  onSettings,
  editing,
  invalid,
  invalidArea,
}: SchemaViewContext & { section: Exclude<SchemaSection, 'Structure'> }) {
  if (section === 'Relations')
    return definition ? (
      <SchemaRelations definition={definition} />
    ) : (
      <p>The definition is unavailable.</p>
    );
  if (section === 'Rules') {
    const entries = Array.isArray(definition?.rules)
      ? definition.rules.map(
          (rule, index) => [String(schemaRecord(rule).id ?? index + 1), rule] as const
        )
      : [];
    return (
      <>
        <header>
          <h2>{section}</h2>
          <span>{entries.length}</span>
          {editing && (
            <button type="button" disabled={!onSettings} onClick={onSettings}>
              Edit {section.toLowerCase()}
            </button>
          )}
        </header>
        {!definition ? (
          <p>The definition is unavailable.</p>
        ) : !entries.length ? (
          <p>This definition has no shared rules.</p>
        ) : (
          <ul>
            {entries.map(([key, value]) => (
              <li key={key}>
                <strong>{key}</strong>
                <StateValueReader compact value={value} />
              </li>
            ))}
          </ul>
        )}
      </>
    );
  }
  const matches = adopted && hash && hash === adopted;
  return (
    <>
      <header>
        <h2>{section}</h2>
      </header>
      <dl>
        <div>
          <dt>{editing ? 'Editing' : 'Viewing'}</dt>
          <dd>
            {candidate ?? name ?? 'Definition'}{' '}
            {hash && <code title={hash}>{shortHash(hash)}</code>}
          </dd>
        </div>
        <div>
          <dt>Workspace uses</dt>
          <dd>
            {adopted ? (
              <code title={adopted}>{shortHash(adopted)}</code>
            ) : adopted === null ? (
              'Unbound'
            ) : (
              'Binding unavailable'
            )}
          </dd>
        </div>
      </dl>
      {section === 'Changes' && (
        <p>
          {invalid
            ? 'Resolve errors in ' + (invalidArea ?? 'Structure') + ' to check the candidate.'
            : matches
              ? 'The definitions match.'
              : hash && adopted
                ? 'The definitions differ. Viewing or saving a candidate does not apply it.'
                : 'Two verified definitions are needed to compare changes.'}
        </p>
      )}
    </>
  );
}
