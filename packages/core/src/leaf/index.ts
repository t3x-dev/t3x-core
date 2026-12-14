/**
 * Leaf Module - Generation and Validation for Leaf Outputs
 *
 * This module provides functionality for:
 * - Building prompts from commits and leaves
 * - Generating leaf outputs via LLM
 * - Validating outputs against constraints
 *
 * File Ownership:
 * ┌─────────────────────────────┬─────────────┬─────────────┐
 * │ File                        │ GEN-* Owner │ VAL-* Owner │
 * ├─────────────────────────────┼─────────────┼─────────────┤
 * │ types.ts                    │ SHARED      │ SHARED      │
 * │ build-prompt.ts             │ ✓           │ ✗           │
 * │ generate.ts                 │ ✓           │ ✗           │
 * │ validate-constraints.ts     │ ✗           │ ✓           │
 * │ index.ts                    │ Add exports │ Add exports │
 * └─────────────────────────────┴─────────────┴─────────────┘
 *
 */

// ═══════════════════════════════════════════════════════════════════════════
// Generation Exports (GEN-* adds here)
// ═══════════════════════════════════════════════════════════════════════════
export type { BuildPromptWithTemplateOptions } from './build-prompt';
export {
  buildLeafPrompt,
  buildLeafPromptAuto,
  buildLeafPromptWithTemplate,
  buildSystemPrompt,
  formatConstraints,
  getTypeInstructions,
} from './build-prompt';
export type { LeafSemanticPoint } from './semantic-points';
export {
  deriveLeafSemanticPoints,
  formatSelectedSemanticPoints,
  getIncludedLeafSemanticPoints,
} from './semantic-points';
export type { RenderTemplateOptions } from './template';
export {
  buildTemplateContext,
  // Template utilities
  parseTemplateVariables,
  previewTemplate,
  // Template rendering
  renderTemplate,
  renderTemplateString,
  validateTemplateSyntax,
} from './template';
// ═══════════════════════════════════════════════════════════════════════════
// Template Exports (Template System)
// ═══════════════════════════════════════════════════════════════════════════
export {
  articleDefaultTemplate,
  // Registry and helpers
  DEFAULT_TEMPLATES,
  emailDefaultTemplate,
  getAllDefaultTemplates,
  getDefaultTemplate,
  linkedinDefaultTemplate,
  redditDefaultTemplate,
  slackDefaultTemplate,
  threadsDefaultTemplate,
  // Individual default templates
  tweetDefaultTemplate,
} from './templates';
// ═══════════════════════════════════════════════════════════════════════════
// Type Exports (SHARED - frozen contract)
// ═══════════════════════════════════════════════════════════════════════════
export type {
  // Generation types
  BuildPromptOptions,
  BuiltPrompt,
  ConstraintCheckResult,
  LeafTemplate,
  RenderedTemplate,
  // Semantic threshold override type
  SemanticThreshold,
  TemplateContext,
  TemplateVariable,
  // Template types
  TemplateVariableName,
  // Validation types
  ValidateOptions,
  ValidationResult,
} from './types';
export {
  SEMANTIC_EXCLUDE_THRESHOLD,
  // Shared constants
  SEMANTIC_REQUIRE_THRESHOLD,
  // Template constants
  TEMPLATE_VARIABLE_NAMES,
  TEMPLATE_VARIABLES,
} from './types';
// ═══════════════════════════════════════════════════════════════════════════
// Validation Exports (VAL-* adds here)
// ═══════════════════════════════════════════════════════════════════════════
export {
  generateAssertionId,
  validateConstraints,
  validateConstraintsExactOnly,
  validateExcludeExact,
  validateExcludeSemantic,
  validateRequireExact,
  validateRequireSemantic,
} from './validate-constraints';
