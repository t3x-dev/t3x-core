import { randomUUID } from 'node:crypto';
import {
  type AnyDB,
  branches,
  DraftAuthoringConflictError,
  findWorkspaceDraft,
  getTransitionRefHead,
  listWorkspaceDraftsForOwner,
  NotFoundError,
  projects,
  TransitionHeadConflictError,
  upsertWorkspaceDraft,
  type WorkspaceOwner,
} from '@t3x-dev/storage';
import type { ActorRef } from '@t3x-dev/transition';
import { and, eq } from 'drizzle-orm';
import { branchWorkspaceId } from './branch-workspace';
import { initializeWorkspaceAuthoring } from './workspace-authoring';
import { readCommittedSchemaBinding, unboundWorkspaceSchema } from './workspace-schema-review';
import { resolveWorkspaceYSchema } from './workspace-yschema';

async function openDraftForBranch(
  db: AnyDB,
  projectId: string,
  owner: WorkspaceOwner | null,
  ref: string
) {
  // Without sign-in there is one person, and the pages use one Draft for each branch.
  if (!owner) return findWorkspaceDraft(db, projectId, branchWorkspaceId(ref));
  const drafts = await listWorkspaceDraftsForOwner(db, projectId, owner, ref);
  return drafts.find((draft) => draft.workspace_state?.status !== 'committed');
}

/** Inspect the same Workspace and pinned Schema that the Agent will open, without initializing a Draft. */
export async function contentSchemaReadiness(
  db: AnyDB,
  projectId: string,
  owner: WorkspaceOwner,
  ref: string,
  head: string | null
) {
  const draft = await openDraftForBranch(db, projectId, owner, ref);
  if (draft?.workspace_state) {
    const schema = await resolveWorkspaceYSchema(draft.workspace_state, db, projectId);
    if (schema.schema) return head ? 'ready' : 'first-schema';
    if (
      Array.isArray(draft.workspace_state.schemaBindings) &&
      draft.workspace_state.schemaBindings.length
    )
      return 'unresolved';
  }
  if (!head) return 'unbound';
  const binding = await readCommittedSchemaBinding(db, projectId, head);
  return binding?.status === 'bound'
    ? 'ready'
    : binding?.status === 'unbound'
      ? 'unbound'
      : 'unresolved';
}

export async function openWorkspace(
  db: AnyDB,
  input: {
    projectId: string;
    ref: string;
    expectedHead: string | null;
    requestId: string;
    actor: ActorRef;
    /** Null on a T3X without sign-in. */
    owner: WorkspaceOwner | null;
  }
) {
  const { projectId, ref, expectedHead, owner } = input;
  return db.transaction(async (rawTx) => {
    const tx = rawTx as AnyDB;
    // Follow Review's project-before-ref lock order while allowing foreign-key readers.
    await tx
      .select({ id: projects.projectId })
      .from(projects)
      .where(eq(projects.projectId, projectId))
      .for('no key update');
    const [branch] = await tx
      .select({ id: branches.branchId })
      .from(branches)
      .where(and(eq(branches.projectId, projectId), eq(branches.name, ref)))
      .for('update');
    if (!branch) throw new NotFoundError(ref);
    const head = await getTransitionRefHead(tx, { projectId, refName: ref });
    if (head.head !== expectedHead) throw new TransitionHeadConflictError(expectedHead, head.head);

    const existing = await openDraftForBranch(tx, projectId, owner, ref);
    const initialize = async (workspaceId: string, revision: number) => {
      const opened = await initializeWorkspaceAuthoring(tx, {
        projectId,
        workspaceId,
        expectedWorkspaceRevision: revision,
        expectedRefHead: head.head,
        actionId: input.requestId,
        actor: input.actor,
      });
      return {
        workspace_id: workspaceId,
        workspace_revision: opened.draft.revision,
        basis_ref_head: opened.value.basis.refHead,
        head_commit_hash: head.head,
        created: !existing,
      };
    };
    if (existing?.workspace_id) {
      // Web can save an empty Workspace before Draft activity starts. MCP reads
      // activity immediately, so run the same guarded initialization as for a new Draft.
      const state = existing.workspace_state;
      if (!state?.authoringLedger) {
        if (state?.authoringBasis || state?.schemaEditCandidate || state?.schemaPending)
          throw new DraftAuthoringConflictError(
            'Resolve the existing Workspace in T3X before starting Draft activity'
          );
        return initialize(existing.workspace_id, existing.revision);
      }
      const basis = state.authoringBasis as { refHead?: string | null } | undefined;
      return {
        workspace_id: existing.workspace_id,
        workspace_revision: existing.revision,
        basis_ref_head:
          basis?.refHead === undefined ? (existing.parent_commit_hash ?? null) : basis.refHead,
        head_commit_hash: head.head,
        created: false,
      };
    }

    const schema =
      head.head === null
        ? unboundWorkspaceSchema()
        : await readCommittedSchemaBinding(tx, projectId, head.head);
    if (!schema) throw new NotFoundError(ref);
    const workspaceId = owner ? `workspace_open:${randomUUID()}` : branchWorkspaceId(ref);
    const draft = await upsertWorkspaceDraft(tx, {
      project_id: projectId,
      workspace_id: workspaceId,
      target_branch: ref,
      title: ref,
      parent_commit_hash: head.head,
      ...(owner && { owner }),
      workspace_state: {
        id: workspaceId,
        projectId,
        targetBranch: ref,
        title: ref,
        status: 'draft',
        baseCommitHash: head.head,
        schemaBindings: schema.bindings,
        workspaceSchemaBase: { refHead: head.head, snapshot: schema },
        sourceBundle: [],
        yopsDraft: { id: `draft:${workspaceId}`, operations: [] },
        outputTargets: [],
      },
    });
    return initialize(workspaceId, draft.revision);
  });
}
