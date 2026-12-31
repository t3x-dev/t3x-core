import type {
  AssistantSchemaSettingsView,
  WorkspaceSchemaDefinitionSnapshot,
} from '@t3x-dev/api-client';
import { findValueOrigin } from '@t3x-dev/core/value-origin';
import type { ChangeOrigin } from '@/domain/project/changeOrigin';
import type { ApiCommit } from '@/types/api';
import { rowRule } from './fieldWords';
import { schemaFieldRows } from './schemaFieldEditing';

/** A commit and the rule of every section and field in its schema, when T3X recorded them. */
export type RuledCommit = ApiCommit & { rules?: ReadonlyMap<string, string> };

export function recordedRules(
  schema: WorkspaceSchemaDefinitionSnapshot | null | undefined
): RuledCommit['rules'] {
  if (schema?.status === 'unbound') return new Map();
  if (schema?.status !== 'bound' || !schema.definition) return undefined;
  return new Map(schemaFieldRows(schema.definition).map((row) => [row.semanticPath, rowRule(row)]));
}

class NoRecord extends Error {}

/** The commit that gave a section or field the rule it has now. */
export async function findRuleOrigin(
  head: RuledCommit,
  path: string,
  read: (hash: string) => Promise<RuledCommit>
): Promise<ChangeOrigin> {
  // A relation or a shared rule has no row of its own.
  if (head.rules && !head.rules.has(path)) return { kind: 'older', value: undefined };
  try {
    return await findValueOrigin(
      head,
      { node: path, steps: [] },
      {
        read,
        valueAt: ({ rules }) => {
          // Without a record, nobody can say which commit set the rule.
          if (!rules) throw new NoRecord();
          return rules.get(path);
        },
      }
    );
  } catch (error) {
    if (error instanceof NoRecord) return { kind: 'older', value: undefined };
    throw error;
  }
}

/** The proposal from a chat that a person accepted for this rule, with the reason the AI gave. */
export function ruleProposal(
  cards: readonly AssistantSchemaSettingsView[] | undefined,
  path: string
) {
  return cards
    ?.flatMap((card) => card.cards ?? [card])
    .findLast(({ settings }) => {
      const { action, nodePath, targetNodePath, name, newName } = settings;
      return (
        /_(node|slot)$/.test(action) &&
        !action.startsWith('remove') &&
        [targetNodePath ?? nodePath, newName ?? name].filter(Boolean).join('/') === path
      );
    });
}
