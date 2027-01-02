import type {
  MergeSchemaResolution,
  MergeWorkspaceDecision,
  WorkspaceMove,
} from '@t3x-dev/api-client';
import type { TreeNode } from '@t3x-dev/core';
import {
  chooseMerge,
  type ItemField,
  type MergeChange,
  type MergeChoices,
} from '@t3x-dev/core/merge-choices';

export type { MergeChoice, MergeChoices } from '@t3x-dev/core/merge-choices';

export interface ApiPullRequestMergeReviewSlot {
  key: string;
  base?: unknown;
  source?: unknown;
  target?: unknown;
  merged?: unknown;
  conflict: boolean;
}

export interface ApiPullRequestMergeReviewNode {
  path: string;
  status: 'conflict' | 'auto' | 'source_only' | 'target_only';
  presence: { base: boolean; source: boolean; target: boolean };
  slots: ApiPullRequestMergeReviewSlot[];
  /** The field that names the items of a list, by the pointer of that list. */
  item_fields?: Record<string, string>;
}

export interface MergeRelationEndpoint {
  path: string;
  project_id: string | null;
  status: 'local' | 'verified' | 'unverified';
}

export interface ApiPullRequestMergeReview {
  relations?: Array<{
    origin: 'source' | 'target' | 'both';
    type: string;
    from: MergeRelationEndpoint;
    to: MergeRelationEndpoint;
  }>;
  schema_merge?: {
    schema_hash: string;
    root_key: string;
    changes: Array<{ kind: 'ADD' | 'CHANGE' | 'REMOVE'; path: string; summary: string }>;
    conflicts?: Array<{ path: string; base?: unknown; source?: unknown; target?: unknown }>;
    unresolved?: string[];
    definition_error?: string | null;
    before?: unknown;
    after?: unknown;
    issues?: Array<{
      path: string;
      message: string;
      /** The place in names, such as the date of a day. */
      names: string[];
      /** Ids of the changes on both branches that the rule reads. */
      changes: string[];
      rule_from?: 'source' | 'target';
    }>;
  };
  draft_id: string;
  decision_revision: number;
  decisions: MergeWorkspaceDecision | null;
  /** Everything a person can take or leave, down to one field or one list item. */
  changes: MergeChange[];
  /** What the source branch moved or renamed. An older server does not say. */
  moves?: WorkspaceMove[];
  /** The saved choices. `null` when nobody chose yet, or when sections were decided as a whole. */
  choices: MergeChoices | null;
  source_commit_id: string;
  target_commit_id: string;
  merge_base_commit_id: string | null;
  nodes: ApiPullRequestMergeReviewNode[];
}

/** What a review saves: `source` approves a change and `target` keeps the target branch. */
export interface MergeChoiceDecision {
  choices: MergeChoices;
  schemaResolution?: MergeSchemaResolution;
  keepRelationsFromSource: boolean;
  keepRelationsFromTarget: boolean;
}

const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);

export function changedSlots(node: ApiPullRequestMergeReviewNode): ApiPullRequestMergeReviewSlot[] {
  return node.slots.filter(
    (slot) => slot.conflict || !same(slot.base, slot.source) || !same(slot.base, slot.target)
  );
}

/** The steps of a JSON pointer. */
export const pointerSteps = (pointer: string) =>
  pointer
    .split('/')
    .slice(1)
    .map((step) => step.replaceAll('~1', '/').replaceAll('~0', '~'));

/** Text typed for a value that is not text is read as JSON when it parses, otherwise kept as text. */
export function parseCustomValue(
  text: string,
  { base, source, target }: Pick<MergeChange, 'base' | 'source' | 'target'>
): unknown {
  const samples = [base, source, target].filter((value) => value !== undefined);
  if (samples.every((value) => typeof value === 'string')) return text;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export function formatSlotValue(value: unknown): string {
  if (value === undefined) return '';
  if (typeof value === 'string') return value;
  return JSON.stringify(value);
}

const valueAt = (value: unknown, steps: string[]): unknown =>
  steps.reduce<unknown>(
    (at, step) =>
      at !== null && typeof at === 'object' && Object.hasOwn(at, step)
        ? (at as Record<string, unknown>)[step]
        : undefined,
    value
  );

/**
 * The saved choices. A review that was decided per section is read as choices. So is a choice about
 * a whole list that is now merged item by item.
 */
export function savedChoices(
  review: Pick<ApiPullRequestMergeReview, 'changes' | 'choices' | 'decisions'>
): MergeChoices {
  const { choices, decisions } = review;
  const ids = new Set(review.changes.map(({ id }) => id));
  const known = Object.entries(choices ?? {}).filter(([id]) => ids.has(id));
  if (!decisions || (choices && known.length === Object.keys(choices).length))
    return Object.fromEntries(known);
  const kept = new Set(decisions.keepFromSource);
  const read = Object.fromEntries(
    review.changes.flatMap((change): Array<[string, MergeChoices[string]]> => {
      if (!change.conflict) {
        const leftOut = !change.path && change.kind === 'added' && change.from === 'source';
        return leftOut && !kept.has(change.node) ? [[change.id, 'target']] : [];
      }
      const resolution = decisions.conflictResolutions[change.node];
      if (!resolution || resolution === 'both') return [];
      if (typeof resolution === 'string') return [[change.id, resolution]];
      const value = valueAt(resolution.edit.slots, pointerSteps(change.path));
      if (same(value, change.source)) return [[change.id, 'source']];
      if (same(value, change.target)) return [[change.id, 'target']];
      return value === undefined ? [] : [[change.id, { value } as MergeChoices[string]]];
    })
  );
  return { ...read, ...Object.fromEntries(known) };
}

export function mergeDecision(
  review: Pick<ApiPullRequestMergeReview, 'decisions' | 'schema_merge'>,
  choices: MergeChoices,
  schemaResolution: MergeSchemaResolution
): MergeChoiceDecision {
  return {
    choices,
    keepRelationsFromSource: review.decisions?.keepRelationsFromSource ?? true,
    keepRelationsFromTarget: review.decisions?.keepRelationsFromTarget ?? true,
    ...(review.schema_merge ? { schemaResolution } : {}),
  };
}

/** Both branches changed these, and nobody chose yet. */
export const openConflicts = (
  review: Pick<ApiPullRequestMergeReview, 'changes'>,
  choices: MergeChoices
) => review.changes.filter(({ id, conflict }) => conflict && choices[id] === undefined);

/** Give every conflict that is still open the same answer. Earlier choices stay. */
export const chooseSideForRemaining = (
  review: Pick<ApiPullRequestMergeReview, 'changes'>,
  choices: MergeChoices,
  side: 'target' | 'source'
): MergeChoices => ({
  ...choices,
  ...Object.fromEntries(openConflicts(review, choices).map(({ id }) => [id, side])),
});

/** One version of the sections in a review. A section that is not listed is the same everywhere. */
export function contentOf(
  nodes: ApiPullRequestMergeReviewNode[],
  side: 'base' | 'source' | 'target'
) {
  const listed = new Map(nodes.map((node) => [node.path, node]));
  const trees: TreeNode[] = [];
  const sections = new Map<string, TreeNode | undefined>();
  const add = (path: string): TreeNode | undefined => {
    if (sections.has(path)) return sections.get(path);
    const node = listed.get(path);
    const end = path.lastIndexOf('/');
    const siblings = end < 0 ? trees : add(path.slice(0, end))?.children;
    const section =
      siblings && (node?.presence[side] ?? true)
        ? {
            key: path.slice(end + 1),
            slots: Object.fromEntries(
              (node?.slots ?? []).flatMap((slot) =>
                slot[side] === undefined ? [] : [[slot.key, slot[side]]]
              )
            ) as TreeNode['slots'],
            children: [],
          }
        : undefined;
    if (section) siblings!.push(section);
    sections.set(path, section);
    return section;
  };
  for (const { path } of nodes) add(path);
  return { trees, relations: [] };
}

/** The names of list items, as the server read them from the schema. */
export function itemFieldIn(nodes: ApiPullRequestMergeReviewNode[]): ItemField {
  const fields = new Map(nodes.map((node) => [node.path, node.item_fields]));
  return (node, path) => fields.get(node)?.[path];
}

/** The fields of each section after the merge, built by the merge engine itself. */
export function previewMerge(
  { nodes, changes }: Pick<ApiPullRequestMergeReview, 'nodes' | 'changes'>,
  choices: MergeChoices
): Map<string, TreeNode['slots']> {
  const { trees } = chooseMerge(
    contentOf(nodes, 'base'),
    contentOf(nodes, 'source'),
    contentOf(nodes, 'target'),
    Object.fromEntries(
      changes.flatMap(({ id }) => (choices[id] === undefined ? [] : [[id, choices[id]]]))
    ),
    itemFieldIn(nodes)
  );
  const result = new Map<string, TreeNode['slots']>();
  const visit = (sections: TreeNode[], parent: string) => {
    for (const { key, slots, children } of sections) {
      result.set(parent + key, slots);
      visit(children, `${parent}${key}/`);
    }
  };
  visit(trees, '');
  return result;
}
