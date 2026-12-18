import {
  attachedImageFile,
  attachmentContentBlocks,
  type TurnAttachment,
} from '@/domain/conversations/turnAttachments';
import {
  deriveConversationTitleFromMessage,
  isPlaceholderConversationTitle,
} from '@/domain/conversationTitle';
import { ApiError } from '@/infrastructure/core';
import { uploadDocumentMaterial } from '@/infrastructure/materials';
import { getSharedApiClient } from '@/infrastructure/sharedApiClient';
import type { WorkspaceAssistantContext } from '@/infrastructure/workspaceAssistant';
import {
  saveWorkspaceChatMessage,
  type WorkspaceChatMessageRequest,
} from '@/infrastructure/workspaceChatMessages';
import type { AttachedImage } from '@/types/generation';
import type { SourceThreadSession } from './sourceThreadSession';

export interface SendMessageOptions {
  confirmedSettingsId?: string;
  images?: AttachedImage[];
  files?: File[];
}

// Persisted in the tab's workspace session. Keep existing records replayable.
export interface PendingWorkspaceMessage {
  localId: string;
  text: string;
  originalInput?: string;
  request: WorkspaceChatMessageRequest;
  options?: SendMessageOptions;
  uploaded: TurnAttachment[];
  notSent?: boolean;
  revisionConflict?: boolean;
  rejected?: boolean;
}

export function prepareMessage(input: {
  raw: string;
  options?: SendMessageOptions;
  conversationId?: string;
  revision: number;
  title?: string;
  folder?: { id: string; name: string };
}): PendingWorkspaceMessage | undefined {
  const { raw, options, conversationId, title, folder } = input;
  const text =
    raw.trim() ||
    (options?.images?.length ? 'Attached image' : options?.files?.length ? 'Attached file' : '');
  if (!text) return;
  const id = crypto.randomUUID();
  return {
    localId: id,
    text,
    ...(raw !== text ? { originalInput: raw } : {}),
    options,
    uploaded: [],
    notSent: true,
    request: {
      request_id: id,
      content: text,
      ...(conversationId
        ? { conversation_id: conversationId }
        : {
            title:
              title?.trim() && !isPlaceholderConversationTitle(title)
                ? title
                : deriveConversationTitleFromMessage(text),
            if_revision: input.revision,
            ...(folder ? { folder_id: folder.id, folder_name: folder.name } : {}),
          }),
    },
  };
}

export function canWithdraw(message: PendingWorkspaceMessage) {
  return !!(message.notSent || message.rejected);
}

export function pendingInfo(message: PendingWorkspaceMessage | null) {
  if (!message) return null;
  return {
    text: message.text,
    canWithdraw: canWithdraw(message),
    attachments: [
      ...(message.options?.files ?? []).map((file) => file.name),
      ...(message.options?.images ?? []).map(() => 'Attached image'),
    ],
  };
}

// Only a definitive rejection permits replacement or withdrawal. A lost
// response is retried with the original command and uploaded material IDs.
export async function dispatchWorkspaceMessage(
  message: PendingWorkspaceMessage,
  input: {
    projectId: string;
    context: WorkspaceAssistantContext;
    session: SourceThreadSession | undefined;
    setPending: (message: PendingWorkspaceMessage | null) => void;
    assertOwner: () => void;
  }
) {
  const { projectId, session, setPending, assertOwner, context } = input;
  const { workspaceId } = context;
  let pending = message;
  const { files, images } = pending.options ?? {};
  try {
    if (pending.revisionConflict && !pending.request.conversation_id) {
      const { workspace } = await getSharedApiClient().workspaces.get(projectId, workspaceId);
      assertOwner();
      if (workspace.revision === undefined) throw new Error('Workspace revision is unavailable.');
      pending = {
        ...pending,
        revisionConflict: false,
        request: {
          ...pending.request,
          request_id: crypto.randomUUID(),
          if_revision: workspace.revision,
        },
      };
    }
    const uploads = [
      ...(images ?? []).map((image) => ({
        kind: 'image' as const,
        file: attachedImageFile(image),
      })),
      ...(files ?? []).map((file) => ({ kind: 'file' as const, file })),
    ];
    for (const upload of uploads.slice(pending.uploaded.length)) {
      setPending(pending);
      await session?.lastWrite;
      assertOwner();
      const material = await uploadDocumentMaterial(projectId, upload.file);
      assertOwner();
      pending = {
        ...pending,
        uploaded: [
          ...pending.uploaded,
          {
            materialId: material.id,
            kind: upload.kind,
            title: upload.file.name,
            mimeType: material.mime_type ?? upload.file.type,
          },
        ],
      };
    }
    // Persist the replayable command before dispatch, including its attachments.
    if (pending.uploaded.length && !pending.request.content_blocks) {
      pending = {
        ...pending,
        request: {
          ...pending.request,
          content_blocks: attachmentContentBlocks(projectId, pending.text, pending.uploaded),
        },
      };
    }
    setPending({ ...pending, notSent: false, rejected: false });
    await session?.lastWrite;
    assertOwner();
  } catch (error) {
    assertOwner();
    setPending(pending);
    throw error;
  }
  const command = pending.request;
  let receipt;
  try {
    receipt = await saveWorkspaceChatMessage(projectId, workspaceId, command);
  } catch (error) {
    assertOwner();
    if (
      error instanceof ApiError &&
      ['CONFLICT', 'INVALID_REQUEST', 'VALIDATION_ERROR', 'FORBIDDEN', 'NOT_FOUND'].includes(
        error.code
      )
    ) {
      setPending({
        ...pending,
        notSent: false,
        rejected: true,
        revisionConflict:
          error.code === 'CONFLICT' && error.details?.reason === 'workspace_revision_mismatch',
      });
    }
    throw error;
  }
  assertOwner();
  if (
    !receipt.conversation_id ||
    !receipt.turn_hash ||
    !Number.isSafeInteger(receipt.workspace_revision) ||
    receipt.workspace_revision < 1 ||
    (receipt.role && receipt.role !== 'user') ||
    (receipt.project_id && receipt.project_id !== projectId) ||
    (command.conversation_id && command.conversation_id !== receipt.conversation_id)
  ) {
    throw new Error('The message receipt does not match this conversation.');
  }
  if (!command.conversation_id)
    context.onChatRevision?.({
      previous_workspace_revision: command.if_revision,
      workspace_revision: receipt.workspace_revision,
    });
  setPending(null);
  try {
    await session?.lastWrite;
  } catch (error) {
    assertOwner();
    setPending({ ...pending, notSent: false, rejected: false });
    throw error;
  }
  assertOwner();
  return receipt;
}
