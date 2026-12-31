import type { AcceptancePolicy } from '@t3x-dev/core';
import {
  type AnyDB,
  findApiKeyById,
  findWorkspaceDraft,
  listProjectsWithSeveralEditors,
} from '@t3x-dev/storage';
import type { ActorRef } from '@t3x-dev/transition';
import { WORKSPACE_AUTHORING_REVIEW_ACTOR } from './workspace-authoring-actor';

type Actor = ActorRef & { delegator?: { kind: string; id: string } };

/** The person an identity belongs to: themselves, or whoever connected the app. */
async function personBehind(db: AnyDB, actor: Actor): Promise<string | null> {
  if (actor.kind === 'human') return actor.id;
  if (actor.delegator) return actor.delegator.id;
  const key = /^(?:agent|service):api-key:(.+)$/.exec(actor.id)?.[1];
  const person = key && (await findApiKeyById(db, key))?.delegator_user_id;
  return person ? `user:${person}` : null;
}

/** A draft with AI text is proposed by T3X itself. Its owner is the one who stands behind it. */
async function peopleBehindDraft(db: AnyDB, projectId: string, workspaceId: string) {
  const draft = await findWorkspaceDraft(db, projectId, workspaceId);
  if (!draft) return [];
  if (draft.owner_principal_id)
    return [
      await personBehind(db, {
        kind: draft.owner_principal_kind ?? 'human',
        id: ownerActorId(draft.owner_principal_kind ?? 'human', draft.owner_principal_id),
      }),
    ];
  const ledger = draft.workspace_state?.authoringLedger as
    | { actions?: { actor: Actor }[] }
    | undefined;
  return Promise.all((ledger?.actions ?? []).map(({ actor }) => personBehind(db, actor)));
}

const ownerActorId = (kind: string, id: string) =>
  kind === 'human' ? `user:${id}` : `${kind}:api-key:${id}`;

/**
 * Whether the same person would propose and decide. An AI that a person connected is not another
 * reviewer. Someone who works alone still checks their own AI, because nobody else could.
 */
export async function isOwnProposal(
  db: AnyDB,
  input: {
    projectId: string;
    refName: string;
    proposer: Actor;
    decider: Actor;
    workspaceId?: string | null;
    policy: Pick<AcceptancePolicy, 'authorization'>;
  }
): Promise<boolean> {
  const { projectId, proposer, decider } = input;
  if (input.policy.authorization.allowSelfApproval) return false;
  if (proposer.kind === decider.kind && proposer.id === decider.id) return true;
  const person = await personBehind(db, decider);
  if (!person) return false;
  const people =
    proposer.id === WORKSPACE_AUTHORING_REVIEW_ACTOR.id && input.workspaceId
      ? await peopleBehindDraft(db, projectId, input.workspaceId)
      : [await personBehind(db, proposer)];
  return (
    people.includes(person) &&
    (await listProjectsWithSeveralEditors(db, { projectId, branch: input.refName })).length > 0
  );
}
