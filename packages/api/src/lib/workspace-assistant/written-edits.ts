import {
  type DraftDocument,
  DraftPlacementError,
  type DraftYOp,
  placeDraftOperations,
} from '@t3x-dev/application';
import { applyNativeYOps, type NativeYValue } from '@t3x-dev/core';
import type { ProtocolValue } from '@t3x-dev/transition';
import { z } from 'zod';
import {
  type ContentProposalGenerationModel,
  locateQuote,
  ProposalGenerationDraftError,
  type ProposalGenerationModelInput,
  prepareWorkspaceProposal,
} from '../proposal-generation';
import { hasDeterministicSourceSupport } from '../proposal-generation-posture-provider';
import { AssistantInputError } from './mistakes';

export const writtenEdits = z
  .array(
    z.strictObject({
      operations: z
        .array(z.record(z.string(), z.unknown()))
        .min(1)
        .max(50)
        .describe(
          'The steps in order. A place is the path that you read with "/" in front, such as /trip/days/[id=3]/city. {"set":place,"to":value} changes what is there. {"add":value,"in":place,"name":field} puts in a field that is not there yet. {"add":value,"in":place} adds to the end of a list, or beside an item with "before" or "after": a place. A new item has the form of the items beside it: only in a "children" list is that {"key","slots","children":[]}. {"remove":place} takes something out. {"rename":place,"to":name} and {"move":place,"in":place} keep the value, and move with only "before" or "after" changes the order. Never remove something and add it again elsewhere. Change only the part that differs, never set a whole list or mapping again.'
        ),
      quotes: z
        .array(z.string().trim().min(1).max(4000))
        .max(10)
        .default([])
        .describe(
          'The words that this edit rests on, copied character for character from the user message, a file page, a web page or a comment. Leave empty only when you wrote the value yourself.'
        ),
      reason: z
        .string()
        .trim()
        .min(1)
        .max(1000)
        .describe(
          'One or two short sentences in the user’s language: what the quoted words say and how the value follows from them. No paths or ids.'
        ),
    })
  )
  .min(1)
  .max(20)
  .describe(
    'The exact edit, one entry for each change that stands alone. T3X checks paths, Schema and quotes before it shows anything, and returns what to correct.'
  );
export type WrittenEdits = z.infer<typeof writtenEdits>;

/** Edits that the assistant wrote itself. They pass the same checks as a generated proposal. */
export function writtenProposal(
  edits: WrittenEdits,
  userTurnHash: string | undefined,
  author: Pick<ContentProposalGenerationModel, 'provider' | 'model'>
): ContentProposalGenerationModel {
  return {
    provider: author.provider,
    model: author.model,
    write(generation) {
      const draft = writeDraft(edits, userTurnHash, generation);
      const { authoring, sources, yschema, schemaLayout } = generation;
      if (authoring) {
        const trial = prepareWorkspaceProposal(draft, {
          authoring,
          sources,
          yschema,
          schemaLayout,
        });
        // A part that does not work is corrected by its author. It is never left out in silence.
        if (!trial.ok)
          throw new ProposalGenerationDraftError(
            [trial.message, ...trial.issues.map(({ message }) => message)].join('\n')
          );
        if (trial.draft.changes.length < edits.length)
          throw new ProposalGenerationDraftError(trial.draft.warnings.join('\n'));
      }
      return draft;
    },
  };
}

/** The edits as the document stores them, so that an item can also move to another list. */
function placeInOrder(edits: WrittenEdits, document: unknown): DraftYOp[][] {
  let current = (document ?? {}) as DraftDocument;
  return edits.map((edit) => {
    const operations = edit.operations as unknown as DraftYOp[];
    try {
      const placed = placeDraftOperations(current, operations);
      const applied = applyNativeYOps(current as NativeYValue, placed);
      if (applied.ok) current = applied.doc as DraftDocument;
      return placed;
    } catch (error) {
      if (error instanceof DraftPlacementError) throw new AssistantInputError(error.message);
      throw error;
    }
  });
}

function writeDraft(
  edits: WrittenEdits,
  userTurnHash: string | undefined,
  { sources, authoring, profile }: ProposalGenerationModelInput
) {
  const own = sources.findIndex(
    ({ turnHash }) => turnHash !== undefined && turnHash === userTurnHash
  );
  const placed = placeInOrder(edits, authoring?.current);
  return {
    schema: 't3x.dev/proposal-generation-draft/v1' as const,
    version: 1 as const,
    posture: profile.id,
    intent: { mode: 'unspecified' as const },
    rationale: { mode: 'unspecified' as const },
    alternatives: [],
    warnings: [],
    changes: edits.map(({ quotes, reason }, index) => {
      const evidencePointers = quotes.map((quote) => {
        const found = locateQuote(quote, sources);
        if (!found)
          throw new AssistantInputError(
            `These words are in none of the sources of this edit: "${quote.slice(0, 300)}". Copy them exactly as they are written, and name their file page in sourcePages or their web page in sourceLinks. Leave the quote out if you wrote the value yourself.`
          );
        return found;
      });
      const values = placed[index] as unknown as ProtocolValue[];
      const verbatim =
        quotes.length > 0 &&
        hasDeterministicSourceSupport(
          values,
          evidencePointers.map(({ locator }) => locator.value.quote),
          (authoring?.current ?? {}) as ProtocolValue
        );
      return {
        id: `edit-${index + 1}`,
        operations: values,
        claimedOrigin: verbatim ? ('source_backed' as const) : ('inferred' as const),
        evidencePointers,
        // Without a quote, the edit still rests on what the user asked for.
        basisPointers: !quotes.length && own >= 0 ? [{ kind: 'source' as const, index: own }] : [],
        assumptions: [],
        reason,
        challenges: [],
      };
    }),
  };
}
