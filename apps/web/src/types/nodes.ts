// ============================================
// Anchor Types (P2 Implementation)
// ============================================

/**
 * Anchor type - categorizes the semantic meaning of an anchor candidate
 * Matches API's anchor candidate types from Ring 1 extraction
 */
export type AnchorType =
  | 'number' // Pure numbers: "100", "2025"
  | 'money' // Currency: "$5000", "100 USD"
  | 'duration' // Time periods: "30 days", "2 weeks"
  | 'percent' // Percentages: "15%", "3.5%"
  | 'date' // Dates: "November", "2025-01-08"
  | 'entity' // Named entities: "Bangkok", "Google"
  | 'term' // Important terms/keywords
  | 'phrase'; // Multi-token phrases

/**
 * Anchor constraint - user's choice for how this anchor should be treated
 * in downstream processing (generation, validation, etc.)
 * Accepts both camelCase (UI) and snake_case (API v1.1) formats.
 */
export type AnchorConstraint =
  | 'mustHave'
  | 'must_have' // Must include this anchor
  | 'mustntHave'
  | 'mustnt_have' // Must exclude this anchor
  | 'preferred';

/**
 * Confirmed anchor - user has clicked and confirmed this anchor
 * Stored within a node context for precise auditing
 *
 * Position fields have different semantics depending on context:
 *
 * **API storage (after commit):**
 * - start/end: Relative position within node
 * - globalStart/globalEnd: Computed from node.startChar + start/end
 *
 * **UI layer (during staging, before commit):**
 * - start/end: May temporarily hold GLOBAL positions (same as globalStart/globalEnd)
 * - globalStart/globalEnd: Global positions for UI rendering
 * - When committing, handleCommit converts to node-relative positions
 *
 * When rendering, always use globalStart/globalEnd if present.
 * The start/end fields are authoritative only after API round-trip.
 */
export interface ConfirmedAnchor {
  id: string;
  text: string;
  /** Position within node (relative after API storage, may be global during staging) */
  start: number;
  /** Position within node (relative after API storage, may be global during staging) */
  end: number;
  type: AnchorType;
  constraint: AnchorConstraint;
  /** Global start position (for UI rendering) - authoritative for positioning */
  globalStart?: number;
  /** Global end position (for UI rendering) - authoritative for positioning */
  globalEnd?: number;
}

/**
 * ContentNode with its confirmed anchors
 * Provides the node context for anchor display and auditing
 */
export interface NodeWithAnchors {
  nodeId: string; // Ring 3 segment ID
  text: string; // ContentNode original text
  startChar: number; // Position in source text (global)
  endChar: number;
  anchors: ConfirmedAnchor[];
}

/**
 * Commit-level anchor storage
 * Persisted in commit for auditing and playback
 */
export interface CommitAnchors {
  inputTextHash: string; // SHA-256 of source text for validation
  nodes: NodeWithAnchors[];
}
