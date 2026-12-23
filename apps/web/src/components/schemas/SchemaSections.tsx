'use client';

import { FileDiff, GitFork, ListChecks, ListTree, Tags } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { StartRow } from '@/components/project/RepositoryStart';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { SchemaComparisonData } from '@/domain/schemas/schemaComparison';
import type { SchemaDefinition } from '@/domain/schemas/schemaFieldEditing';
import { type SchemaSection, schemaSections } from '@/domain/schemas/schemaSections';
import { SchemaComparison, type SchemaComparisonChoice } from './SchemaComparison';
import { SchemaRelations } from './SchemaRelations';
import { type RuleNavigation, SchemaRules } from './SchemaRules';
import s from './SchemaSections.module.css';
import { SchemaVersions } from './SchemaVersions';
import type { PublicationAction } from './useSchemaPublication';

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
  publication?: PublicationAction;
  initialImpact?: boolean;
  continueHref?: string;
  onContinue?: () => void;
  adopted?: string | null;
  editing?: boolean;
  invalid?: boolean;
  invalidArea?: SchemaSection;
};

export function SchemaSections({
  active,
  onSelect,
  children,
  actions,
  emptyBranch,
  onRetryDraft,
  ...context
}: SchemaViewContext & {
  active: SchemaSection;
  onSelect: (value: SchemaSection, origin?: 'tab') => void;
  children: ReactNode;
  actions?: ReactNode;
  emptyBranch?: boolean;
  onRetryDraft?: () => void;
}) {
  const [choice, setChoice] = useState<SchemaComparisonChoice>(
    context.initialImpact ? { mode: 'impact' } : {}
  );
  const [expanded, setExpanded] = useState<string>();
  const inEditor =
    active === 'Structure' ||
    ((context.editing || emptyBranch) && (active === 'Relations' || active === 'Rules'));
  const emptyComparison =
    emptyBranch &&
    !context.comparison?.pending &&
    !context.comparison?.error &&
    !context.comparison?.hasCandidate;
  return (
    <Tabs
      className={s.sections}
      value={active}
      onValueChange={(value) => onSelect(value as SchemaSection, 'tab')}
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
              <SchemaComparison
                choice={choice}
                onSelect={setChoice}
                data={context.comparison}
                emptyCandidate={
                  emptyComparison ? (
                    <StartRow icon={FileDiff} title="No candidate to compare">
                      <button type="button" onClick={() => onSelect('Structure')}>
                        Structure
                      </button>
                    </StartRow>
                  ) : undefined
                }
                onRetry={onRetryDraft}
              />
            ) : (
              <p>The comparison is unavailable.</p>
            )
          ) : active === 'Versions' ? (
            context.comparison ? (
              <SchemaVersions
                emptyBranch={emptyBranch}
                onRetry={onRetryDraft}
                data={context.comparison}
                adopted={context.adopted}
                expanded={expanded}
                publication={context.publication}
                onExpand={setExpanded}
                continueHref={context.continueHref}
                editAction={
                  context.editing
                    ? context.invalid && context.invalidArea
                      ? 'Fix ' + context.invalidArea.toLowerCase()
                      : 'Edit structure'
                    : undefined
                }
                onContinue={
                  context.editing
                    ? () =>
                        onSelect(
                          context.invalidArea && context.invalid ? context.invalidArea : 'Structure'
                        )
                    : context.onContinue
                }
                onCompare={(pair) => {
                  setChoice(pair);
                  onSelect('Changes');
                }}
              />
            ) : (
              <p>Version history is unavailable.</p>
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
  ruleField,
  onInspectField,
  onRuleField,
}: SchemaViewContext & { section: 'Relations' | 'Rules' }) {
  if (section === 'Relations')
    return definition ? (
      <SchemaRelations definition={definition} />
    ) : (
      <p>The definition is unavailable.</p>
    );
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
}
