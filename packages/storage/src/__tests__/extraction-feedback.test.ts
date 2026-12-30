import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AnyDB } from '../adapters';
import { getAdaptiveFeedbackStats } from '../queries/extraction-feedback';
import { insertProject } from '../queries/projects';
import { extractionFeedback } from '../schema-extraction-feedback';
import { createTestDB } from './setup';

// ═══════════════════════════════════════════════════════════════════════════
// getAdaptiveFeedbackStats
// ═══════════════════════════════════════════════════════════════════════════

describe('getAdaptiveFeedbackStats', () => {
  let db: AnyDB;
  let cleanup: () => Promise<void>;
  let projectId: string;

  beforeAll(async () => {
    const env = await createTestDB();
    db = env.db;
    cleanup = env.cleanup;

    const project = await insertProject(db, { name: 'Adaptive Stats Test' });
    projectId = project.projectId;

    // Insert varied feedback data
    const entries = [
      { id: 'aef_01', action: 'accept' as const, inference_type: 'direct' },
      { id: 'aef_02', action: 'accept' as const, inference_type: 'direct' },
      { id: 'aef_03', action: 'edit' as const, inference_type: 'direct' },
      { id: 'aef_04', action: 'reject' as const, inference_type: 'paraphrase' },
      { id: 'aef_05', action: 'accept' as const, inference_type: 'paraphrase' },
      { id: 'aef_06', action: 'undo' as const, inference_type: 'direct' },
    ];

    await db.insert(extractionFeedback).values(
      entries.map(({ id, action, inference_type }) => ({
        id,
        projectId,
        draftId: 'draft_a',
        spId: `sp_${id}`,
        action,
        inferenceType: inference_type,
        zone: 'ready',
      }))
    );
  });

  afterAll(async () => {
    await cleanup();
  });

  it('returns per-inference-type accept/edit/reject counts', async () => {
    const stats = await getAdaptiveFeedbackStats(db, projectId);

    expect(stats.byInferenceType.direct.total).toBe(4); // 2 accept + 1 edit + 1 undo
    expect(stats.byInferenceType.direct.accepted).toBe(2);
    expect(stats.byInferenceType.direct.edited).toBe(1);
    expect(stats.byInferenceType.direct.rejected).toBe(0);

    expect(stats.byInferenceType.paraphrase.total).toBe(2);
    expect(stats.byInferenceType.paraphrase.accepted).toBe(1);
    expect(stats.byInferenceType.paraphrase.rejected).toBe(1);
  });

  it('returns overall rates excluding undo actions', async () => {
    const stats = await getAdaptiveFeedbackStats(db, projectId);

    // Undo is excluded from rate calculations
    // Counted: 2 accept(direct) + 1 edit(direct) + 1 reject(para) + 1 accept(para) = 5
    expect(stats.overall.total).toBe(5);
    expect(stats.overall.acceptRate).toBeCloseTo(3 / 5);
    expect(stats.overall.editRate).toBeCloseTo(1 / 5);
    expect(stats.overall.rejectRate).toBeCloseTo(1 / 5);
  });

  it('returns zero rates for empty project', async () => {
    const stats = await getAdaptiveFeedbackStats(db, 'proj_empty');
    expect(stats.overall.total).toBe(0);
    expect(stats.overall.acceptRate).toBe(0);
    expect(stats.overall.editRate).toBe(0);
    expect(stats.overall.rejectRate).toBe(0);
    expect(stats.byInferenceType).toEqual({});
  });
});
