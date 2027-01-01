import type { WorkspaceChatBlock, WorkspaceRichMessage } from '@t3x-dev/api-client';
import type { DraftActionLedger, DraftDocument, DraftYOp } from '@t3x-dev/application';
import type { LLMPrompt, LLMProvider } from '@t3x-dev/core';
import type { InferenceScope } from '../inference';
import type { MaterialPage } from '../material-pages';
import type { GenerationModel } from '../model-runtime-contract';
import type {
  ProposalGenerationImageInput,
  ProposalGenerationSourceInput,
} from '../proposal-generation';
import type { CommentAddress } from '../pull-request-comments';
import type { SemanticSchemaLayout } from '../semantic-schema-layout';
import type { WorkspaceAuthoringBasis } from '../workspace-authoring';

/** Attention is not a write constraint or a filter on canonical replay. */
export interface AssistantAttention {
  selectedActionId?: string;
  selectedNodeId?: string;
  selectedPath?: string;
}
export interface AssistantContextInput extends AssistantAttention {
  richMessages?: boolean;
  displayPaths?: string[];
  projectId: string;
  workspaceId: string;
  conversationId?: string;
  userTurnHash?: string;
  sourceMaterialIds?: string[];
  expectedWorkspaceRevision?: number;
  maxContextChars?: number;
}
export interface AssistantTurn {
  hash: string;
  role: 'user' | 'assistant';
  content: string;
  imageMaterialIds?: string[];
  /** The assistant stopped here with a question, so the next user turn answers it. */
  asked?: true;
  /** The content proposal this reply made. */
  proposed?: { transitionId: string; onlyPaths?: string[] };
}
/** The latest proposal of this chat while it still waits for the user. A new one replaces it. */
export interface AssistantOpenProposal {
  transitionId: string;
  operations: DraftYOp[];
  paths: string[];
  turnHashes: string[];
  pages?: MaterialPage[];
  /** Whole files, and the kept stretches of web pages. */
  materialIds?: string[];
  comments: CommentAddress[];
}
export interface AssistantFieldChange {
  path: string;
  before?: DraftDocument;
  after?: DraftDocument;
  current?: DraftDocument;
  changedSince: boolean;
}
/** Server-only preparation. Never serialize this object as a prompt. */
export interface PreparedAssistantContext {
  input: AssistantContextInput;
  workspaceRevision: number;
  compositionRevision: number;
  basis: WorkspaceAuthoringBasis;
  ledger: DraftActionLedger;
  current: DraftDocument;
  recentFields?: ReadonlyMap<string, AssistantFieldChange[]>;
  manifestDigest: string;
  /** Sources include documents attached to user turns in the window. */
  sources: ProposalGenerationSourceInput[];
  /** Most recent turn-attached images, oldest first; context only, never evidence. */
  images: ProposalGenerationImageInput[];
  schema?: {
    canonicalName: string;
    version: string | null;
    resource: { uri: string; digest: string; mediaType: string };
    value: unknown;
    layout: SemanticSchemaLayout;
  };
  candidates?: {
    pendingCandidates: Array<{
      transitionId: string;
      status: 'candidate' | 'stale';
      workspaceRevision: number;
    }>;
    candidateWindowTruncated: boolean;
  };
  openProposal?: AssistantOpenProposal;
  /** The newest open pull requests of the project. */
  pullRequests?: Array<{ number: number; title: string; from: string; into: string }>;
  /** Open comments on the pull request of this branch, oldest first. */
  comments?: Array<{
    id: string;
    pullRequest: number;
    words: string;
    on?: string;
    value?: string | number | boolean | null;
    writtenAt: string;
  }>;
  turns: AssistantTurn[];
  olderTurnsAvailable: boolean;
  prompt: LLMPrompt;
  disclosure: { partial: boolean; omitted: string[]; characters: number };
}
export interface AssistantInference {
  runtime: import('../inference').InferenceRuntime;
  runId: string;
  scope: InferenceScope;
}

export type AssistantModelBinding =
  | { provider: LLMProvider; generationModel?: never }
  | { provider?: never; generationModel: GenerationModel };

export interface AssistantCapability {
  definition: Parameters<NonNullable<LLMProvider['generateWithTools']>>[1][number];
  execute(input: unknown, operationId: string): Promise<unknown>;
}
export type AssistantCapabilities = Record<string, AssistantCapability>;

export type AssistantEvent =
  | { type: 'capabilities'; tools: boolean; proposal: boolean }
  // Provisional text is live display only. A final text or an operation replaces it.
  | { type: 'text'; content: string; provisional?: true }
  | {
      type: 'operation';
      name: string;
      operationId: string;
      status: 'started' | 'completed';
      result?: unknown;
      block?: WorkspaceChatBlock;
    }
  | { type: 'proposal_ready'; transitionId: string }
  | {
      type: 'done';
      reason:
        | 'completed'
        | 'step_limit'
        | 'cancelled'
        | 'awaiting_confirmation'
        | 'awaiting_answer';
    };

export type WorkspaceChatEvent =
  | AssistantEvent
  | {
      type: 'context';
      workspaceRevision: number;
      compositionRevision: number;
      disclosure: PreparedAssistantContext['disclosure'];
      subject?: WorkspaceRichMessage;
    };

export type AssistantModelInput = AssistantModelBinding & {
  model: string;
  reasoningEffort?: 'low' | 'medium' | 'high';
  inference: AssistantInference;
  signal?: AbortSignal;
};

export type AssistantModelResponse = Awaited<
  ReturnType<NonNullable<LLMProvider['generateWithTools']>>
>;
export type AssistantToolCall = AssistantModelResponse['tool_calls'][number];
