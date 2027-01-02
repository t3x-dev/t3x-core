/**
 * API client types - aligned with @t3x-dev/storage schema
 */

import type { ConversationVisibility, RepositoryProfile } from '@t3x-dev/api-client';
import type { ExtractionStyleConfig } from '@t3x-dev/core';

// Re-export external types used by consumers
export type { ExtractionStyleConfig, Pin } from '@t3x-dev/core';

// ============================================================================
// Project types
// ============================================================================

export type ProjectVisibility = 'private' | 'unlisted' | 'public';
export type ProjectPublicReading = 'introduction' | 'values' | 'all';
export type ProjectPublicIssues = 'off' | 'members' | 'everyone';

export interface Project {
  last_change?: { message: string | null; at: string; changed_paths?: string[] } | null;
  fields_count?: number | null;
  repository_profile?: RepositoryProfile;
  can_edit?: boolean;
  can_manage_agent_access?: boolean;
  started_from?: import('@t3x-dev/api-client').Project['started_from'];
  can_delete?: boolean;
  deleted_at?: string | null;
  can_restore?: boolean;
  can_permanently_delete?: boolean;
  namespace?: string | null;
  namespace_id?: string | null;
  canonical_path?: string | null;
  path_status?: 'ready' | 'pending_migration';
  project_id: string;
  name: string;
  visibility: ProjectVisibility;
  created_at: string;
  conversations_count?: number;
  turns_count?: number;
  commits_count?: number;
  branches_count?: number;
  outputs_count?: number;
  default_provider?: string | null;
  default_model?: string | null;
  extraction_style?: ExtractionStyleConfig | null;
  metadata?: Record<string, unknown>;
}

export interface ProjectDetail extends Project {
  public_reading?: ProjectPublicReading;
  public_issues?: ProjectPublicIssues;
  stats?: {
    conversations_count: number;
    turns_count: number;
    commits_count: number;
  };
}

// ============================================================================
// Conversation types
// ============================================================================

export interface Conversation {
  conversation_id: string;
  project_id: string;
  title?: string;
  parent_commit_hash?: string;
  committed_as?: string | null;
  committed_at?: string | null;
  has_pending_changes?: boolean;
  position_x?: number;
  position_y?: number;
  created_at: string;
  last_message_at?: string | null;
  turns_count?: number;
  provider?: string | null;
  model?: string | null;
  metadata?: Record<string, unknown> | null;
  /** Left out by servers older than conversation links. */
  visibility?: ConversationVisibility;
}

// ============================================================================
// Turn types
// ============================================================================

export interface Turn {
  turn_hash: string;
  project_id: string;
  conversation_id: string;
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: string;
  parent_turn_hash?: string;
  language?: string;
  rings?: Record<string, unknown> | null;
  content_blocks?: unknown[] | null;
  created_at: string;
}

export interface TurnDetail extends Turn {
  // Legacy ring data (if present in DB) — ring extraction has been retired
  rings: Record<string, unknown> | null;
}

// ============================================================================
// Branch types
// ============================================================================

export interface Branch {
  branch_id: string;
  name: string;
  project_id?: string;
  parent_branch?: string | null;
  head_commit_hash?: string | null;
  description?: string | null;
  is_current: boolean;
  rules?: BranchRules;
  created_at: string;
  updated_at: string;
}

/** Per-branch rules. Each key is one rule kind; more kinds are added alongside `commit`. */
export interface BranchRules {
  commit: {
    /** Changes come in through a pull request. Another reviewer always needs one. */
    require_pull_request: boolean;
    require_independent_review: boolean;
    source: 'default' | 'preset' | 'custom';
  };
}

export interface BranchRulesUpdate {
  commit?: { require_pull_request?: boolean; require_independent_review?: boolean };
}

// ============================================================================
// List response types
// ============================================================================

export interface ProjectListData {
  status?: 'deleted';
  projects: Project[];
  limit: number;
  offset: number;
}

export interface ConversationListData {
  conversations: Conversation[];
  limit: number;
  offset: number;
}

export interface TurnListData {
  turns: Turn[];
  limit: number;
  offset: number;
}

export interface BranchListData {
  branches: Branch[];
  limit: number;
  offset: number;
}

// ============================================================================
// API Response wrapper
// ============================================================================

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
  };
}

// ============================================================================
// LLM types
// ============================================================================
// Provider types — definitions live in `@/types/providers` so components
// can depend on them without crossing the v2 components → infrastructure
// boundary. Re-exported here so existing infrastructure callers don't change.
// ============================================================================

export type {
  LLMModelInfo,
  LLMModelsResponse,
  LLMProviderInfo,
  LocalProviderAlias,
  LocalProviderClientId,
  LocalProviderCredentialInput,
  LocalProviderId,
  LocalProviderKeySource,
  LocalProviderStatus,
  LocalProviderTestStatus,
} from '@/types/providers';
