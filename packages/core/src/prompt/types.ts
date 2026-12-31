export type PromptCompileIssueSource = 'yschema' | 'policy' | 'compile';

export interface PromptCompileIssue {
  code: string;
  path: string;
  message: string;
  source: PromptCompileIssueSource;
  blocking: boolean;
  details?: Record<string, unknown>;
}

export interface PromptPolicyResult {
  valid: boolean;
  ready: boolean;
  errors: PromptCompileIssue[];
  gaps: PromptCompileIssue[];
}

export interface PromptPolicyRelation {
  type: string;
  from: string;
  to: string;
}

export interface PromptPlaceholder {
  key: string;
  raw: string;
  start: number;
  end: number;
}

export interface PromptPlaceholderSyntaxIssue {
  offset: number;
  raw: string;
  message: string;
}

export interface PromptPlaceholderParseResult {
  placeholders: PromptPlaceholder[];
  issues: PromptPlaceholderSyntaxIssue[];
}
