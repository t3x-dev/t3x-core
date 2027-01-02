import type {
  AssistantSchemaSettingsInput,
  AssistantSchemaSettingsView,
} from './assistant-schema-settings';
import type { WorkspaceSchemaDefinitionSnapshot } from './schema-studio';
import type { TransitionControlPlaneView, TransitionProtocolValue } from './types';
export interface WorkspaceCommitChanges {
  projectId: string;
  commitDigest: string;
  committedAt: string;
  source: 'authoring' | 'commit_diff';
  base: TransitionProtocolValue;
  current: TransitionProtocolValue;
  actions: Array<{
    action: WorkspaceAuthoringAction;
    cards: WorkspaceAuthoringCard[];
    before: TransitionProtocolValue;
    after: TransitionProtocolValue;
    moves?: WorkspaceMove[];
  }>;
  nextBeforeSequence: number | null;
  netDiff: WorkspaceAuthoringCard[];
  moves?: WorkspaceMove[];
  schemaCards: import('./assistant-schema-settings').AssistantSchemaSettingsView[];
  schemaReview: import('./schema-studio').WorkspaceFullSchemaReview | null;
}
/** An item that kept its identity at a new place or under a new name. Run them in order on the
 * earlier content to compare the rest. An older server does not send them. */
export interface WorkspaceMove {
  from: string;
  to: string;
}
export interface WorkspaceAuthoringActor {
  kind: 'human' | 'agent' | 'service';
  id: string;
  delegator?: { kind: string; id: string };
}
/** How the words that T3X shows compare with the ones that were saved with the commit. */
export type KeptWords = 'same' | 'changed' | 'missing' | 'removed';
export interface WorkspaceAuthoringAction {
  actionId: string;
  sequence: number;
  channel: 'manual' | 'mcp' | 'assistant' | 'import';
  actor: WorkspaceAuthoringActor;
  publishedAt: string;
  beforeRevision: number;
  afterRevision: number;
  operations: TransitionProtocolValue[];
  reason?: string;
  affectedNodeCount?: number;
  affectedNodeIds?: string[];
  generation?: { transitionId: string; preparationDigest: string; preparation: unknown };
  deletionConfirmation?: { status: 'required' | 'confirmed'; paths: string[] };
  reportedSource?: ReportedChangeSource;
  /** Only for a committed edit whose words T3X kept. An older server does not send it. */
  words?: KeptWords;
  wordsRemoval?: { actorId: string; removedAt: string };
  /** This person can remove the words for good. */
  wordsRemovable?: boolean;
  /** What the author expected. Send it again to repeat this exact request. */
  precondition?: { workspaceRevision: number; refHead: string | null };
}
export interface ReportedChangeSourceInput {
  quote: string;
  url?: string;
  /** A saved project file that holds these words. T3X refuses words that are not there. */
  file?: { material_id: string; page?: number; from_image?: boolean };
  /** A comment on a pull request that holds these words. Sent without `url` and `file`. */
  comment?: { pull_request_number: number; id: string };
}
/** What the author says led to an edit. Not evidence until a person confirms it. */
export interface ReportedChangeSource {
  quote: string;
  /** A web address, or the `t3x:` address of a comment that T3X found the words in. */
  url?: string;
  file?: {
    materialId: string;
    name: string;
    page?: number;
    /** 'found': the words are in the file. 'unreadable': that page has no text to compare. */
    check: 'found' | 'unreadable';
    addedByAgent: boolean;
    before?: string;
    after?: string;
  };
  createdAt: string;
  confirmation?: { actorId: string; confirmedAt: string };
}
export interface WorkspaceAuthoringCard {
  nodeId: string;
  path: string;
  beforePath?: string;
  afterPath?: string;
  before?: TransitionProtocolValue;
  after?: TransitionProtocolValue;
}
export interface WorkspaceGenerationPreview {
  canApply?: boolean;
  workspaceRevision?: number;
  compositionRevision: number;
  cards: WorkspaceAuthoringCard[];
  warnings: string[];
  /** What the AI read and quoted. An older server leaves it out. */
  generation?: WorkspaceAuthoringAction['generation'];
}
export interface WorkspaceAuthoringView {
  schema: 't3x.application/workspace-authoring-view/v1';
  projectionVersion: number;
  fixedReview?: { snapshotId: string; number?: string };
  workspaceRevision: number;
  compositionRevision: number;
  basis: { refName: string; refHead: string | null; baseDigest: string; contentEpoch?: string };
  synchronization?: { currentRefHead: string | null; required: boolean };
  sources?: Array<{
    id: string;
    title?: string;
    type?: string;
    materialId?: string;
    conversationId?: string;
  }>;
  pendingCandidates?: Array<{
    transitionId: string;
    workspaceRevision: number;
    createdAt: string;
    status: 'candidate' | 'stale';
  }>;
  candidateWindowTruncated?: boolean;
  actions: WorkspaceAuthoringAction[];
  nextBeforeSequence: number | null;
  selected: {
    action: WorkspaceAuthoringAction;
    cards: WorkspaceAuthoringCard[];
    before?: TransitionProtocolValue;
    after?: TransitionProtocolValue;
    moves?: WorkspaceMove[];
  } | null;
  base?: TransitionProtocolValue;
  current?: TransitionProtocolValue;
  /** Exact effective binding at workspaceRevision, not the latest Studio candidate. */
  currentSchema?: WorkspaceSchemaDefinitionSnapshot;
  /** Net content or effective Schema change. Omitted when the Base contract is unknown. */
  hasChanges?: boolean;
  /** Net effective Schema change. Omitted when the Base contract is unknown. */
  schemaHasChanges?: boolean;
  netDiff: WorkspaceAuthoringCard[];
  /** The same net change at the paths that pages show, when `netDiff` has stored paths instead. */
  writtenChanges?: Array<Pick<WorkspaceAuthoringCard, 'path' | 'before' | 'after'>>;
  moves?: WorkspaceMove[];
  node: {
    nodeId: string;
    path: string | null;
    state: 'present' | 'deleted' | 'unknown';
    current?: TransitionProtocolValue;
    entries: Array<{
      actionId: string;
      sequence: number;
      revision: number;
      channel: WorkspaceAuthoringAction['channel'];
      actor: WorkspaceAuthoringActor;
      publishedAt: string;
      ownerNodeId: string;
      beforePath?: string;
      afterPath?: string;
      before?: TransitionProtocolValue;
      after?: TransitionProtocolValue;
      isSelected: boolean;
    }>;
  } | null;
}
export interface WorkspaceAuthoringRead {
  action_id?: string;
  node_id?: string;
  before_sequence?: number;
  limit?: number;
}
export interface InitializeWorkspaceAuthoringInput {
  request_id: string;
  expected_workspace_revision: number;
  expected_ref_head: string | null;
  legacy_document?: TransitionProtocolValue;
}
export interface PublishWorkspaceAuthoringInput {
  request_id: string;
  expected_workspace_revision: number;
  expected_revision: number;
  expected_ref_head: string | null;
  operations: TransitionProtocolValue[];
  reason?: string;
  /** Exact words or passage behind this edit, and a link to it when there is one. */
  source?: ReportedChangeSourceInput;
}
export interface PublishWorkspaceSchemaAuthoringInput {
  request_id: string;
  expected_workspace_revision: number;
  expected_revision: number;
  expected_ref_head: string | null;
  settings: AssistantSchemaSettingsInput;
  discard_studio_candidate?: boolean;
}
export interface WorkspaceAuthoringOutcome {
  kind: 'published' | 'reused' | 'no_change';
  workspaceRevision: number;
  compositionRevision: number;
  action?: WorkspaceAuthoringAction;
  receipt?: { actionId: string; outcome: 'no_change'; message: string };
}
export interface WorkspaceReconciliationValue {
  source: 'base' | 'workspace_draft' | 'branch' | 'resolution';
  present: boolean;
  value?: TransitionProtocolValue;
}
export interface WorkspaceReconciliationConflict {
  id: string;
  path: string;
  scope: 'content' | 'schema';
  kind: 'value' | 'type' | 'collection' | 'delete_modify' | 'schema';
  base: WorkspaceReconciliationValue;
  ours: WorkspaceReconciliationValue;
  theirs: WorkspaceReconciliationValue;
}
export interface WorkspaceReconciliationPreparation {
  schema: 't3x.application/workspace-reconciliation-preparation/v1';
  preparationDigest: string;
  workspaceRevision: number;
  refName: string;
  baseHead: string | null;
  currentRefHead: string | null;
  base: TransitionProtocolValue;
  ours: TransitionProtocolValue;
  theirs: TransitionProtocolValue;
  merged: TransitionProtocolValue;
  schemaBase: import('./schema-studio').WorkspaceSchemaDefinitionSnapshot;
  schemaOurs: import('./schema-studio').WorkspaceSchemaDefinitionSnapshot;
  schemaTheirs: import('./schema-studio').WorkspaceSchemaDefinitionSnapshot;
  schemaMerged: import('./schema-studio').WorkspaceSchemaDefinitionSnapshot;
  conflicts: WorkspaceReconciliationConflict[];
}
export type WorkspaceReconciliationResolution =
  | { conflict_id: string; choice: 'base' | 'ours' | 'theirs' }
  | { conflict_id: string; choice: 'custom'; value: TransitionProtocolValue };
export type WorkspaceLocalChanges = Pick<
  PublishWorkspaceAuthoringInput,
  'expected_revision' | 'expected_ref_head' | 'operations' | 'reason'
>;
export interface WorkspaceReconciliationDecisionInput {
  local_changes?: WorkspaceLocalChanges;
  request_id: string;
  expected_workspace_revision: number;
  expected_ref_head: string | null;
  preparation_digest: string;
  action: 'adopt' | 'cancel' | 'discard' | 'resolve' | 'reset_content';
  resolutions?: WorkspaceReconciliationResolution[];
}
export interface RestoreWorkspaceContentInput {
  request_id: string;
  source_commit_digest: string;
  expected_workspace_revision: number;
  expected_ref_head: string | null;
}
export interface RestoreWorkspaceContentResult extends WorkspaceAuthoringOutcome {
  sourceCommitDigest: string;
  sourceStateDigest: string;
  schemaHash: string | null;
  issues: Array<{ code: string; path: string; message: string }>;
}
export interface CommitWorkspaceDraftInput
  extends Omit<PublishWorkspaceAuthoringInput, 'operations' | 'source'> {
  /** A schema that goes into the draft first. */
  schema?: import('./schema-studio').SchemaPreparationInput;
}
export interface CommitWorkspaceDraftResult {
  /** Without a commit, the draft stays as it was, apart from a schema that fits it. */
  commit: string | null;
  /** The review that refuses it. */
  review?: import('./types').WorkspaceTransitionReviewSnapshotEnvelope;
  /** What the schema needs to know about the values first. */
  preparation?: import('./schema-studio').SchemaPreparationPreview;
}
export interface WorkspaceAuthoringCapability {
  restoreContent(
    projectId: string,
    workspaceId: string,
    input: RestoreWorkspaceContentInput
  ): Promise<RestoreWorkspaceContentResult>;
  /** Takes every edit of the draft, with its source, to a new branch. */
  moveToBranch(
    projectId: string,
    workspaceId: string,
    input: {
      request_id: string;
      name: string;
      expected_workspace_revision: number;
      expected_revision: number;
      expected_ref_head: string | null;
    }
  ): Promise<{
    branch: string;
    workspaceId: string;
    workspaceRevision: number;
    compositionRevision: number;
  }>;
  reconcile(
    projectId: string,
    workspaceId: string,
    input: Omit<InitializeWorkspaceAuthoringInput, 'legacy_document'>
  ): Promise<{ kind: 'reconciled' | 'reused' | 'no_change'; workspaceRevision: number }>;
  prepareReconciliation(
    projectId: string,
    workspaceId: string,
    input: {
      local_changes?: WorkspaceLocalChanges;
      expected_workspace_revision: number;
      expected_ref_head: string | null;
    }
  ): Promise<WorkspaceReconciliationPreparation>;
  decideReconciliation(
    projectId: string,
    workspaceId: string,
    input: WorkspaceReconciliationDecisionInput
  ): Promise<{
    kind: 'reconciled' | 'resolved' | 'discarded' | 'cancelled' | 'reused' | 'no_change';
    preparationDigest: string;
    workspaceRevision: number;
  }>;
  confirmSource(
    projectId: string,
    workspaceId: string,
    actionId: string
  ): Promise<ReportedChangeSource>;
  confirmDeletion(
    projectId: string,
    workspaceId: string,
    actionId: string,
    input: {
      expected_workspace_revision: number;
      expected_revision: number;
      expected_ref_head: string | null;
    }
  ): Promise<{ workspaceRevision: number }>;
  /** Checks the whole draft and commits it. The same request sent again finds the first commit. */
  commit(
    projectId: string,
    workspaceId: string,
    input: CommitWorkspaceDraftInput
  ): Promise<CommitWorkspaceDraftResult>;
  prepareReview(
    projectId: string,
    workspaceId: string,
    input: Omit<PublishWorkspaceAuthoringInput, 'operations'>
  ): Promise<{
    view: TransitionControlPlaneView;
    authoring: {
      workspaceId: string;
      compositionRevision: number;
      actionCount: number;
      preparationDigest: string;
    };
    reused: boolean;
    schemaReview?: import('./schema-studio').WorkspaceFullSchemaReview;
  }>;
  read(
    projectId: string,
    workspaceId: string,
    query?: WorkspaceAuthoringRead
  ): Promise<WorkspaceAuthoringView>;
  initialize(
    projectId: string,
    workspaceId: string,
    input: InitializeWorkspaceAuthoringInput
  ): Promise<Pick<WorkspaceAuthoringView, 'workspaceRevision' | 'compositionRevision' | 'basis'>>;
  publish(
    projectId: string,
    workspaceId: string,
    input: PublishWorkspaceAuthoringInput
  ): Promise<WorkspaceAuthoringOutcome>;
  publishSchema(
    projectId: string,
    workspaceId: string,
    input: PublishWorkspaceSchemaAuthoringInput
  ): Promise<AssistantSchemaSettingsView>;
  previewCandidate(
    projectId: string,
    workspaceId: string,
    transitionId: string,
    options?: { signal?: AbortSignal }
  ): Promise<WorkspaceGenerationPreview>;
  publishCandidate(
    projectId: string,
    workspaceId: string,
    transitionId: string,
    input: { request_id: string }
  ): Promise<WorkspaceAuthoringOutcome>;
}
