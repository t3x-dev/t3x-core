import { describeTransitionObject, type ProposalStatement } from '@t3x-dev/core';
import { and, eq, isNotNull, sql } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import { changeSources, requestNotes } from '../schema';
import {
  transitionObjects,
  transitionProposalMemberships,
  transitionProposalPreparations,
} from '../schema-transition-commits';
import { drafts } from '../schema-trees';
import { persistTransitionObjects } from './transition-commits';
import {
  digestTransitionPreparationCanonicalJson,
  digestTransitionRequestCanonicalJson,
} from './transition-memberships';
import { deleteUnusedHistory } from './unused-history';

/*
 * Take the words behind one edit out of everything that is saved beside the history. The commit
 * holds only digests, so it stays valid.
 */

/** The notes of an edit, also in a Workspace that the same edit was moved to. */
export async function findEditNotes(
  db: AnyDB,
  projectId: string,
  actionId: string
): Promise<{ workspaceId: string; digest: string; note: string | null }[]> {
  return db
    .select({
      workspaceId: requestNotes.workspaceId,
      digest: requestNotes.digest,
      note: requestNotes.note,
    })
    .from(requestNotes)
    .where(and(eq(requestNotes.projectId, projectId), eq(requestNotes.actionId, actionId)))
    .for('update');
}

/** Remove the note of an edit, and the words an app reported with it. */
export async function removeRequestNote(
  tx: AnyDB,
  key: { projectId: string; workspaceId: string; actionId: string },
  actorId: string
): Promise<void> {
  const [source] = await tx
    .select({ quote: changeSources.quote })
    .from(changeSources)
    .where(
      and(
        eq(changeSources.projectId, key.projectId),
        eq(changeSources.workspaceId, key.workspaceId),
        eq(changeSources.actionId, key.actionId)
      )
    );
  await tx
    .update(requestNotes)
    .set({ note: null, removedBy: actorId, removedAt: new Date() })
    .where(
      and(
        eq(requestNotes.projectId, key.projectId),
        eq(requestNotes.workspaceId, key.workspaceId),
        eq(requestNotes.actionId, key.actionId),
        isNotNull(requestNotes.note)
      )
    );
  if (source)
    await tx
      .update(changeSources)
      .set({ quote: '', textBefore: null, textAfter: null })
      .where(
        and(
          eq(changeSources.projectId, key.projectId),
          eq(changeSources.actionId, key.actionId),
          // A draft that moved to another branch left the same words behind.
          eq(changeSources.quote, source.quote)
        )
      );
}

export interface SavedProposalFacts {
  transitionId: string;
  request: string;
  preparation: string | null;
}

/** The saved proposals of a project that name this one, and the one itself. */
export async function findProposalsNaming(
  tx: AnyDB,
  projectId: string,
  transitionId: string
): Promise<SavedProposalFacts[]> {
  return tx
    .select({
      transitionId: transitionProposalMemberships.transitionId,
      request: transitionProposalMemberships.requestCanonicalJson,
      preparation: transitionProposalPreparations.canonicalJson,
    })
    .from(transitionProposalMemberships)
    .leftJoin(
      transitionProposalPreparations,
      eq(transitionProposalPreparations.transitionId, transitionProposalMemberships.transitionId)
    )
    .where(
      and(
        eq(transitionProposalMemberships.projectId, projectId),
        sql`(${transitionProposalMemberships.transitionId} = ${transitionId} OR strpos(${transitionProposalPreparations.canonicalJson}, ${transitionId}) > 0)`
      )
    );
}

/** Keep fewer words than were saved first. The first digest stays, because others refer to it. */
export async function reduceProposalFacts(
  tx: AnyDB,
  transitionId: string,
  left: { request?: string; preparation?: string }
): Promise<void> {
  if (left.request !== undefined)
    await tx
      .update(transitionProposalMemberships)
      .set({
        requestCanonicalJson: left.request,
        reducedRequestDigest: digestTransitionRequestCanonicalJson(left.request),
      })
      .where(eq(transitionProposalMemberships.transitionId, transitionId));
  if (left.preparation !== undefined)
    await tx
      .update(transitionProposalPreparations)
      .set({
        canonicalJson: left.preparation,
        reducedDigest: digestTransitionPreparationCanonicalJson(left.preparation),
      })
      .where(eq(transitionProposalPreparations.transitionId, transitionId));
}

/** A proposal that only led to an edit is not part of the history, so it can be saved again. */
export async function replaceCandidateProposal(
  tx: AnyDB,
  transitionId: string,
  change: (proposal: ProposalStatement) => ProposalStatement
): Promise<void> {
  const [row] = await tx
    .select({
      digest: transitionProposalMemberships.proposalDigest,
      canonicalJson: transitionObjects.canonicalJson,
    })
    .from(transitionProposalMemberships)
    .innerJoin(
      transitionObjects,
      eq(transitionObjects.digest, transitionProposalMemberships.proposalDigest)
    )
    .where(eq(transitionProposalMemberships.transitionId, transitionId));
  if (!row) return;
  const proposal = change(JSON.parse(row.canonicalJson) as ProposalStatement);
  const { digest } = describeTransitionObject(proposal);
  if (row.digest === digest) return;
  await persistTransitionObjects(tx, [proposal]);
  await tx
    .update(transitionProposalMemberships)
    .set({ proposalDigest: digest })
    .where(eq(transitionProposalMemberships.transitionId, transitionId));
  await deleteUnusedHistory(tx, [row.digest]);
}

/** Drafts that still hold an edit, such as one that was moved to another branch. */
export async function lockDraftsNaming(
  tx: AnyDB,
  projectId: string,
  transitionId: string
): Promise<{ draftId: string; state: Record<string, unknown> }[]> {
  const rows = await tx
    .select({ draftId: drafts.id, state: drafts.workspaceStateJson })
    .from(drafts)
    .where(
      and(
        eq(drafts.projectId, projectId),
        sql`strpos(${drafts.workspaceStateJson}::text, ${transitionId}) > 0`
      )
    )
    .for('update');
  return rows.flatMap(({ draftId, state }) => (state ? [{ draftId, state }] : []));
}

export async function saveReducedDraft(
  tx: AnyDB,
  draftId: string,
  state: Record<string, unknown>
): Promise<void> {
  await tx.update(drafts).set({ workspaceStateJson: state }).where(eq(drafts.id, draftId));
}
