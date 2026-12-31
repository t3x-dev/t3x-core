import { t3xSkillP0Fixtures } from '@t3x-dev/yschema';
import { describe, expect, it } from 'vitest';
import { validateSkillPolicy } from '..';

describe('validateSkillPolicy', () => {
  it('accepts the complete Skill fixture', () => {
    expect(
      validateSkillPolicy(t3xSkillP0Fixtures.validCandidateTree, t3xSkillP0Fixtures.validRelations)
    ).toEqual({ valid: true, ready: true, errors: [], gaps: [] });
  });

  it('reports cross-field readiness gaps deterministically', () => {
    const tree = structuredClone(t3xSkillP0Fixtures.validCandidateTree) as Record<string, unknown>;
    const activation = tree.activation as Record<string, unknown>;
    const instructions = tree.instructions as Record<string, Record<string, unknown>>;
    activation.should_not_trigger = [];
    instructions.verify_findings.freedom = 'low';
    instructions.verify_findings.success_criteria = [];
    tree.evals = {};

    const result = validateSkillPolicy(tree, t3xSkillP0Fixtures.validRelations);

    expect(result.valid).toBe(true);
    expect(result.ready).toBe(false);
    expect(result.gaps.map((gap) => gap.code)).toEqual([
      'SKILL_NEGATIVE_TRIGGER_REQUIRED',
      'SKILL_BEHAVIOR_EVAL_REQUIRED',
      'SKILL_NEGATIVE_TRIGGER_EVAL_REQUIRED',
      'SKILL_POSITIVE_TRIGGER_EVAL_REQUIRED',
      'SKILL_LOW_FREEDOM_VERIFICATION_REQUIRED',
    ]);
  });

  it('rejects broken workflow fallback and command check routes', () => {
    const tree = structuredClone(t3xSkillP0Fixtures.validCandidateTree) as Record<string, unknown>;
    const workflows = tree.workflows as Record<string, Record<string, unknown>>;
    const checks = tree.checks as Record<string, Record<string, unknown>>;
    workflows.review_changes.on_failure = 'fallback';
    workflows.review_changes.fallback_workflow = 'missing_workflow';
    checks.validate_review_output.command_resource = 'scripts/missing.py';

    const result = validateSkillPolicy(tree, t3xSkillP0Fixtures.validRelations);

    expect(result.valid).toBe(false);
    expect(result.errors.map((error) => error.code)).toEqual([
      'SKILL_CHECK_COMMAND_UNKNOWN',
      'SKILL_FALLBACK_WORKFLOW_UNKNOWN',
    ]);
  });
});
