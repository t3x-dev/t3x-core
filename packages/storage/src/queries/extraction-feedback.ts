/**
 * Extraction Feedback Queries (Anchoring L4)
 *
 * CRUD operations for user feedback on extraction proposals.
 * Tracks accept/reject/edit/undo per SemanticPoint for adaptive calibration.
 */

import { eq } from 'drizzle-orm';
import type { AnyDB } from '../adapters';
import { extractionFeedback } from '../schema-extraction-feedback';

/**
 * Aggregate feedback stats formatted for the adaptive learning API response.
 *
 * Returns per-inference-type totals (accepted, edited, rejected) and overall rates.
 */
export interface AdaptiveFeedbackStats {
  byInferenceType: Record<
    string,
    { total: number; accepted: number; edited: number; rejected: number }
  >;
  overall: {
    total: number;
    acceptRate: number;
    editRate: number;
    rejectRate: number;
  };
}

export async function getAdaptiveFeedbackStats(
  db: AnyDB,
  projectId: string
): Promise<AdaptiveFeedbackStats> {
  const rows = await db
    .select()
    .from(extractionFeedback)
    .where(eq(extractionFeedback.projectId, projectId));

  const byType: Record<
    string,
    { total: number; accepted: number; edited: number; rejected: number }
  > = {};

  let totalAccepted = 0;
  let totalEdited = 0;
  let totalRejected = 0;

  for (const row of rows) {
    const t = row.inferenceType ?? 'unknown';
    if (!byType[t]) byType[t] = { total: 0, accepted: 0, edited: 0, rejected: 0 };
    byType[t].total += 1;

    // Map actions: accept/undo→accepted, edit→edited, reject/dismiss→rejected
    if (row.action === 'accept') {
      byType[t].accepted += 1;
      totalAccepted += 1;
    } else if (row.action === 'edit') {
      byType[t].edited += 1;
      totalEdited += 1;
    } else if (row.action === 'reject') {
      byType[t].rejected += 1;
      totalRejected += 1;
    }
    // 'undo' is excluded from rate calculations (it's a retraction, not a judgment)
  }

  const total = totalAccepted + totalEdited + totalRejected;
  return {
    byInferenceType: byType,
    overall: {
      total,
      acceptRate: total > 0 ? totalAccepted / total : 0,
      editRate: total > 0 ? totalEdited / total : 0,
      rejectRate: total > 0 ? totalRejected / total : 0,
    },
  };
}
