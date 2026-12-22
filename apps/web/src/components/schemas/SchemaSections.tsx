'use client';

import { FileDiff, GitFork, ListChecks, ListTree, Tags } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { shortHash } from '@/domain/format/formatters';
import type { SchemaComparisonData } from '@/domain/schemas/schemaComparison';
import type { SchemaDefinition } from '@/domain/schemas/schemaFieldEditing';
import { type SchemaSection, schemaSections } from '@/domain/schemas/schemaSections';
import { SchemaComparison, type SchemaComparisonChoice } from './SchemaComparison';
import { SchemaRelations } from './SchemaRelations';
import { type RuleNavigation, SchemaRules } from './SchemaRules';
import s from './SchemaSections.module.css';

const icons = {
  Structure: ListTree,
  Relations: GitFork,
  Rules: ListChecks,
  Changes: FileDiff,
  Versions: Tags,
};

export type SchemaViewContext = RuleNavigation & {
  definition?: SchemaDefinition;
  comparison?: SchemaComparisonData;
  name?: string;
  hash?: string | null;
  adopted?: string | null;
  candidate?: string;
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
  const [choice, setChoice] = useState<SchemaComparisonChoice>({});
  const inEditor =
    active === 'Structure' || (context.editing && (active === 'Relations' || active === 'Rules'));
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
          {active === 'Changes' ? (
            context.comparison ? (
              <SchemaComparison choice={choice} onSelect={setChoice} data={context.comparison} />
            ) : (
              <p>The comparison is unavailable.</p>
            )
          ) : (
            <SchemaSectionView section={active} {...context} />
          )}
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
  ruleField,
  onInspectField,
  onRuleField,
  editing,
}: SchemaViewContext & { section: Exclude<SchemaSection, 'Structure' | 'Changes'> }) {
  if (section === 'Relations')
    return definition ? (
      <SchemaRelations definition={definition} />
    ) : (
      <p>The definition is unavailable.</p>
    );
  if (section === 'Rules')
    return definition ? (
      <SchemaRules
        definition={definition}
        ruleField={ruleField}
        onInspectField={onInspectField}
        onRuleField={onRuleField}
      />
    ) : (
      <p>The definition is unavailable.</p>
    );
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
    </>
  );
}
