import type { MergeWorkspaceDecision } from '@t3x-dev/api-client';
import type { MergeDecision, MergeResolution } from '@t3x-dev/core';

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
    issues?: Array<{ path: string; message: string }>;
  };
  draft_id: string;
  decision_revision: number;
  decisions: MergeWorkspaceDecision | null;
  source_commit_id: string;
  target_commit_id: string;
  merge_base_commit_id: string | null;
  nodes: ApiPullRequestMergeReviewNode[];
}

export function summarizeMergeReview(review: Pick<ApiPullRequestMergeReview, 'nodes'>) {
  return {
    nodes: review.nodes.length,
    fields: review.nodes.reduce((count, node) => count + changedSlots(node).length, 0),
    added: review.nodes.filter((node) => node.status === 'source_only').length,
    autoMerged: review.nodes.filter(
      (node) => node.status === 'auto' || node.status === 'target_only'
    ).length,
    conflicts: review.nodes.filter((node) => node.status === 'conflict').length,
  };
}

/** `target` keeps the base branch value, `source` takes the PR branch value. */
export type MergeSlotChoice =
  | { kind: 'target' }
  | { kind: 'source' }
  | { kind: 'custom'; text: string };

export interface MergeNodeChoice {
  /** Whole-node choice, used when one side deleted the node or only the PR branch has it. */
  node?: 'target' | 'source';
  slots: Record<string, MergeSlotChoice>;
}

export type MergeChoices = Record<string, MergeNodeChoice>;

export interface MergeReviewDecision {
  decision: MergeDecision;
  unresolved: string[];
}

const stable = (value: unknown) => JSON.stringify(value);

/** One side deleted the node while the other edited it; only a whole-node choice applies. */
export function isPresenceConflict(node: ApiPullRequestMergeReviewNode): boolean {
  return node.status === 'conflict' && (!node.presence.source || !node.presence.target);
}

export function changedSlots(node: ApiPullRequestMergeReviewNode): ApiPullRequestMergeReviewSlot[] {
  return node.slots.filter(
    (slot) =>
      slot.conflict ||
      stable(slot.base) !== stable(slot.source) ||
      stable(slot.base) !== stable(slot.target)
  );
}

export function conflictSlots(node: ApiPullRequestMergeReviewNode) {
  return node.slots.filter((slot) => slot.conflict);
}

export function isNodeResolved(
  node: ApiPullRequestMergeReviewNode,
  choice: MergeNodeChoice | undefined
): boolean {
  if (node.status !== 'conflict') return true;
  if (isPresenceConflict(node)) return choice?.node !== undefined;
  return conflictSlots(node).every((slot) => choice?.slots[slot.key] !== undefined);
}

/** Text typed for a non-string slot is read as JSON when it parses, otherwise kept as text. */
export function parseCustomValue(text: string, slot: ApiPullRequestMergeReviewSlot): unknown {
  const samples = [slot.base, slot.source, slot.target].filter((value) => value !== undefined);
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

/** The value a slot takes after a choice; `undefined` means the slot is removed. */
export function chosenSlotValue(
  slot: ApiPullRequestMergeReviewSlot,
  choice: MergeSlotChoice | undefined
): { resolved: boolean; value: unknown } {
  if (!slot.conflict) return { resolved: true, value: slot.merged };
  if (!choice) return { resolved: false, value: undefined };
  if (choice.kind === 'source') return { resolved: true, value: slot.source };
  if (choice.kind === 'target') return { resolved: true, value: slot.target };
  return { resolved: true, value: parseCustomValue(choice.text, slot) };
}

function nodeResolution(
  node: ApiPullRequestMergeReviewNode,
  choice: MergeNodeChoice
): MergeResolution {
  if (isPresenceConflict(node)) return choice.node!;
  return resolveMergeFields(node.path, node.slots, choice.slots);
}

/** Apply choices only to conflicts. Missing merged values represent deletions. */
export function resolveMergeFields(
  path: string,
  fields: ApiPullRequestMergeReviewSlot[],
  choices: MergeNodeChoice['slots']
): MergeResolution {
  const slots = Object.fromEntries(
    fields.flatMap((slot) => {
      const { resolved, value } = chosenSlotValue(slot, choices[slot.key]);
      if (!resolved) throw new Error('Choose a value for ' + slot.key);
      return value === undefined ? [] : [[slot.key, value] as const];
    })
  );
  // Child nodes are resolved independently by path.
  return { edit: { key: path.split('/').at(-1)!, slots: slots as never, children: [] } };
}

/** The topmost new item around a path. It is approved or left out as one. */
export function newItemPath(
  review: Pick<ApiPullRequestMergeReview, 'nodes'>,
  path: string
): string | undefined {
  const added = new Set(
    review.nodes.filter((node) => node.status === 'source_only').map((node) => node.path)
  );
  const parts = path.split('/');
  return parts.map((_, index) => parts.slice(0, index + 1).join('/')).find((at) => added.has(at));
}

/** Only the PR branch has this item, and a person left it, or the item around it, out. */
export function isLeftOut(path: string, choices: MergeChoices): boolean {
  const parts = path.split('/');
  return parts.some((_, index) => choices[parts.slice(0, index + 1).join('/')]?.node === 'target');
}

/** Approve one change (`source`) or keep what the target branch has (`target`). */
export function decideChange(
  review: Pick<ApiPullRequestMergeReview, 'nodes'>,
  choices: MergeChoices,
  { path, field }: { path: string; field?: string },
  side: 'source' | 'target'
): MergeChoices {
  const node = review.nodes.find((item) => item.path === path);
  if (!node || (node.status !== 'conflict' && node.status !== 'source_only')) return choices;
  const current = choices[path] ?? { slots: {} };
  if (node.status === 'source_only' || isPresenceConflict(node))
    return { ...choices, [path]: { ...current, node: side } };
  if (!node.slots.some((slot) => slot.key === field && slot.conflict)) return choices;
  return {
    ...choices,
    [path]: { ...current, slots: { ...current.slots, [field!]: { kind: side } } },
  };
}

export function buildMergeReviewDecision(
  review: Pick<ApiPullRequestMergeReview, 'nodes'> &
    Partial<Pick<ApiPullRequestMergeReview, 'decisions'>>,
  choices: MergeChoices
): MergeReviewDecision {
  const conflictResolutions: Record<string, MergeResolution> = {};
  const unresolved: string[] = [];
  for (const node of review.nodes) {
    if (node.status !== 'conflict') continue;
    const choice = choices[node.path];
    if (choice && isNodeResolved(node, choice)) {
      conflictResolutions[node.path] = nodeResolution(node, choice);
    } else {
      unresolved.push(node.path);
    }
  }
  return {
    decision: {
      conflictResolutions,
      keepFromSource: review.nodes
        .filter((node) => node.status === 'source_only' && !isLeftOut(node.path, choices))
        .map((node) => node.path),
      keepFromTarget: review.nodes
        .filter((node) => node.status === 'target_only')
        .map((node) => node.path),
      keepRelationsFromSource: review.decisions?.keepRelationsFromSource ?? true,
      keepRelationsFromTarget: review.decisions?.keepRelationsFromTarget ?? true,
    },
    unresolved,
  };
}

/** Rebuild editable choices from a decision saved on the merge draft. */
export function choicesFromDecision(
  review: Pick<ApiPullRequestMergeReview, 'nodes'>,
  decision: MergeDecision | null
): MergeChoices {
  const choices: MergeChoices = {};
  if (!decision) return choices;
  const kept = new Set(decision.keepFromSource);
  for (const node of review.nodes) {
    if (node.status === 'source_only') {
      if (!kept.has(node.path) && !isLeftOut(node.path, choices))
        choices[node.path] = { node: 'target', slots: {} };
      continue;
    }
    const resolution = decision.conflictResolutions[node.path];
    if (node.status !== 'conflict' || !resolution || resolution === 'both') continue;
    if (resolution === 'source' || resolution === 'target') {
      choices[node.path] = {
        ...(isPresenceConflict(node) ? { node: resolution } : {}),
        slots: Object.fromEntries(
          conflictSlots(node).map((slot) => [slot.key, { kind: resolution }])
        ),
      };
      continue;
    }
    const edited = resolution.edit.slots as Record<string, unknown>;
    choices[node.path] = {
      slots: Object.fromEntries(
        conflictSlots(node).map((slot): [string, MergeSlotChoice] => {
          const value = edited[slot.key];
          if (stable(value) === stable(slot.source)) return [slot.key, { kind: 'source' }];
          if (stable(value) === stable(slot.target)) return [slot.key, { kind: 'target' }];
          return [slot.key, { kind: 'custom', text: formatSlotValue(value) }];
        })
      ),
    };
  }
  return choices;
}

/** Apply one side to every conflict that is still open, leaving earlier choices intact. */
export function chooseSideForRemaining(
  review: Pick<ApiPullRequestMergeReview, 'nodes'>,
  choices: MergeChoices,
  side: 'target' | 'source'
): MergeChoices {
  const next: MergeChoices = { ...choices };
  for (const node of review.nodes) {
    if (node.status !== 'conflict') continue;
    const current = next[node.path] ?? { slots: {} };
    if (isPresenceConflict(node)) {
      next[node.path] = { ...current, node: current.node ?? side };
      continue;
    }
    const slots = { ...current.slots };
    for (const slot of conflictSlots(node)) slots[slot.key] ??= { kind: side };
    next[node.path] = { ...current, slots };
  }
  return next;
}
