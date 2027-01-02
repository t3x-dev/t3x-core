import type { PullRequestComment } from './pull-request-comment';

/** What an app reads of a pull request before it asks to merge. */
export interface PullRequestDetail {
  number: number;
  title: string;
  description: string;
  source_branch: string;
  target_branch: string;
  source_commit_id: string;
  target_base_commit_id: string;
  merge_draft_id: string | null;
  merge_commit_id: string | null;
  status: 'draft' | 'open' | 'checking' | 'ready' | 'blocked' | 'merged' | 'closed';
  readiness_current: boolean;
  needs_another_reviewer: boolean;
  /** The target branch has commits that the source branch does not have yet. */
  can_update_branch: boolean;
  page_path?: string;
  page_url?: string;
  checks: { id: string; kind: string; status: string; title: string; message: string | null }[];
  comments: PullRequestComment[];
}

export interface PullRequestSummary {
  number: number;
  title: string;
  source_branch: string;
  target_branch: string;
  status: PullRequestDetail['status'];
}

export interface PullRequestMergeReview {
  draft_id: string;
  decision_revision: number;
  /** Null when nobody chose yet. */
  decisions: {
    conflictResolutions: Record<string, unknown>;
    schemaResolution?: { choices: Record<string, unknown>; commands: unknown[] };
  } | null;
  /** By change id: the answer to a conflict, or only that a person looked at the change. */
  choices: Record<string, unknown> | null;
  schema_merge?: {
    /** Rules that the joined content breaks. */
    issues: {
      path: string;
      message: string;
      names: string[];
      /** Ids of the changes on both branches that the rule reads. */
      changes: string[];
      rule_from?: 'source' | 'target';
    }[];
  };
  changes: {
    id: string;
    node: string;
    path: string;
    kind: 'added' | 'removed' | 'updated' | 'reordered';
    from: 'source' | 'target' | 'both';
    conflict: boolean;
    /** Why a conflict needs a choice. */
    reason?: 'changed' | 'removed' | 'added' | 'order' | 'unnamed';
    base?: unknown;
    source?: unknown;
    target?: unknown;
    /** What names the changed list item, such as its date. */
    item?: string | number;
  }[];
}

export interface CreatePullRequestInput {
  title: string;
  description?: string;
  source_branch: string;
  target_branch: string;
  expected_source_commit_id: string;
  expected_target_commit_id: string;
}

/** The exact version that was read. The server refuses the merge when anything moved since. */
export interface MergePullRequestInput {
  expected_source_commit_id: string;
  expected_target_commit_id: string;
  expected_review: { draft_id: string; decision_revision: number; check_ids: string[] };
}
