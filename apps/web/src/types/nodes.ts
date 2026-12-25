// Clause (node) status in Manage mode
export type ClauseStatus = 'neutral' | 'keep' | 'discard';

// Keyword constraint type
export type KeywordConstraintType = 'must_have' | 'mustnt_have' | 'neutral';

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
  | 'preferred'; // Prefer to include (soft constraint)

/**
 * Anchor candidate for UI display (camelCase version of ApiAnchorCandidate)
 * These are the candidates extracted from Ring 1 that can be confirmed by users
 */
export interface AnchorCandidate {
  text: string;
  type: AnchorType;
  startChar: number; // Global position in source text
  endChar: number;
  source: 'token' | 'entity' | 'phrase';
}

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

// Individual clause/node with its status
export interface Clause {
  id: string;
  text: string;
  status: ClauseStatus;
  keywords: Keyword[];
}

// Individual keyword with constraint info
export interface Keyword {
  id: string;
  text: string;
  constraint: KeywordConstraintType;
}

// Conversation constraints (output of Manage mode)
export interface ConversationConstraints {
  clauses: Clause[];
  must_have: string[];
  mustnt_have: string[];
}

// ============================================
// New: Free-form text selection types
// ============================================

// A single token (word/punctuation) in the source text
export interface TextToken {
  id: string;
  text: string;
  index: number; // Position in the token array
  charStart: number; // Character offset in original text (inclusive)
  charEnd: number; // Character offset in original text (exclusive)
}

// A selected range - defined by start and end token indices
export interface TextSelection {
  id: string;
  startIndex: number; // Inclusive
  endIndex: number; // Inclusive
  type: 'include' | 'exclude'; // include = light green, exclude = light red
}

// A keyword marker within a selection (dark green)
export interface KeywordMarker {
  id: string;
  tokenIndex: number; // Which token is marked as keyword
  constraint: 'must_have' | 'mustnt_have';
}

// Turn boundary for conversation source (UI display only)
export interface TurnBoundary {
  role: 'user' | 'assistant';
  startTokenIndex: number; // Start token index of this turn (inclusive)
  endTokenIndex: number; // End token index of this turn (inclusive)
}

// Source text block with all user selections
export interface SourceTextBlock {
  id: string;
  originalText: string; // The full original text
  tokens: TextToken[]; // Tokenized text
  selections: TextSelection[]; // User-selected ranges (light green)
  keywords: KeywordMarker[]; // Marked keywords within selections (dark green)

  // Source node information
  sourceNodeId?: string; // Source node ID (unit ID)
  sourceNodeType?: 'unit'; // Source node type (always unit now)
  sourceNodeTitle?: string; // Display title

  // Turn boundaries for conversation type (UI display only)
  // Defines which token ranges belong to which role
  turnBoundaries?: TurnBoundary[];
}
