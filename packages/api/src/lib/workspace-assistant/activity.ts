import { isDeepStrictEqual } from 'node:util';
import {
  actionById,
  type DraftActionLedger,
  type DraftActionRecord,
  type DraftDocument,
  replayRevisionWindow,
} from '@t3x-dev/application';
import { generationOperationPaths, generationValueAtPath } from '@t3x-dev/core';
import { proposalTurnUri } from '../proposal-generation';
import type { ProposalGenerationReviewProjection } from '../proposal-generation-projection';
import type { AssistantFieldChange, AssistantTurn, PreparedAssistantContext } from './contracts';

type ActivityContext = Pick<PreparedAssistantContext, 'input' | 'ledger' | 'current'>;

/** A lineage record can own an entire collection. Keep the exact YOps path separate. */
export function selectedField({ input, ledger, current }: ActivityContext) {
  const { selectedActionId, selectedNodeId: nodeId, selectedPath: path } = input;
  if (path === undefined) return;
  const owner =
    nodeId && ledger.lineage.find((entry) => entry.nodeId === nodeId && entry.toRevision === null);
  const stale =
    (selectedActionId && !actionById(ledger, selectedActionId)) ||
    (nodeId && (!owner || (path !== owner.path && !path.startsWith(owner.path + '/'))));
  const value = stale ? undefined : generationValueAtPath(current, path);
  return value === undefined
    ? { nodeId, path, state: 'unavailable' as const }
    : { nodeId, path, state: 'present' as const, current: value };
}

export function selectedScalarPath(field: ReturnType<typeof selectedField>) {
  return field?.state === 'present' && (field.current === null || typeof field.current !== 'object')
    ? field.path
    : undefined;
}

/** Join a user turn only through its immutable, project- and conversation-scoped source URI. */
export function actionsByTurn({ input, ledger }: ActivityContext, hashes: string[]) {
  const byTurn = new Map<string, string[]>();
  const { projectId, conversationId } = input;
  if (!conversationId) return byTurn;
  const known = new Map(
    hashes.map((hash) => [proposalTurnUri(projectId, conversationId, hash), hash])
  );
  for (const action of ledger.actions) {
    for (const source of action.generation?.preparation.context.sources ?? []) {
      const hash = known.get(source.uri);
      if (hash) byTurn.set(hash, [...(byTurn.get(hash) ?? []), action.actionId]);
    }
  }
  return byTurn;
}

export const RECENT_ACTIONS = 5;

export function actionFields(
  { ledger, current }: Pick<ActivityContext, 'ledger' | 'current'>,
  action: DraftActionRecord,
  revisions: ReadonlyMap<number, DraftDocument> = replayRevisionWindow(
    ledger,
    action.beforeRevision,
    action.afterRevision
  )
): AssistantFieldChange[] {
  const before = revisions.get(action.beforeRevision)!;
  const after = revisions.get(action.afterRevision)!;
  return [...new Set(action.operations.flatMap(generationOperationPaths))].map((path) => {
    const previous = generationValueAtPath(before, path);
    const saved = generationValueAtPath(after, path);
    const live = generationValueAtPath(current, path);
    return {
      path,
      before: previous,
      after: saved,
      current: live,
      changedSince: !isDeepStrictEqual(live, saved),
    };
  });
}

/** Share neighboring revisions only while projecting the bounded activity window. */
export function currentActivity(ledger: DraftActionLedger) {
  const actions = ledger.actions.slice(-RECENT_ACTIONS);
  const revisions = replayRevisionWindow(ledger, actions[0]?.beforeRevision ?? 0);
  const current = revisions.get(ledger.compositionRevision)!;
  const recentFields = new Map(
    actions.map(
      (action) => [action.actionId, actionFields({ ledger, current }, action, revisions)] as const
    )
  );
  return { current, recentFields };
}

/** A proposed return to an old value must not silently discard a later edit. */
export function restoresSupersededValue(
  history: Iterable<AssistantFieldChange[]>,
  groups: ProposalGenerationReviewProjection['groups']
) {
  const changes = new Map(
    groups
      .flatMap((group) => group.values)
      .filter((value) => value.changed)
      .map(
        (value) =>
          [
            value.path,
            value.after.availability === 'available' ? value.after.value : undefined,
          ] as const
      )
  );
  for (const fields of history) {
    for (const field of fields) {
      if (!field.changedSince || isDeepStrictEqual(field.before, field.after)) continue;
      // A generated set/unset on a parent can revert the field just as
      // effectively as an operation naming the field itself.
      for (const [path, value] of changes) {
        const prefix = path === '$' ? '' : path + '/';
        if (field.path !== path && !field.path.startsWith(prefix)) continue;
        const proposed =
          field.path === path || value === undefined
            ? value
            : generationValueAtPath(value, field.path.slice(prefix.length));
        // Both ends of a historical change can now be stale. A parent
        // replacement that leaves this field untouched is still safe.
        if (
          !isDeepStrictEqual(proposed, field.current) &&
          (isDeepStrictEqual(proposed, field.before) || isDeepStrictEqual(proposed, field.after))
        )
          return true;
      }
    }
  }
  return false;
}

/**
 * The user turn of this request, and the earlier ones it completes: the request that made the
 * assistant ask, back through every question in a row. Any other earlier turn stays out.
 */
export function requestTurnHashes(
  turns: readonly AssistantTurn[] | undefined,
  userTurnHash: string | undefined
): string[] {
  if (!userTurnHash) return [];
  if (!turns) return [userTurnHash];
  const hashes = [userTurnHash];
  let at = turns.findIndex((turn) => turn.hash === userTurnHash);
  while (at >= 2 && turns[at - 1]!.asked && turns[at - 2]!.role === 'user') {
    at -= 2;
    hashes.push(turns[at]!.hash);
  }
  return hashes;
}
