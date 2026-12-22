import type {
  AssistantSchemaSettingsView,
  WorkspaceAuthoringCard,
  WorkspaceCommitChanges,
} from '@t3x-dev/api-client';
import { composeNodeTitle, composePathLabel } from '@/domain/composePresentation';
import { commitCardGroups, commitContentInspection } from './commitCards';
import { composeObjectFieldChanges, isComposeObject } from './composeObjectChanges';

export type CardLabel = { title: string; path: string; text: string };
export type CommitCardHit = CardLabel & {
  beforeSequence?: number;
  source:
    | { kind: 'content'; groupId: string; index: number }
    | { kind: 'schema'; id: string }
    | { kind: 'schema-diff' };
};

export type CommitCardLocation = Pick<CommitCardHit, 'beforeSequence' | 'source'>;

export function commitCardLocation(
  before: unknown,
  value: unknown
): CommitCardLocation | undefined {
  if (
    before !== null &&
    (typeof before !== 'number' || !Number.isSafeInteger(before) || before <= 0)
  )
    return;
  const beforeSequence = before ?? undefined;
  if (!value || typeof value !== 'object' || !('kind' in value)) return;
  if (value.kind === 'schema-diff' && !beforeSequence) return { source: { kind: value.kind } };
  if (
    value.kind === 'schema' &&
    !beforeSequence &&
    'id' in value &&
    typeof value.id === 'string' &&
    value.id
  )
    return { source: { kind: value.kind, id: value.id } };
  if (
    value.kind === 'content' &&
    'groupId' in value &&
    typeof value.groupId === 'string' &&
    value.groupId &&
    'index' in value &&
    typeof value.index === 'number' &&
    Number.isSafeInteger(value.index) &&
    value.index >= 0
  )
    return {
      beforeSequence,
      source: { kind: value.kind, groupId: value.groupId, index: value.index },
    };
}

function valueText(value: unknown): string {
  if (value === undefined) return '';
  if (Array.isArray(value)) return value.map(valueText).join(' · ');
  if (value !== null && typeof value === 'object')
    return Object.entries(value)
      .map(([key, item]) => `${key}: ${valueText(item)}`)
      .join(' · ');
  return String(value);
}

function delta(before: unknown, after: unknown) {
  return [before, after]
    .filter((value) => value !== undefined)
    .map(valueText)
    .join(' → ');
}

export function contentCardLabel({
  path,
  nodeId,
  before,
  after,
}: WorkspaceAuthoringCard): CardLabel {
  // Children have their own cards. Searching a child should not match its entire ancestry.
  const changes = composeObjectFieldChanges(before, after);
  return {
    title: composeNodeTitle(after) ?? composeNodeTitle(before) ?? composePathLabel(path, nodeId),
    path,
    text: changes.length
      ? changes.map((field) => `${field.key}: ${delta(field.before, field.after)}`).join(' · ')
      : delta(
          isComposeObject(before) ? before.key : before,
          isComposeObject(after) ? after.key : after
        ),
  };
}

export function schemaCardLabel({ settings }: AssistantSchemaSettingsView): CardLabel {
  const name = settings.newName ?? settings.name;
  return {
    title: `${settings.action.replaceAll('_', ' ')} · ${name}`,
    path: [settings.targetNodePath ?? settings.nodePath, name].filter(Boolean).join('/'),
    text: valueText(settings),
  };
}

// Keep only searchable text and a page locator, never a collection of Commit snapshots.
export function commitCardHits(
  data: WorkspaceCommitChanges,
  beforeSequence?: number
): CommitCardHit[] {
  const hits: CommitCardHit[] = [];
  for (const group of commitCardGroups(data)) {
    group.cards.forEach((card, index) => {
      hits.push({
        ...contentCardLabel(card),
        beforeSequence,
        source: { kind: 'content', groupId: group.id, index },
      });
    });
  }
  if (beforeSequence === undefined) {
    for (const record of data.schemaCards) {
      hits.push({ ...schemaCardLabel(record), source: { kind: 'schema', id: record.settingsId } });
    }
    if (data.schemaReview?.changes.length) {
      hits.push({
        title: 'Schema differences',
        path: 'Schema',
        text: data.schemaReview.changes
          .map(({ kind, path, summary }) => `${kind} ${path} · ${summary}`)
          .join(' · '),
        source: { kind: 'schema-diff' },
      });
    }
  }
  return hits;
}

export function inspectCommitHit(data: WorkspaceCommitChanges, { source }: CommitCardLocation) {
  const commitDigest = data.commitDigest;
  if (source.kind === 'content') {
    const group = commitCardGroups(data).find((item) => item.id === source.groupId);
    return group?.cards[source.index] ? commitContentInspection(data, group, source.index) : null;
  }
  if (source.kind === 'schema') {
    const record = data.schemaCards.find((item) => item.settingsId === source.id);
    return record ? { kind: 'schema' as const, id: record.settingsId, commitDigest, record } : null;
  }
  return data.schemaReview
    ? { kind: 'schema-diff' as const, id: 'schema-diff', commitDigest, review: data.schemaReview }
    : null;
}

export function matchesCard(card: CardLabel, terms: string[]) {
  const text = [card.title, card.path, card.text].join(' ').toLowerCase();
  return terms.every((term) => text.includes(term));
}
