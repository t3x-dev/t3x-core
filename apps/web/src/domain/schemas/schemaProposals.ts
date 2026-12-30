import type {
  AssistantSchemaSettingsInput,
  AssistantSchemaSettingsView,
} from '@t3x-dev/api-client';
import { type ChangeKind, changeCrumbs, changeHeadline } from '@/domain/changes/changePresentation';
import { fieldSummary } from './fieldWords';
import type { SchemaDefinition } from './schemaFieldEditing';
import { ruleSummary } from './schemaRules';

type Settings = AssistantSchemaSettingsInput;

/** One Schema change that a chat proposed, in the shape of the shared change row. */
export interface SchemaProposal {
  card: AssistantSchemaSettingsView;
  path: string;
  kind: ChangeKind;
  crumbs: string[];
  before?: string;
  after?: string;
  state: 'open' | 'waiting' | 'saved' | 'applied' | 'declined';
  /** The proposal that must be decided before this one. */
  waitsFor?: string;
  /** Declining this one also declines the changes that need it. */
  dependents: number;
}

const kinds: Record<string, ChangeKind> = {
  add: 'added',
  edit: 'edited',
  move: 'moved',
  rename: 'renamed',
  remove: 'removed',
};
const join = (...steps: (string | undefined)[]) => steps.filter(Boolean).join('/');
const text = (value: unknown) => (typeof value === 'string' ? value : '');
const inside = (path: string, parent: string) => path === parent || path.startsWith(`${parent}/`);

/** A person's edit of a proposal. An attribute they took out is named, so that it is removed. */
export function editedSettings(value: Settings, name: string, definition: SchemaDefinition) {
  const removed = [
    ...new Set([
      ...(value.unsetAttributes ?? []),
      ...Object.keys(value.definition).filter((key) => !Object.hasOwn(definition, key)),
    ]),
  ].filter((key) => !Object.hasOwn(definition, key));
  return {
    ...value,
    name: value.action.startsWith('add_') ? name : value.name,
    definition,
    ...(value.action.endsWith('_node') ? { required: undefined } : {}),
    unsetAttributes: removed.length ? removed : undefined,
  } as Settings;
}

export const proposalPath = ({ nodePath, name }: Settings) => join(nodePath, name);

/** What a section, field, relation or rule says, in the words its own row uses. */
function words(action: string, definition: SchemaDefinition, required?: boolean) {
  if (action.endsWith('_rule')) return ruleSummary(definition);
  if (action.endsWith('_relation'))
    return [
      `${text(definition.from) || 'Missing'} → ${text(definition.to) || 'Missing'}`,
      definition.acyclic === true ? 'Prevents cycles' : '',
      text(definition.description),
    ]
      .filter(Boolean)
      .join(' · ');
  const kind = action.endsWith('_node') ? 'node' : 'slot';
  return fieldSummary({ kind, definition, required: required ?? definition.required === true });
}

/** The change as it would be applied, so an edited proposal shows its new values. */
export function proposedChange(
  { currentDefinition }: AssistantSchemaSettingsView,
  settings: Settings
): Pick<SchemaProposal, 'kind' | 'crumbs' | 'before' | 'after'> {
  const { action, nodePath, name, newName, targetNodePath, definition, required } = settings;
  const kind = kinds[action.split('_')[0]!]!;
  // A row and its headline name the place where the change ends.
  const crumbs = changeCrumbs(join(targetNodePath ?? nodePath, newName ?? name));
  if (kind === 'renamed') return { kind, crumbs, before: name, after: newName };
  if (kind === 'moved')
    return {
      kind,
      crumbs,
      before: join(nodePath, name),
      after: join(targetNodePath, newName ?? name),
    };
  return {
    kind,
    crumbs,
    before: currentDefinition && words(action, currentDefinition),
    after: kind === 'removed' ? undefined : words(action, definition, required),
  };
}

/** Every change of one proposal, in the order the chat made them. */
export function schemaProposals(record: AssistantSchemaSettingsView | null): SchemaProposal[] {
  if (!record || (record.status === 'cancelled' && !record.cards)) return [];
  const cards = record.cards ?? [record];
  return cards.map((card) => {
    const path = proposalPath(card.settings);
    const parent = cards.find(
      ({ settings, status }) =>
        settings.action === 'add_node' &&
        status !== 'applied' &&
        inside(card.settings.nodePath, proposalPath(settings))
    );
    // The server decides one change at a time. The first one opens the way for the others.
    const first = parent?.settings ?? (record.status === 'applied' ? undefined : record.settings);
    const queued = card.status === 'queued';
    return {
      card,
      path,
      ...proposedChange(card, card.settings),
      state:
        card.status === 'applied'
          ? 'applied'
          : card.status === 'cancelled'
            ? 'declined'
            : card.status === 'generated'
              ? 'saved'
              : queued && first
                ? 'waiting'
                : 'open',
      waitsFor: queued && first ? proposalPath(first) : undefined,
      dependents: cards.filter(
        (other) =>
          other !== card &&
          other.status === 'queued' &&
          (!queued ||
            (card.settings.action === 'add_node' && inside(other.settings.nodePath, path)))
      ).length,
    };
  });
}

export const isUndecided = ({ state }: SchemaProposal) =>
  state === 'open' || state === 'waiting' || state === 'saved';

/** One headline for the whole proposal, in the chat and above its changes. */
export function proposalHeadline(proposals: readonly SchemaProposal[]) {
  const [first, ...others] = proposals;
  if (!first || !others.length) return changeHeadline(proposals);
  const whole =
    first.card.settings.action === 'add_node' &&
    others.every(({ card }) => inside(card.settings.nodePath, first.path));
  if (!whole) return `${proposals.length} schema changes`;
  const fields = others.filter(({ card }) => card.settings.action === 'add_slot').length;
  return `${changeHeadline([first])} with ${fields} ${fields === 1 ? 'field' : 'fields'}`;
}

/** What applying the change does to values that are already in the draft. */
export function proposalEffect({
  action,
  contentMigration = [],
  renameContentMode,
}: Settings): { text: string; paths: string[] } | undefined {
  const paths = contentMigration.flatMap((command) =>
    command.kind === 'remove' ? [command.path] : command.kind === 'move' ? [command.from] : []
  );
  const count = contentMigration.length;
  const values = count === 1 ? '1 value' : `${count} values`;
  if (action === 'remove_slot' || action === 'remove_node')
    return {
      text: count
        ? `This also removes ${values} from the draft.`
        : 'The draft has no values to remove.',
      paths,
    };
  if (action === 'rename_slot' || action === 'rename_node')
    return {
      text: !count
        ? 'The draft has no values under this name.'
        : renameContentMode === 'clear'
          ? `This also clears ${values} in the draft.`
          : `${values} in the draft ${count === 1 ? 'keeps' : 'keep'} the content under the new name.`,
      paths,
    };
  return undefined;
}
