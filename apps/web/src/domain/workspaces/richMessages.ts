import {
  type WorkspaceAuthoringAction,
  type WorkspaceAuthoringView,
  type WorkspaceChatBlock,
  WorkspaceChatBlockSchema,
  type WorkspaceRichMessage,
  WorkspaceRichMessageSchema,
} from '@t3x-dev/api-client';

import { draftStructureRows } from './draftStructure';

// A duplicate key is ambiguous. Don't bind either row, including in search.
export function chatFields(current: unknown) {
  const rows = draftStructureRows(current);
  const seen = new Set<string>();
  const ambiguous = new Set<string>();
  for (const { path } of rows) {
    if (seen.has(path)) ambiguous.add(path);
    seen.add(path);
  }
  const fields = rows.filter(({ path }) => path && !ambiguous.has(path));
  const displayPaths: string[] = [];
  let remaining = 1600;
  for (const { path } of fields) {
    if (path.length > 200 || path.length > remaining) continue;
    displayPaths.push(path);
    remaining -= path.length;
    if (displayPaths.length === 40 || !remaining) break;
  }
  return { fields, displayPaths };
}

export interface ChatScope {
  projectId: string;
  workspaceId: string;
}

export type ProposalBlock = Extract<WorkspaceChatBlock, { kind: 'proposal' }>;
export interface Reply {
  subject?: WorkspaceRichMessage;
  block?: WorkspaceChatBlock;
  warnings?: string[];
  unavailable?: boolean;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

// Transcripts, including old client-created turns, are untrusted. An operation
// is a pointer for a fresh read. It is never itself evidence of publication.
function operationBlocks(operations: unknown, legacy: boolean) {
  const blocks: { block: WorkspaceChatBlock; warnings?: string[] }[] = [];
  if (!Array.isArray(operations)) return blocks;
  for (const entry of operations) {
    const op = record(entry);
    if (
      op?.type !== 'operation' ||
      (op.status !== 'completed' && !(legacy && op.status === undefined))
    )
      continue;
    const result = record(op.result);
    if (!result || (result.operationId !== undefined && result.operationId !== op.operationId))
      continue;
    let candidate: unknown;
    if (
      op.name === 'askClarification' &&
      (result.status === 'awaiting_answer' || (legacy && result.status === undefined))
    )
      candidate = { kind: 'input', question: result.question };
    else if (
      op.name === 'requestProposal' &&
      result.status === 'candidate' &&
      (result.kind === 'content' || (legacy && result.kind === undefined))
    )
      candidate = {
        kind: 'proposal',
        transitionId: result.transitionId,
        operationId: op.operationId,
      };
    else continue;
    const parsed = WorkspaceChatBlockSchema.safeParse(candidate);
    if (!parsed.success) continue;
    // The operation may warn about restoring a superseded value. That context is
    // absent from the generation preview. Keep it as plain text on this turn only.
    const warnings =
      parsed.data.kind === 'proposal' && op.status === 'completed' && Array.isArray(result.warnings)
        ? result.warnings
            .filter((warning): warning is string => typeof warning === 'string' && !!warning.trim())
            .slice(-8)
            .map((warning) => warning.slice(0, 600))
        : [];
    blocks.push({ block: parsed.data, ...(warnings.length ? { warnings } : {}) });
  }
  return blocks;
}

export function readReply(rings: unknown, scope: ChatScope): Reply {
  const transcript = record(record(rings)?.workspace_assistant);
  if (!transcript) return {};
  const legacy = !('richMessage' in transcript);
  const blocks = operationBlocks(transcript.operations, legacy);
  // Never reinterpret an unknown new format as an actionable legacy message.
  if (legacy) return blocks.length > 1 ? { unavailable: true } : (blocks[0] ?? {});
  const subject = WorkspaceRichMessageSchema.safeParse(transcript.richMessage).data;
  if (
    !subject ||
    subject.projectId !== scope.projectId ||
    subject.workspaceId !== scope.workspaceId
  )
    return { unavailable: true };
  const block = subject.block;
  if (block?.kind === 'proposal' || block?.kind === 'input') {
    const saved = blocks[0];
    if (blocks.length !== 1 || !saved || JSON.stringify(block) !== JSON.stringify(saved.block))
      return { unavailable: true };
    return { subject, ...saved };
  }
  return { subject, block };
}

// Content revisions can restart even if the branch still points at the same commit.
export function sameDraft(
  subject: WorkspaceRichMessage | WorkspaceAuthoringView | undefined,
  view: WorkspaceAuthoringView
) {
  if (!subject) return true;
  const basis = 'basis' in subject ? subject.basis : subject;
  return (
    subject.compositionRevision === view.compositionRevision &&
    basis.contentEpoch === view.basis.contentEpoch &&
    basis.baseDigest === view.basis.baseDigest &&
    basis.refHead === view.basis.refHead
  );
}

export function savedAction(block: ProposalBlock, actions: WorkspaceAuthoringAction[]) {
  return actions.find((action) => action.generation?.transitionId === block.transitionId);
}

export function proposalForTurn(
  reply: Reply | undefined,
  view: WorkspaceAuthoringView,
  revision: number,
  actions: WorkspaceAuthoringAction[]
) {
  const block = reply?.block;
  if (block?.kind !== 'proposal' || savedAction(block, actions)) return;
  if (
    !sameDraft(reply?.subject, view) ||
    (reply?.subject && reply.subject.workspaceRevision !== revision)
  )
    return;
  const pending = view.pendingCandidates?.find(
    (entry) => entry.transitionId === block.transitionId
  );
  if (pending && (pending.status !== 'candidate' || pending.workspaceRevision !== revision)) return;
  // A newly streamed candidate may arrive before the next polling read.
  // Legacy history has no version envelope. Require current server membership.
  if (!reply?.subject && !pending) return;
  return block;
}
