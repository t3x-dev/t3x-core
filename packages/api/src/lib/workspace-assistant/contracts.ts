import type { DraftActionLedger, DraftDocument } from '@t3x-dev/application';
import type { LLMPrompt } from '@t3x-dev/core';
import type { InferenceScope } from '../inference';
import type {
  ProposalGenerationImageInput,
  ProposalGenerationSourceInput,
} from '../proposal-generation';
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
