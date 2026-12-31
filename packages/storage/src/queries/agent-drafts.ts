/**
 * Agent Drafts Queries
 *
 * CRUD operations for agent drafts using Drizzle ORM.
 */

export type AgentDraftStatus = 'ephemeral' | 'adopted' | 'superseded';

export interface CreateAgentDraftInput {
  projectId: string;
  conversationId: string;
  baseCommitHash?: string;
  turnAnchorHash?: string;
  bridgeId: string;
  bridgePayload: unknown;
  mustHave?: unknown[];
  mustntHave?: unknown[];
  llmConfig: unknown;
  text: string;
}

export interface ListAgentDraftsOptions {
  projectId: string;
  status?: AgentDraftStatus;
  limit?: number;
  offset?: number;
}
