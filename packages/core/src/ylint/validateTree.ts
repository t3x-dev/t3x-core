/**
 * validateTree — entry point for built-in YAML tree hygiene validation.
 *
 * Runs ylint's 4 normal-form structural hygiene checks and returns a unified
 * result with warnings.
 */

import type { SemanticContent } from '../semantic/types';
import { ylint } from './linter';
import type { LintConfig, LintWarning } from './types';

export interface ValidateTreeResult {
  /** True if no errors (warnings and info are ok). */
  valid: boolean;
  /** All ylint warnings. */
  warnings: LintWarning[];
}

export interface ValidateTreeOptions {
  /** YLint config overrides (optional). */
  lint?: Partial<LintConfig>;
}

/**
 * Validate a SemanticContent tree with ylint.
 */
export function validateTree(
  content: SemanticContent,
  options?: ValidateTreeOptions
): ValidateTreeResult {
  const { warnings } = ylint(content, options?.lint);
  return { valid: !warnings.some((warning) => warning.severity === 'error'), warnings };
}
