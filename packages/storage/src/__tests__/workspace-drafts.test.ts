import { eq, sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AnyDB } from '../adapters';
import {
  ConflictError,
  findWorkspaceDraft,
  findWorkspaceDraftForOwner,
  findWorkspaceDraftOwner,
  listWorkspaceDrafts,
  listWorkspaceDraftsForOwner,
  listWorkspaceSummaries,
  NotFoundError,
  upsertWorkspaceDraft,
} from '../queries/drafts';
import { insertProject } from '../queries/projects';
import { drafts } from '../schema-trees';
import { createTestDB, testData } from './setup';

function workspaceState(status: string, projectId: string): Record<string, unknown> {
  return {
    id: 'workspace_prd_handoff',
    projectId,
    title: 'PRD audience handoff',
    status,
    updatedAt: '2026-07-03T00:00:00.000Z',
    baseCommitHash: 'sha256:base',
    targetBranch: 'feature/prd-audience',
    sourceBundle: [],
    schemaBindings: [{ schemaName: 'PRD Schema', version: 'v2', mode: 'pinned' }],
    schemaCandidate: { summary: 'mapped', fields: [] },
    schemaReview: { verdict: 'ready', summary: 'ready', gaps: [] },
    yopsDraft: { id: 'draft:candidate:workspace_prd_handoff', operations: [] },
    outputTargets: [],
    backendCandidateId: 'candidate:workspace_prd_handoff',
  };
}

const ownerA = { kind: 'human' as const, id: 'test-a' };
const ownerB = { kind: 'human' as const, id: 'test-b' };

describe('workspace drafts', () => {
  let db: AnyDB;
  let cleanup: () => Promise<void>;
  let projectId: string;

  beforeEach(async () => {
    const setup = await createTestDB();
    db = setup.db;
    cleanup = setup.cleanup;
    const project = await insertProject(db, testData.project({ name: 'Workspace Draft Test' }));
    projectId = project.projectId;
  });

  afterEach(async () => {
    await cleanup();
  });

  it('upserts, lists, and finds persisted workspace staged state', async () => {
    const first = await upsertWorkspaceDraft(db, {
      project_id: projectId,
      workspace_id: 'workspace_prd_handoff',
      title: 'PRD audience handoff',
      parent_commit_hash: 'sha256:base',
      target_branch: 'feature/prd-audience',
      owner: ownerA,
      workspace_state: workspaceState('draft', projectId),
    });

    expect(first.id).toMatch(/^draft_/);
    expect(first.workspace_id).toBe('workspace_prd_handoff');
    expect(first.workspace_state?.status).toBe('draft');
    expect(first.parent_commit_hash).toBe('sha256:base');
    expect(first.target_branch).toBe('feature/prd-audience');
    expect(first.owner_principal_kind).toBe('human');
    expect(first.owner_principal_id).toBe('test-a');
    await expect(findWorkspaceDraftOwner(db, projectId, 'workspace_prd_handoff')).resolves.toEqual(
      ownerA
    );
    await expect(
      findWorkspaceDraftForOwner(db, projectId, 'workspace_prd_handoff', ownerB)
    ).resolves.toBeNull();

    const second = await upsertWorkspaceDraft(
      db,
      {
        project_id: projectId,
        workspace_id: 'workspace_prd_handoff',
        title: 'PRD audience handoff',
        parent_commit_hash: 'sha256:base',
        target_branch: 'feature/prd-audience',
        owner: ownerA,
        workspace_state: workspaceState('ready_for_yops', projectId),
      },
      first.revision
    );

    expect(second.id).toBe(first.id);
    expect(second.revision).toBe(first.revision + 1);
    expect(second.status).toBe('editing');
    expect(second.workspace_state?.status).toBe('ready_for_yops');

    const conflictingUpdate = {
      project_id: projectId,
      workspace_id: 'workspace_prd_handoff',
      title: 'Conflicting update',
      target_branch: 'feature/prd-audience',
      workspace_state: workspaceState('schema_review', projectId),
    };
    await expect(
      upsertWorkspaceDraft(db, conflictingUpdate, first.revision)
    ).rejects.toBeInstanceOf(ConflictError);
    await expect(upsertWorkspaceDraft(db, conflictingUpdate)).rejects.toBeInstanceOf(ConflictError);

    const found = await findWorkspaceDraft(db, projectId, 'workspace_prd_handoff');
    expect(found?.id).toBe(first.id);
    expect(found?.workspace_state?.backendCandidateId).toBe('candidate:workspace_prd_handoff');

    const list = await listWorkspaceDrafts(db, projectId);
    expect(list.map((draft) => draft.workspace_id)).toEqual(['workspace_prd_handoff']);
    await expect(listWorkspaceDraftsForOwner(db, projectId, ownerA)).resolves.toHaveLength(1);
    await expect(listWorkspaceDraftsForOwner(db, projectId, ownerB)).resolves.toHaveLength(0);

    await expect(
      upsertWorkspaceDraft(db, {
        project_id: projectId,
        workspace_id: 'workspace_b',
        title: 'Workspace B',
        target_branch: 'feature/prd-audience',
        owner: ownerA,
        workspace_state: { ...workspaceState('schema_review', projectId), id: 'workspace_b' },
      })
    ).rejects.toThrow();

    const privateWorkspaceB = await upsertWorkspaceDraft(db, {
      project_id: projectId,
      workspace_id: 'workspace_b',
      title: 'Workspace B',
      target_branch: 'feature/prd-audience',
      owner: ownerB,
      workspace_state: { ...workspaceState('schema_review', projectId), id: 'workspace_b' },
    });
    expect(privateWorkspaceB.owner_principal_id).toBe('test-b');
    await expect(listWorkspaceDraftsForOwner(db, projectId, ownerB)).resolves.toHaveLength(1);
    await expect(
      upsertWorkspaceDraft(
        db,
        {
          project_id: projectId,
          workspace_id: 'workspace_b',
          title: 'Attacker update',
          target_branch: 'feature/prd-audience',
          owner: ownerA,
          workspace_state: { ...workspaceState('draft', projectId), id: 'workspace_b' },
        },
        privateWorkspaceB.revision
      )
    ).rejects.toBeInstanceOf(NotFoundError);

    await upsertWorkspaceDraft(
      db,
      {
        project_id: projectId,
        workspace_id: 'workspace_prd_handoff',
        title: 'Committed workspace',
        target_branch: 'feature/prd-audience',
        owner: ownerA,
        workspace_state: {
          ...workspaceState('committed', projectId),
          id: 'workspace_prd_handoff',
          lastCommitHash: 'sha256:committed',
        },
      },
      second.revision
    );

    const openWorkspace = await upsertWorkspaceDraft(db, {
      project_id: projectId,
      workspace_id: 'workspace_next',
      title: 'Next workspace',
      parent_commit_hash: 'sha256:committed',
      target_branch: 'feature/prd-audience',
      owner: ownerA,
      workspace_state: {
        ...workspaceState('draft', projectId),
        id: 'workspace_next',
        baseCommitHash: 'sha256:committed',
      },
    });

    expect(openWorkspace.workspace_id).toBe('workspace_next');
  });

  it('lists Workspaces without the records that grow with every change', async () => {
    const save = (id: string, branch: string, state: Record<string, unknown>, revision?: number) =>
      upsertWorkspaceDraft(
        db,
        {
          project_id: projectId,
          workspace_id: id,
          title: id,
          target_branch: branch,
          owner: ownerA,
          workspace_state: { ...workspaceState('draft', projectId), id, ...state },
        },
        revision
      );
    await save('workspace_long', 'summary/long', {
      authoringReconciliations: ['x'.repeat(500_000)],
      schemaPreparations: { old: 'x'.repeat(500_000) },
      schemaEditCandidate: { candidateId: 'edit' },
      schemaPending: null,
    });
    await db
      .update(drafts)
      .set({
        workspaceStateJson: sql`jsonb_set(${drafts.workspaceStateJson}, '{authoringLedger}', '{"actions":[]}')`,
      })
      .where(eq(drafts.workspaceId, 'workspace_long'));
    await save('workspace_new', 'summary/new', {});

    const [long] = await listWorkspaceSummaries(db, projectId, { branch: 'summary/long' });
    expect(long).toMatchObject({
      workspace_id: 'workspace_long',
      workspace_state: { id: 'workspace_long', status: 'draft' },
      has_authoring: true,
      has_schema_edit: true,
      has_schema_task: true,
    });
    expect(JSON.stringify(long).length).toBeLessThan(5_000);

    const [fresh] = await listWorkspaceSummaries(db, projectId, {
      owner: ownerA,
      branch: 'summary/new',
    });
    expect(fresh).toMatchObject({
      workspace_id: 'workspace_new',
      has_authoring: false,
      has_schema_edit: false,
      has_schema_task: false,
      has_schema_proposal: false,
    });
    await expect(
      listWorkspaceSummaries(db, projectId, { owner: ownerB, branch: 'summary/new' })
    ).resolves.toEqual([]);
    let { revision } = (await findWorkspaceDraft(db, projectId, 'workspace_new'))!;
    for (const [assistantSchemaSettings, open] of [
      [{ status: 'pending' }, true],
      [{ status: 'applied', cards: [{ status: 'applied' }, { status: 'queued' }] }, true],
      [{ status: 'applied', cards: [{ status: 'applied' }, { status: 'cancelled' }] }, false],
      [{ status: 'cancelled' }, false],
    ] as const) {
      const saved = await save(
        'workspace_new',
        'summary/new',
        { assistantSchemaSettings },
        revision
      );
      revision = saved.revision;
      const [summary] = await listWorkspaceSummaries(db, projectId, { branch: 'summary/new' });
      expect(summary.has_schema_proposal).toBe(open);
      expect(summary.workspace_state).not.toHaveProperty('assistantSchemaSettings');
    }
  });
});
