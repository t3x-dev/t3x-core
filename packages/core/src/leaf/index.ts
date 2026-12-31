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
  LeafTemplate,
  TemplateVariable,
  // Template types
  TemplateVariableName,
} from './types';
export {
  // Template constants
  TEMPLATE_VARIABLE_NAMES,
} from './types';
// ═══════════════════════════════════════════════════════════════════════════
// Validation Exports (VAL-* adds here)
// ═══════════════════════════════════════════════════════════════════════════
export { generateAssertionId } from './validate-constraints';
