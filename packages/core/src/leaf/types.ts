import type { LeafType } from '../types';

// ═══════════════════════════════════════════════════════════════════════════
// Template Types (Template System)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Supported template variable names.
 * These are the built-in variables that can be used in templates.
 */
export const TEMPLATE_VARIABLE_NAMES = [
  'knowledge', // raw knowledge item array
  'formattedKnowledge', // formatted knowledge (YAML-like)
  'formattedSemanticPoints', // selected semantic points
  'requires', // require constraint array
  'excludes', // exclude constraint array
  'formattedConstraints', // formatted constraint text
  'leafTitle', // leaf title
  'leafType', // leaf type
  'additionalInstructions', // extra instructions
  'typeInstructions', // type-specific instructions (backward compatible)
] as const;

export type TemplateVariableName = (typeof TEMPLATE_VARIABLE_NAMES)[number];

/**
 * Definition of a template variable.
 * Describes what a variable represents and whether it's required.
 */
export interface TemplateVariable {
  /** Variable name, e.g., "nodes" */
  name: TemplateVariableName;

  /** Human-readable description */
  description: string;

  /** Whether this variable is required */
  required: boolean;

  /** Default value if not provided */
  defaultValue?: string;
}

/**
 * A template for generating leaf output.
 * Templates define the structure of prompts with variable placeholders.
 */
export interface LeafTemplate {
  /** Unique template identifier, e.g., "tweet_default" */
  id: string;

  /** The leaf type this template is for */
  type: LeafType;

  /** Display name, e.g., "Twitter Standard Template" */
  name: string;

  /** Template description */
  description: string;

  /** System prompt template with {{variable}} placeholders */
  systemPrompt: string;

  /** User prompt template with {{variable}} placeholders */
  userPrompt: string;

  /** Variables used by this template */
  variables: TemplateVariable[];
}
