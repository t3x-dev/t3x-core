import { isDeepStrictEqual } from 'node:util';
import { createDraftActionLedger, type DraftActionActor } from '@t3x-dev/application';
import {
  type AnyDB,
  type Branch,
  copyDraftRecords,
  DraftAuthoringConflictError,
  findBranchByName,
  findWorkspaceDraft,
  listDraftsOfDeletedBranch,
  transactWorkspaceAuthoring,
  transactWorkspaceReconciliation,
  type WorkspaceOwner,
} from '@t3x-dev/storage';
import { canonicalizeProtocolValue } from '@t3x-dev/transition';
import { branchWorkspaceId, createBranchWorkspace } from './branch-workspace';
import {
  assertWorkspaceAuthoringCommandBasis,
  type WorkspaceAuthoringBasis,
  workspaceAuthoringState,
} from './workspace-authoring';
import {
  DELETION_AUTHORIZATIONS,
  deletionAuthorizations,
  deletionSubject,
  matchingDeletionAuthorization,
} from './workspace-deletion-authorization';

export interface MoveDraftInput {
  projectId: string;
  workspaceId: string;
  requestId: string;
  /** The new branch. It starts at the Commit that the Draft is based on. */
  name: string;
  actor: DraftActionActor;
  owner?: WorkspaceOwner;
  expectedWorkspaceRevision: number;
  expectedRevision: number;
  expectedRefHead: string | null;
}

export interface MovedDraft {
  branch: string;
  workspaceId: string;
  workspaceRevision: number;
  compositionRevision: number;
}

interface Archived {
  requestId: string;
  facts: string;
  movedTo?: MovedDraft;
}

/**
 * Takes every edit of a Draft to a new branch, with who made it and its source, and leaves the
 * Draft on the first branch empty. All of it happens, or none of it. A Schema edit that is not
 * in the Draft yet stays where it is.
 */
export async function moveDraftToBranch(db: AnyDB, input: MoveDraftInput): Promise<MovedDraft> {
  const { projectId, workspaceId } = input;
  const facts = canonicalizeProtocolValue(JSON.parse(JSON.stringify(input)));
  const before = await findWorkspaceDraft(db, projectId, workspaceId);
  const done = (
    (before?.workspace_state?.authoringReconciliations ?? []) as unknown as Archived[]
  ).find((entry) => entry.requestId === input.requestId);
  if (done) {
    if (done.facts !== facts || !done.movedTo)
      throw new DraftAuthoringConflictError('This request was already used for something else');
    return done.movedTo;
  }
  return db.transaction(async (rawTx) => {
    const tx = rawTx as AnyDB;
    const { draft, ledger, basis } = await assertWorkspaceAuthoringCommandBasis(tx, input);
    const workspace = draft.workspace_state!;
    const baseBindings = (
      workspace.workspaceSchemaBase as { snapshot?: { bindings?: unknown[] } } | null | undefined
    )?.snapshot?.bindings;
    if (
      !ledger.actions.length &&
      (!baseBindings || isDeepStrictEqual(baseBindings, workspace.schemaBindings))
    )
      throw new DraftAuthoringConflictError('This draft has no changes to move');
    if (await findBranchByName(tx, projectId, input.name))
      throw new DraftAuthoringConflictError(
        `A branch called ${input.name} exists already. Choose another name.`
      );
    // Such a branch comes back with the draft that it had, so there is no room for this one.
    if ((await listDraftsOfDeletedBranch(tx, projectId, input.name)).length)
      throw new DraftAuthoringConflictError(
        `${input.name} was the name of a deleted branch. Choose another name.`
      );
    const branch: Branch = await createBranchWorkspace(tx, {
      projectId,
      name: input.name,
      parentBranch: basis.refName,
      actor: input.actor,
      owner: input.owner,
    });
    const target = branchWorkspaceId(branch.name);
    const moved = await transactWorkspaceAuthoring(
      tx,
      { projectId, workspaceId: target, refName: branch.name },
      async (inner, next) => {
        const state = next.workspace_state!;
        const fresh = workspaceAuthoringState(state);
        if (fresh.basis.refHead !== basis.refHead || fresh.basis.baseDigest !== basis.baseDigest)
          throw new DraftAuthoringConflictError('The branch changed. Load the draft again.');
        await copyDraftRecords(inner, { projectId, from: workspaceId, to: target });
        const receipts = deletionAuthorizations(workspace);
        // A confirmed deletion names its draft. The same edit keeps its confirmation.
        const confirmed = ledger.actions.flatMap((action) => {
          const receipt = matchingDeletionAuthorization(
            receipts,
            deletionSubject(projectId, workspaceId, basis, ledger, action)
          );
          const subject = deletionSubject(projectId, target, fresh.basis, ledger, action);
          return receipt && subject ? [{ ...receipt, subjectDigest: subject.digest }] : [];
        });
        return {
          workspace: {
            ...state,
            authoringLedger: ledger,
            schemaBindings: workspace.schemaBindings,
            sourceBundle: workspace.sourceBundle,
            ...(workspace.fieldOrder ? { fieldOrder: workspace.fieldOrder } : {}),
            ...(workspace.schemaPreparations
              ? { schemaPreparations: workspace.schemaPreparations }
              : {}),
            ...(confirmed.length ? { [DELETION_AUTHORIZATIONS]: confirmed } : {}),
          },
          value: null,
        };
      }
    );
    const result: MovedDraft = {
      branch: branch.name,
      workspaceId: target,
      workspaceRevision: moved.draft.revision,
      compositionRevision: ledger.compositionRevision,
    };
    await transactWorkspaceReconciliation(
      tx,
      { projectId, workspaceId, refName: basis.refName },
      async (_inner, current) => {
        const state = current.workspace_state!;
        const nextBasis: WorkspaceAuthoringBasis = {
          ...basis,
          initialization: { requestId: input.requestId, facts },
        };
        return {
          workspace: {
            ...state,
            authoringLedger: createDraftActionLedger(ledger.base),
            authoringBasis: nextBasis,
            // A Schema change that was in the draft moved with it.
            schemaBindings: baseBindings ? structuredClone(baseBindings) : state.schemaBindings,
            authoringReconciliations: [
              ...((state.authoringReconciliations ?? []) as unknown[]),
              {
                requestId: input.requestId,
                facts,
                reconciledAt: new Date().toISOString(),
                actor: input.actor,
                workspaceRevision: current.revision,
                basis: state.authoringBasis,
                ledger: state.authoringLedger,
                schemaBindings: state.schemaBindings,
                workspaceSchemaBase: state.workspaceSchemaBase,
                nextRefHead: basis.refHead,
                outcome: 'moved',
                movedTo: result,
              },
            ],
          },
          value: null,
        };
      }
    );
    return result;
  });
}
