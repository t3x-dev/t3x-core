export function parseJsonOrNull(text: string | null): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export function toProjectReadModel(project: {
  projectId: string;
  name: string;
  ownerId: string | null;
  createdAt: Date;
  defaultProvider: string | null;
  defaultModel: string | null;
  metadataJson: string | null;
  extractionStyle: unknown;
}) {
  return {
    kind: 'project' as const,
    project_id: project.projectId,
    name: project.name,
    owner_id: project.ownerId ?? null,
    created_at: project.createdAt.toISOString(),
    default_provider: project.defaultProvider ?? null,
    default_model: project.defaultModel ?? null,
    metadata: parseJsonOrNull(project.metadataJson ?? null),
    extraction_style: project.extractionStyle ?? null,
  };
}

export function toConversationReadModel(conversation: {
  conversationId: string;
  projectId: string;
  title: string | null;
  alias: string | null;
  parentCommitHash: string | null;
  positionX: number | null;
  positionY: number | null;
  createdAt: Date;
  metadataJson: string | null;
  provider: string | null;
  model: string | null;
}) {
  return {
    kind: 'conversation' as const,
    conversation_id: conversation.conversationId,
    project_id: conversation.projectId,
    title: conversation.title,
    alias: conversation.alias,
    parent_commit_hash: conversation.parentCommitHash,
    position_x: conversation.positionX,
    position_y: conversation.positionY,
    created_at: conversation.createdAt.toISOString(),
    metadata: parseJsonOrNull(conversation.metadataJson),
    provider: conversation.provider,
    model: conversation.model,
  };
}
