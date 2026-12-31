/**
 * Auto-commit evaluator for Knowledge Autopilot.
 *
 * Pure functions — no DB, no IO, no side effects.
 */

export interface AutopilotConfig {
  /** Master toggle for auto-commit */
  enabled: boolean;
  /** Minimum qualifying nodes to trigger commit (default 1) */
  min_nodes: number;
  /** Also create a leaf on auto-commit (default false) */
  auto_create_leaf: boolean;
  /** Branch for auto-commits (default 'main') */
  target_branch: string;
}

export const DEFAULT_AUTOPILOT_CONFIG: AutopilotConfig = {
  enabled: false,
  min_nodes: 1,
  auto_create_leaf: false,
  target_branch: 'main',
};
