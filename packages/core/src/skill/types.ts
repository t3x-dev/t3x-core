export interface SkillPolicyIssue {
  code: string;
  path: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface SkillPolicyResult {
  valid: boolean;
  ready: boolean;
  errors: SkillPolicyIssue[];
  gaps: SkillPolicyIssue[];
}

export interface SkillPolicyRelation {
  type: string;
  from: string;
  to: string;
}
