import { type DraftActionLedger, withActionGenerations } from '@t3x-dev/application';
import { readRequestNote, requestNoteReferences } from '@t3x-dev/core';
import {
  type AnyDB,
  findEditNotes,
  findProposalsNaming,
  findRequestNotes,
  getVerifiedTransitionCommitGraph,
  lockDraftsNaming,
  reduceProposalFacts,
  removeRequestNote,
  replaceCandidateProposal,
  saveReducedDraft,
} from '@t3x-dev/storage';
import { canonicalizeProtocolValue, type ProtocolValue } from '@t3x-dev/transition';
import { readCommittedLedger } from './commit-changes';
import { sameWords } from './request-notes';

export interface WordsRemover {
  actorId: string;
  /** The owner can remove any words. Another person only the ones they wrote. */
  owner: boolean;
}

const CLAIMS = new Set(['stated', 'inferred', 'authored']);

/** Take every quote and every claim that repeats the person out of saved generation facts. */
function withoutWords<T>(value: T): T {
  if (Array.isArray(value)) {
    const left = value.map(withoutWords);
    // Two quotes from one message are the same reference once the words are gone.
    return left.filter(
      (item, index) =>
        item === null ||
        typeof item !== 'object' ||
        !('locator' in item) ||
        left.findIndex((other) => JSON.stringify(other) === JSON.stringify(item)) === index
    ) as T;
  }
  if (value === null || typeof value !== 'object') return value;
  const record = value as Record<string, unknown>;
  if (record.scheme === 't3x.text-quote/v1') return { scheme: 'json-pointer', value: '' } as T;
  if (CLAIMS.has(record.mode as string) && typeof record.value === 'string' && record.evidence)
    return { mode: 'unspecified' } as T;
  return Object.fromEntries(
    Object.entries(record).map(([key, part]) => [key, withoutWords(part)])
  ) as T;
}

const reduced = (value: unknown) =>
  canonicalizeProtocolValue(JSON.parse(JSON.stringify(value)) as ProtocolValue);

/** A chat edit: its proposal, and every saved ledger that holds the edit. */
async function removeGeneration(tx: AnyDB, projectId: string, transitionId: string) {
  const without = (ledger: DraftActionLedger) =>
    withActionGenerations(ledger, ({ generation }) =>
      generation?.transitionId === transitionId
        ? { ...withoutWords(generation), transitionId }
        : generation
    );
  for (const saved of await findProposalsNaming(tx, projectId, transitionId)) {
    const facts = saved.preparation && JSON.parse(saved.preparation);
    if (saved.transitionId === transitionId) {
      const request = withoutWords(JSON.parse(saved.request));
      await reduceProposalFacts(tx, transitionId, {
        request: reduced('instruction' in request ? { ...request, instruction: '' } : request),
        ...(facts ? { preparation: reduced(withoutWords(facts)) } : {}),
      });
      await replaceCandidateProposal(tx, transitionId, withoutWords);
    } else if (facts?.ledger)
      await reduceProposalFacts(tx, saved.transitionId, {
        preparation: reduced({ ...facts, ledger: without(facts.ledger) }),
      });
  }
  for (const { draftId, state } of await lockDraftsNaming(tx, projectId, transitionId)) {
    const earlier = state.authoringReconciliations as { ledger: DraftActionLedger }[] | undefined;
    await saveReducedDraft(tx, draftId, {
      ...state,
      ...(state.authoringLedger
        ? { authoringLedger: without(state.authoringLedger as DraftActionLedger) }
        : {}),
      ...(earlier
        ? {
            authoringReconciliations: earlier.map((entry) => ({
              ...entry,
              ledger: without(entry.ledger),
            })),
          }
        : {}),
    });
  }
}

/**
 * Remove the words behind one committed edit for good. The commit names only their digest, so it
 * stays valid, and T3X keeps who removed them and when.
 */
export async function removeCommittedWords(
  db: AnyDB,
  input: { projectId: string; commit: string; actionId: string },
  remover: WordsRemover
): Promise<'removed' | 'not_found' | 'forbidden'> {
  const { projectId, actionId } = input;
  return db.transaction(async (tx) => {
    const graph = await getVerifiedTransitionCommitGraph(tx, projectId, input.commit);
    const ledger = graph && (await readCommittedLedger(tx, projectId, input.commit));
    const action = ledger?.actions.find((item) => item.actionId === actionId);
    const reference =
      graph && requestNoteReferences(graph.proposal).find(({ edit }) => edit === action?.sequence);
    if (!action || !reference) return 'not_found';
    const [saved] = await findRequestNotes(tx, projectId, [reference.digest]);
    if (!saved) return 'not_found';
    if (saved.note === null) return 'removed';
    const note = readRequestNote(saved.note, saved.digest);
    if (!canRemoveWords(action, remover)) return 'forbidden';
    for (const copy of await findEditNotes(tx, projectId, actionId)) {
      const other = copy.note && readRequestNote(copy.note, copy.digest);
      // An app chooses its own ids, so the same id can be another edit elsewhere.
      if (copy.digest === reference.digest || (note && other && sameWords(note, other)))
        await removeRequestNote(
          tx,
          { projectId, workspaceId: copy.workspaceId, actionId },
          remover.actorId
        );
    }
    if (action.generation) await removeGeneration(tx, projectId, action.generation.transitionId);
    return 'removed';
  });
}

/** The person an app or the assistant acted for wrote the words. */
export function canRemoveWords(
  { actor }: DraftActionLedger['actions'][number],
  { actorId, owner }: WordsRemover
): boolean {
  return owner || (actor.delegator ?? actor).id === actorId;
}
