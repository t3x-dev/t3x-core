import { type ContentBlock, sha256 } from '@t3x-dev/core';
import {
  type AnyDB,
  ConflictError,
  conversations,
  drafts,
  insertConversation,
  insertTurn,
  NotFoundError,
  transactSourceIngestion,
  turns,
  updateDraft,
  type WorkspaceOwner,
  workspaceChatThreads,
} from '@t3x-dev/storage';
import type { ActorRef } from '@t3x-dev/transition';
import { and, eq } from 'drizzle-orm';

interface ChatMessage {
  request_id: string;
  content: string;
  conversation_id?: string;
  title?: string;
  folder_id?: string;
  folder_name?: string;
  if_revision?: number;
  content_blocks?: ContentBlock[];
}

/** A request receipt, the conversation, its Workspace source and the user Turn commit together. */
export function saveWorkspaceChatMessage(
  db: AnyDB,
  projectId: string,
  workspaceId: string,
  owner: WorkspaceOwner | null,
  actor: ActorRef,
  message: ChatMessage
) {
  return db.transaction(async (transaction) => {
    const tx: AnyDB = transaction;
    const [workspace] = await tx
      .select({
        id: drafts.id,
        state: drafts.workspaceStateJson,
        revision: drafts.revision,
      })
      .from(drafts)
      .where(
        and(
          eq(drafts.projectId, projectId),
          eq(drafts.workspaceId, workspaceId),
          owner ? eq(drafts.ownerPrincipalKind, owner.kind) : undefined,
          owner ? eq(drafts.ownerPrincipalId, owner.id) : undefined
        )
      )
      .for(message.conversation_id ? 'share' : 'no key update');
    if (!workspace?.state) throw new NotFoundError(workspaceId);
    const state = workspace.state;
    const sources = Array.isArray(state.sourceBundle) ? state.sourceBundle : [];
    let workspaceRevision = workspace.revision;
    const { request_id, if_revision, ...payload } = message;
    const key = {
      projectId,
      actorId: JSON.stringify(['workspace-chat', workspace.id, actor.kind, actor.id]),
      requestId: request_id,
    };
    const receipt = await transactSourceIngestion(tx, key, sha256(payload), async (writeTx) => {
      let conversationId = message.conversation_id;
      if (conversationId) {
        const [existing] = await writeTx
          .select({ id: conversations.conversationId })
          .from(conversations)
          .where(
            and(
              eq(conversations.projectId, projectId),
              eq(conversations.conversationId, conversationId)
            )
          )
          .for('update');
        if (!existing) throw new NotFoundError(conversationId);
        const linkedSource = sources.some(
          (source) => source?.type === 'chat' && source.conversationId === conversationId
        );
        if (!linkedSource) {
          const [membership] = await writeTx
            .select({ id: workspaceChatThreads.conversationId })
            .from(workspaceChatThreads)
            .where(
              and(
                eq(workspaceChatThreads.draftId, workspace.id),
                eq(workspaceChatThreads.conversationId, conversationId)
              )
            );
          if (!membership) throw new NotFoundError(conversationId);
        }
      } else {
        if (if_revision !== undefined && workspace.revision !== if_revision)
          throw new ConflictError(workspace.id, if_revision);
        const conversation = await insertConversation(writeTx, {
          projectId,
          title: message.title ?? 'New conversation',
          owner,
          metadata: {
            workspace_id: workspaceId,
            ...(message.folder_id
              ? {
                  workspace_folder_id: message.folder_id,
                  workspace_folder_name: message.folder_name,
                }
              : {}),
          },
        });
        conversationId = conversation.conversationId;
        const source = {
          id: `chat:${conversationId}`,
          type: 'chat',
          title: 'Compose assistant',
          conversationId,
        };
        const saved = await updateDraft(
          writeTx,
          workspace.id,
          {
            workspace_state: {
              ...state,
              sourceBundle: [...sources, source],
              updatedAt: new Date().toISOString(),
            },
          },
          workspace.revision
        );
        workspaceRevision = saved.revision;
      }
      await writeTx
        .insert(workspaceChatThreads)
        .values({ draftId: workspace.id, conversationId })
        .onConflictDoNothing();
      const turn = await insertTurn(writeTx, {
        projectId,
        conversationId,
        role: 'user',
        content: message.content,
        content_blocks: message.content_blocks,
      });
      return { conversation_id: conversationId, turn_hash: turn.turnHash };
    });
    const { turn_hash, conversation_id } = receipt.result;
    if (typeof turn_hash !== 'string' || typeof conversation_id !== 'string')
      throw new NotFoundError(workspaceId);
    const [confirmed] = await tx
      .select({ turn: turns })
      .from(turns)
      .innerJoin(
        workspaceChatThreads,
        eq(turns.conversationId, workspaceChatThreads.conversationId)
      )
      .where(
        and(
          eq(turns.projectId, projectId),
          eq(turns.turnHash, turn_hash),
          eq(turns.conversationId, conversation_id),
          eq(workspaceChatThreads.draftId, workspace.id)
        )
      );
    if (!confirmed) throw new NotFoundError(workspaceId);
    return { turn: confirmed.turn, workspaceRevision };
  });
}
