import * as z from 'zod';
import type { WorkspaceAuthoringAction, WorkspaceAuthoringCard } from './workspace-authoring';

/** Text suggestions only. Answering creates a normal user turn, never a command. */
export const WorkspaceClarificationSchema = z
  .object({
    question: z.string().trim().min(1).max(600),
    options: z.array(z.string().trim().min(1).max(160)).max(5),
    deferLabel: z.string().trim().min(1).max(80).optional(),
  })
  .strict();
export type WorkspaceClarification = z.infer<typeof WorkspaceClarificationSchema>;

// Text stays in the assistant turn. A single optional block names its subject.
// Values, permissions and receipts always come from the bound Workspace projection.
const identifier = z.string().min(1).max(200).regex(/\S/);
export const WorkspaceDisplayTargetSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('field'), path: z.string().min(1).max(1000) }),
  z.strictObject({ kind: z.literal('action'), actionId: identifier }),
  z.strictObject({ kind: z.literal('content') }),
  z.strictObject({ kind: z.literal('changes') }),
  z.strictObject({ kind: z.literal('activity') }),
  z.strictObject({ kind: z.literal('review') }),
]);

const githubName = z.string().regex(/^[A-Za-z0-9._-]{1,100}$/);
const githubBranch = z.string().trim().min(1).max(200);
const githubTarget = { owner: githubName, repo: githubName };

export const GitHubFileEditSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('replace'),
    path: z.string().min(1).max(500),
    // Must match exactly once, so a partial read can never overwrite a whole file.
    find: z.string().min(1).max(8000),
    replace: z.string().max(8000),
  }),
  z.strictObject({
    type: z.literal('create'),
    path: z.string().min(1).max(500),
    content: z.string().min(1).max(20_000),
  }),
]);

export const GitHubChangeSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('issue'),
    ...githubTarget,
    title: z.string().trim().min(1).max(250),
    body: z.string().max(20_000),
  }),
  z.strictObject({
    type: z.literal('comment'),
    ...githubTarget,
    number: z.number().int().positive(),
    body: z.string().trim().min(1).max(20_000),
  }),
  z.strictObject({
    type: z.literal('pull_request'),
    ...githubTarget,
    title: z.string().trim().min(1).max(250),
    body: z.string().max(20_000),
    base: githubBranch,
    head: githubBranch,
    // With files, head is a new branch made from base. Without, it already exists.
    files: z.array(GitHubFileEditSchema).max(10),
  }),
]);
export type GitHubFileEdit = z.infer<typeof GitHubFileEditSchema>;
export type GitHubChange = z.infer<typeof GitHubChangeSchema>;

export const WorkspaceChatBlockSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('display'),
    format: z.enum(['preview', 'tool']),
    target: WorkspaceDisplayTargetSchema,
  }),
  z.strictObject({ kind: z.literal('input'), question: WorkspaceClarificationSchema }),
  z.strictObject({
    kind: z.literal('proposal'),
    transitionId: identifier,
    operationId: identifier,
  }),
  // Proposed Schema changes. The Draft beside the chat reads and decides them by this id.
  z.strictObject({
    kind: z.literal('schema'),
    settingsId: identifier,
    /** What was asked for. The chat still shows it when a later proposal takes this one's place. */
    intent: z.string().max(500).optional(),
    /** The revision that storing the proposal gave the draft. */
    workspaceRevision: z.number().int().positive(),
  }),
  // A prepared change on GitHub. The server runs exactly this saved block, once, on the person's click.
  z.strictObject({ kind: z.literal('github'), change: GitHubChangeSchema }),
  // The person's own draft, ready to commit. Only their press on the card commits it.
  z.strictObject({
    kind: z.literal('draft_commit'),
    title: z.string().min(1).max(120),
    pullRequest: z.boolean(),
  }),
  // A prepared pull request. The person's own request creates it, against these exact commits.
  z.strictObject({
    kind: z.literal('pull_request'),
    title: z.string().min(1).max(200),
    description: z.string().max(4000),
    sourceBranch: identifier,
    targetBranch: identifier,
    sourceCommitId: identifier,
    targetCommitId: identifier,
    changes: z.number().int().nonnegative(),
  }),
]);

export const WorkspaceRichMessageSchema = z.strictObject({
  version: z.literal(1),
  projectId: identifier,
  workspaceId: identifier,
  workspaceRevision: z.number().int().nonnegative(),
  compositionRevision: z.number().int().nonnegative(),
  contentEpoch: identifier,
  baseDigest: identifier,
  refHead: identifier.nullable(),
  block: WorkspaceChatBlockSchema.optional(),
});
export type WorkspaceDisplayTarget = z.infer<typeof WorkspaceDisplayTargetSchema>;
export type WorkspaceChatBlock = z.infer<typeof WorkspaceChatBlockSchema>;
export type WorkspaceRichMessage = z.infer<typeof WorkspaceRichMessageSchema>;

// Validate the transport separately from the optional interaction. A client
// that cannot interpret a future block must still be able to read the reply.
export const WorkspaceAssistantEventSchema = z.discriminatedUnion('type', [
  z.looseObject({ type: z.literal('context') }),
  z.looseObject({ type: z.literal('capabilities') }),
  z.looseObject({
    type: z.literal('text'),
    content: z.string(),
    // Live display only, until a final text or an operation replaces it.
    provisional: z.literal(true).optional(),
  }),
  z.looseObject({
    type: z.literal('operation'),
    operationId: identifier,
    name: identifier,
    status: z.enum(['started', 'completed']),
    // Each capability owns its result. Reading the frame grants no authority.
    result: z.unknown().optional(),
  }),
  z.looseObject({ type: z.literal('proposal_ready'), transitionId: identifier }),
  z.looseObject({
    type: z.literal('done'),
    turnHash: identifier.optional(),
    content: z.string().optional(),
    reason: z.string().optional(),
    richMessage: z.unknown().optional(),
  }),
  z.looseObject({ type: z.literal('error'), message: z.string().optional() }),
]);

export type WorkspaceAssistantEvent = z.infer<typeof WorkspaceAssistantEventSchema>;

export interface WorkspaceAssistantReceipt {
  operationId: string;
  status: 'candidate' | 'published' | 'no_change' | 'unknown';
  transitionId?: string;
  workspaceRevision?: number;
  actionId?: string;
  changes?: { action: WorkspaceAuthoringAction; cards: WorkspaceAuthoringCard[] };
  /** The Commit that took in this change. */
  commit?: { hash: string; committedAt: string };
}
