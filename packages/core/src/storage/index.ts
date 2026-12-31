/**
 * Storage Module (Pure)
 *
 * Provides type definitions and pure utility functions for T3X storage.
 * For actual CRUD operations, use @t3x-dev/storage package.
 */

// Types (pure type definitions)

// Utils (pure functions - ID generation, hash computation, timestamps)
export {
  computeJCSHash,
  computeTextHash,
  computeTurnHash,
  generateAgentDraftId,
  generateBranchId,
  generateConstraintId,
  generateConversationId,
  generateDraftId,
  generateLeafId,
  generateMaterialId,
  generateMergeDraftId,
  generatePinId,
  generateProjectId,
} from './utils';
