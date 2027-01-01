import { createHash } from 'node:crypto';
import {
  type DraftActionActor,
  type DraftActionGeneration,
  publishDraftAction,
  selectedActionView,
} from '@t3x-dev/application';
import { createYSchemaResourceDescriptor } from '@t3x-dev/core';
import {
  type AnyDB,
  DraftAuthoringConflictError,
  findWorkspaceDraft,
  getTransitionProposalPreparation,
  lockMaterialsForAuthoring,
  lockTurnsForAuthoring,
  resolveTransitionProposalGraph,
} from '@t3x-dev/storage';
import { readMaterialPages, readMaterialPageUri } from './material-pages';
import { findComment, readCommentUri } from './pull-request-comments';
import { isMachineIngestedMaterial } from './source-attachments';
import {
  findAuthoringCommit,
  findRetiredAuthoringLedger,
  publishWorkspaceAuthoringAction,
  workspaceAuthoringState,
} from './workspace-authoring';
import {
  resolveWorkspaceGenerationBasis,
  WORKSPACE_GENERATION_PREPARATION_SCHEMA,
} from './workspace-authoring-generation';
import { withGenerationSchema } from './workspace-starter-schema';
import { resolveWorkspaceYSchema } from './workspace-yschema';

/** Resolve a proposal's own publication, even outside the activity page or after Commit. */
export async function readGenerationReceipt(
  db: AnyDB,
  workspace: Record<string, unknown>,
  transitionId: string
) {
  const preparation = await getTransitionProposalPreparation(db, transitionId);
  if (!preparation) return null;
  const candidate = JSON.parse(preparation.canonicalJson);
  if (candidate.schema !== WORKSPACE_GENERATION_PREPARATION_SCHEMA) return null;
  const match = (ledger: ReturnType<typeof workspaceAuthoringState>['ledger']) => {
    const action = ledger.actions.find(
      (entry) =>
        entry.generation?.transitionId === transitionId &&
        entry.generation.preparationDigest === preparation.digest
    );
    // selectedActionView defaults to the latest action when no ID is supplied.
    return action ? selectedActionView(ledger, action.actionId) : null;
  };
  const active = match(workspaceAuthoringState(workspace).ledger);
  if (active) return { ...active, commit: undefined };
  const archived = await findRetiredAuthoringLedger(db, workspace, candidate.basis);
  const saved = archived && match(archived);
  return saved ? { ...saved, commit: findAuthoringCommit(workspace, candidate.basis) } : null;
}

export async function previewWorkspaceGeneration(input: {
  db: AnyDB;
  projectId: string;
  workspaceId: string;
  transitionId: string;
}) {
  const graph = await resolveTransitionProposalGraph(input.db, input.projectId, input.transitionId);
  if (graph.membership.workspaceId !== input.workspaceId || !graph.preparation)
    throw new DraftAuthoringConflictError('Candidate does not belong to this Workspace');
  const { candidate, draft, ledger } = await resolveWorkspaceGenerationBasis(
    input.db,
    input.projectId,
    input.workspaceId,
    JSON.parse(graph.preparation.canonicalJson)
  );
  if (candidate.workspaceRevision !== draft.revision)
    throw new DraftAuthoringConflictError('Draft changed since this candidate was generated');
  const preview = publishDraftAction(ledger, {
    actionId: candidate.actionId,
    channel: 'assistant',
    actor: candidate.generation.generator,
    operations: candidate.operations,
    expectedRevision: candidate.compositionRevision,
    publishedAt: candidate.generation.run.recordedAt,
  });
  if (preview.kind !== 'published')
    throw new DraftAuthoringConflictError('Candidate can no longer be previewed');
  return {
    workspaceRevision: candidate.workspaceRevision,
    compositionRevision: candidate.compositionRevision,
    cards: selectedActionView(preview.ledger, candidate.actionId)!.cards,
    warnings: candidate.generation.warnings,
    // A person sees the quoted words before they apply, as they do afterwards.
    generation: {
      transitionId: input.transitionId,
      preparationDigest: graph.preparation.digest,
      preparation: candidate.generation,
    },
  };
}

/** A candidate pinned to a committed round can only replay its original publication. */
async function resolveRetiredGeneration(
  input: {
    db: AnyDB;
    projectId: string;
    workspaceId: string;
    transitionId: string;
    requestId: string;
  },
  draft: Awaited<ReturnType<typeof findWorkspaceDraft>>,
  preparation: { basis?: unknown }
) {
  if (!draft?.workspace_state) return null;
  const ledger = await findRetiredAuthoringLedger(
    input.db,
    draft.workspace_state,
    preparation.basis
  );
  if (!ledger) return null;
  const action = ledger.actions.find(
    (item) =>
      item.actionId === input.requestId && item.generation?.transitionId === input.transitionId
  );
  if (!action)
    throw new DraftAuthoringConflictError(
      'Candidate belongs to a committed Draft round; generate it again'
    );
  return { draft, value: { kind: 'reused' as const, ledger, action } };
}

/** Append a candidate to the editable Draft after structural/replay and freshness checks.
 * Semantic posture verification belongs to Review, not the authoring boundary.
 * Retain generation provenance so Review can still assess the exact generated changes.
 */
export async function publishWorkspaceGeneration(input: {
  db: AnyDB;
  projectId: string;
  workspaceId: string;
  transitionId: string;
  requestId: string;
  actor: DraftActionActor;
  timings?: Record<string, number>;
}) {
  const timings = input.timings;
  const graphStarted = performance.now();
  const graph = await resolveTransitionProposalGraph(
    input.db,
    input.projectId,
    input.transitionId,
    false
  );
  if (timings) timings.candidate_read_ms = performance.now() - graphStarted;
  if (graph.membership.workspaceId !== input.workspaceId || !graph.preparation)
    throw new DraftAuthoringConflictError('Candidate does not belong to this Workspace');
  const workspaceStarted = performance.now();
  const loadedDraft = await findWorkspaceDraft(input.db, input.projectId, input.workspaceId);
  if (timings) timings.workspace_read_ms = performance.now() - workspaceStarted;
  const preparation = JSON.parse(graph.preparation.canonicalJson);
  const retired = await resolveRetiredGeneration(input, loadedDraft, preparation);
  if (retired) return retired;
  const { candidate, draft } = await resolveWorkspaceGenerationBasis(
    input.db,
    input.projectId,
    input.workspaceId,
    preparation,
    loadedDraft
  );
  const generation: DraftActionGeneration = {
    transitionId: input.transitionId,
    preparationDigest: graph.preparation.digest,
    preparation: candidate.generation,
    proposal: graph.proposal,
  };
  const command = {
    projectId: input.projectId,
    workspaceId: input.workspaceId,
    actionId: input.requestId,
    actor: {
      ...candidate.generation.generator,
      delegator: { kind: input.actor.kind, id: input.actor.id },
    },
    channel: 'assistant' as const,
    operations: candidate.operations,
    expectedRevision: candidate.compositionRevision,
    expectedWorkspaceRevision: candidate.workspaceRevision,
    expectedRefHead: candidate.basis.refHead,
    generation,
    reason: 'Apply generated changes to Draft',
  };
  const publication = { initialDraft: draft, timings };
  // A lost response recovers the original result even after newer actions arrive.
  if (
    workspaceAuthoringState(draft.workspace_state!).ledger.actions.some(
      (action) => action.actionId === input.requestId
    )
  )
    return publishWorkspaceAuthoringAction(input.db, command, publication);
  const prefix = `t3x://projects/${encodeURIComponent(input.projectId)}/`;
  const refs = candidate.generation.context.sources.map((resource) => {
    if (!resource.uri.startsWith(prefix))
      throw new DraftAuthoringConflictError('Source is outside the authorized project');
    const path = resource.uri.slice(prefix.length);
    const material = path.match(/^materials\/([^/]+)$/);
    if (material)
      return { kind: 'material' as const, id: decodeURIComponent(material[1]), resource };
    const page = readMaterialPageUri(input.projectId, resource.uri);
    if (page) return { kind: 'page' as const, id: page.materialId, page: page.page, resource };
    const turn = path.match(/^conversations\/([^/]+)\/turns\/([^/]+)$/);
    if (turn)
      return {
        kind: 'turn' as const,
        id: decodeURIComponent(turn[2]),
        conversationId: decodeURIComponent(turn[1]),
        resource,
      };
    const comment = readCommentUri(input.projectId, resource.uri);
    if (comment) return { kind: 'comment' as const, comment, resource };
    throw new DraftAuthoringConflictError('Unknown source resource');
  });
  return publishWorkspaceAuthoringAction(
    input.db,
    {
      ...command,
      validate: async (tx, lockedDraft) => {
        const sourcesStarted = performance.now();
        const materials = await lockMaterialsForAuthoring(
          tx,
          refs.flatMap((ref) => (ref.kind === 'material' || ref.kind === 'page' ? [ref.id] : []))
        );
        const turns = await lockTurnsForAuthoring(
          tx,
          refs.filter((ref) => ref.kind === 'turn').map((ref) => ref.id)
        );
        // Several sources can be pages of one file, which is read only once.
        const read = new Map<string, Promise<string[]>>();
        const pagesOf = (source: (typeof materials)[number]) => {
          const pages = read.get(source.id) ?? readMaterialPages(tx, source);
          read.set(source.id, pages);
          return pages;
        };
        for (const ref of refs) {
          let text: string | undefined;
          if (ref.kind === 'material' || ref.kind === 'page') {
            const source = materials.find((source) => source.id === ref.id);
            if (
              source?.project_id === input.projectId &&
              !source.archived_at &&
              !isMachineIngestedMaterial(source)
            )
              text =
                ref.kind === 'page' ? (await pagesOf(source))[ref.page - 1] : source.content_text;
          } else if (ref.kind === 'comment')
            // Nothing changes or removes a comment, so there is nothing to lock.
            text = (await findComment(tx, input.projectId, ref.comment))?.comment.body;
          else {
            const turn = turns.find((turn) => turn.turnHash === ref.id);
            if (
              turn?.projectId === input.projectId &&
              turn.role === 'user' &&
              turn.conversationId === ref.conversationId
            )
              text = turn.content;
          }
          if (
            text === undefined ||
            `sha256:${createHash('sha256').update(text).digest('hex')}` !== ref.resource.digest
          )
            throw new DraftAuthoringConflictError('Source version changed since generation');
        }
        if (timings) timings.source_validation_ms = performance.now() - sourcesStarted;
        const schemaStarted = performance.now();
        const schema = await resolveWorkspaceYSchema(
          withGenerationSchema(lockedDraft.workspace_state!),
          tx,
          input.projectId
        );
        if (
          !schema.schema ||
          createYSchemaResourceDescriptor(candidate.generation.context.yschema.uri, schema.schema)
            .digest !== candidate.generation.context.yschema.digest
        )
          throw new DraftAuthoringConflictError('Schema version changed since generation');
        if (timings) timings.schema_validation_ms = performance.now() - schemaStarted;
      },
    },
    publication
  );
}
