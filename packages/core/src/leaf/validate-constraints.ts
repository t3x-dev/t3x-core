/**
 * Leaf Constraint Validation
 *
 * Validates generated output against constraints (REQUIRE/EXCLUDE).
 * Supports both exact string matching and semantic similarity.
 *
 * Validation Rules:
 * ┌────────────┬────────────┬─────────────────────────────────┬───────────┐
 * │ Constraint │ Match Mode │ Rule                            │ Threshold │
 * ├────────────┼────────────┼─────────────────────────────────┼───────────┤
 * │ REQUIRE    │ exact      │ Case-insensitive substring      │ -         │
 * │ REQUIRE    │ semantic   │ Cosine similarity               │ >= 0.85   │
 * │ EXCLUDE    │ exact      │ String must NOT appear          │ -         │
 * │ EXCLUDE    │ semantic   │ Cosine similarity               │ < 0.70    │
 * └────────────┴────────────┴─────────────────────────────────┴───────────┘
 *
 * Owner: VAL-* track
 */

import { nanoid } from 'nanoid';
import { ID_PREFIXES } from '../types';

// ═══════════════════════════════════════════════════════════════════════════
// ID Generation
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Generate a unique assertion ID with ast_ prefix.
 *
 * @returns Assertion ID in format "ast_" + nanoid(12)
 */
export function generateAssertionId(): string {
  return `${ID_PREFIXES.assertion}${nanoid(12)}`;
}
