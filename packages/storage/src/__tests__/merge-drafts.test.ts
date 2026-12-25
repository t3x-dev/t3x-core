import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AnyDB } from '../adapters';
import {
  commitMergeDraft,
  createMergeDraft,
  getMergeDraft,
  updateMergeDraft,
} from '../queries/merge-drafts';
import { insertProject } from '../queries/projects';
import { createTestDB, sleep, testData } from './setup';

describe('Merge Drafts Storage', () => {
  let db: AnyDB;
  let cleanup: () => Promise<void>;
  let testProjectId: string;

  beforeAll(async () => {
    const setup = await createTestDB();
    db = setup.db;
    cleanup = setup.cleanup;

    const project = await insertProject(db, testData.project({ name: 'Merge Drafts Test' }));
    testProjectId = project.projectId;
  });

  afterAll(async () => {
    await cleanup();
  });

  // =========================================================================
  // createMergeDraft
  // =========================================================================
  describe('createMergeDraft', () => {
    it('creates a draft with required fields', async () => {
      const draft = await createMergeDraft(db, {
        projectId: testProjectId,
        sourceHash: 'sha256:src1',
        targetHash: 'sha256:tgt1',
        prepared: { identical: [], similar: [] },
      });

      expect(draft).toBeDefined();
      expect(draft.draftId).toBeTruthy();
      expect(draft.projectId).toBe(testProjectId);
      expect(draft.sourceHash).toBe('sha256:src1');
      expect(draft.targetHash).toBe('sha256:tgt1');
      expect(draft.status).toBe('pending');
      expect(draft.sourceBranch).toBeNull();
      expect(draft.targetBranch).toBeNull();
      expect(draft.message).toBeNull();
      expect(draft.decisionJson).toBeNull();
      expect(draft.decisionRevision).toBe(0);
      expect(draft.createdAt).toBeInstanceOf(Date);
      expect(draft.updatedAt).toBeInstanceOf(Date);
    });

    it('creates a draft with optional fields', async () => {
      const draft = await createMergeDraft(db, {
        projectId: testProjectId,
        sourceHash: 'sha256:src2',
        targetHash: 'sha256:tgt2',
        sourceBranch: 'feature',
        targetBranch: 'main',
        prepared: { data: 'test' },
        message: 'Merge feature into main',
      });

      expect(draft.sourceBranch).toBe('feature');
      expect(draft.targetBranch).toBe('main');
      expect(draft.message).toBe('Merge feature into main');
    });

    it('stores prepared JSON correctly', async () => {
      const prepared = { identical: [{ id: 's1', text: 'hello' }], similar: [] };
      const draft = await createMergeDraft(db, {
        projectId: testProjectId,
        sourceHash: 'sha256:src3',
        targetHash: 'sha256:tgt3',
        prepared,
      });

      expect(JSON.parse(draft.preparedJson)).toEqual(prepared);
    });
  });

  // =========================================================================
  // getMergeDraft
  // =========================================================================
  describe('getMergeDraft', () => {
    it('returns draft by ID', async () => {
      const created = await createMergeDraft(db, {
        projectId: testProjectId,
        sourceHash: 'sha256:get1',
        targetHash: 'sha256:get2',
        prepared: {},
      });

      const found = await getMergeDraft(db, created.draftId);
      expect(found).toBeDefined();
      expect(found!.draftId).toBe(created.draftId);
      expect(found!.sourceHash).toBe('sha256:get1');
    });

    it('returns null for non-existent ID', async () => {
      const found = await getMergeDraft(db, 'nonexistent_id');
      expect(found).toBeNull();
    });
  });

  // =========================================================================
  // updateMergeDraft
  // =========================================================================
  describe('updateMergeDraft', () => {
    it('updates message', async () => {
      const draft = await createMergeDraft(db, {
        projectId: testProjectId,
        sourceHash: 'sha256:upd1',
        targetHash: 'sha256:upd2',
        prepared: {},
      });

      const updated = await updateMergeDraft(db, draft.draftId, {
        message: 'Updated message',
      });
      expect(updated).toBeDefined();
      expect(updated!.message).toBe('Updated message');
    });

    it('updates prepared JSON', async () => {
      const draft = await createMergeDraft(db, {
        projectId: testProjectId,
        sourceHash: 'sha256:upd3',
        targetHash: 'sha256:upd4',
        prepared: { old: true },
      });

      const newPrepared = { new: true, decisions: ['keep_source'] };
      const updated = await updateMergeDraft(db, draft.draftId, { prepared: newPrepared });
      expect(JSON.parse(updated!.preparedJson)).toEqual(newPrepared);
    });

    it('persists decisions separately and protects revisions', async () => {
      const draft = await createMergeDraft(db, {
        projectId: testProjectId,
        sourceHash: 'sha256:decision1',
        targetHash: 'sha256:decision2',
        prepared: { conflicts: [{ path: 'service' }] },
      });
      const decision = {
        conflictResolutions: { service: 'source' },
        keepFromSource: [],
        keepFromTarget: [],
        keepRelationsFromSource: true,
        keepRelationsFromTarget: true,
      };

      const saved = await updateMergeDraft(db, draft.draftId, {
        decision,
        expectedDecisionRevision: 0,
      });
      expect(JSON.parse(saved!.decisionJson!)).toEqual(decision);
      expect(saved!.decisionRevision).toBe(1);
      expect(JSON.parse(saved!.preparedJson)).toEqual({ conflicts: [{ path: 'service' }] });

      const stale = await updateMergeDraft(db, draft.draftId, {
        decision: { ...decision, conflictResolutions: { service: 'target' } },
        expectedDecisionRevision: 0,
      });
      expect(stale).toBeNull();

      const reloaded = await getMergeDraft(db, draft.draftId);
      expect(JSON.parse(reloaded!.decisionJson!)).toEqual(decision);
      expect(reloaded!.decisionRevision).toBe(1);
    });

    it('updates status', async () => {
      const draft = await createMergeDraft(db, {
        projectId: testProjectId,
        sourceHash: 'sha256:upd5',
        targetHash: 'sha256:upd6',
        prepared: {},
      });

      const updated = await updateMergeDraft(db, draft.draftId, { status: 'cancelled' });
      expect(updated!.status).toBe('cancelled');
    });

    it('updates updatedAt timestamp', async () => {
      const draft = await createMergeDraft(db, {
        projectId: testProjectId,
        sourceHash: 'sha256:upd7',
        targetHash: 'sha256:upd8',
        prepared: {},
      });

      await sleep(10);
      const updated = await updateMergeDraft(db, draft.draftId, { message: 'new' });
      expect(updated!.updatedAt.getTime()).toBeGreaterThanOrEqual(draft.updatedAt.getTime());
    });

    it('returns null for non-existent ID', async () => {
      const result = await updateMergeDraft(db, 'nonexistent', { message: 'x' });
      expect(result).toBeNull();
    });
  });

  // =========================================================================
  // commitMergeDraft
  // =========================================================================
  describe('commitMergeDraft', () => {
    it('sets status to committed', async () => {
      const draft = await createMergeDraft(db, {
        projectId: testProjectId,
        sourceHash: 'sha256:cm1',
        targetHash: 'sha256:cm2',
        prepared: {},
      });

      const committed = await commitMergeDraft(db, draft.draftId);
      expect(committed!.status).toBe('committed');
    });
  });
});
