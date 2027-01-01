import { createHash } from 'node:crypto';
import {
  type ChangeProjectionV1,
  type ReviewSnapshotV1,
  sameTransitionPolicyResource,
  type TransitionInspectionView,
} from '@t3x-dev/application';
import {
  type CommitV2,
  compileProposalDraft,
  createAcceptancePolicyResource,
  createHumanProposalDraft,
  createStateImportEffect,
  createYamlSourceEffect,
  createYamlSourceState,
  createYOpsState,
  deriveYamlSourceRevertOperations,
  describeTransitionObject,
  type ProposalStatement,
  parseAcceptancePolicy,
  type State,
  type StatementObservation,
  type TransitionViewV1,
  type YamlSourceReplaceScalarOperation,
  yamlSourceStateCodec,
} from '@t3x-dev/core';
import {
  type AnyDB,
  ConflictError,
  findMaterialsByIds,
  findWorkspaceDraft,
  getTransitionRefHead,
  getVerifiedTransitionCommitGraph,
  resolveTransitionProposalGraph,
  TransitionCommandConflictError,
  TransitionMembershipNotFoundError,
  type TransitionPolicyBinding,
  type TransitionRefHead,
} from '@t3x-dev/storage';
import { type ProtocolValue, TransitionProtocolError } from '@t3x-dev/transition';
import { isMachineIngestedMaterial } from './source-attachments';
import {
  commitTransition,
  decideTransition,
  TransitionDecisionDeniedError,
  TransitionReviewStaleError,
  type TransitionWorkspaceCommitProjection,
} from './transition-control-plane/lifecycle';
import { canonicalTransitionRequest } from './transition-control-plane/materialize';
import {
  buildWorkspaceReviewArtifacts,
  persistWorkspaceReviewArtifacts,
  reviewSnapshotCreatedAt,
} from './workspace-review-artifacts';
import {
  WorkspaceTransitionDecisionDeniedError,
  WorkspaceTransitionNotFoundError,
  type WorkspaceTransitionPrecondition,
  WorkspaceTransitionReviewStaleError,
} from './workspace-transition';

type ActorRef = ProposalStatement['actor'];

export const WORKSPACE_SOURCE_ARTIFACT_FORMAT = 't3x.dev/workspace-source-artifact/v1' as const;

const REPLAY_ACTOR = Object.freeze({
  kind: 'service' as const,
  id: 'service:t3x-workspace-source-replay',
});
// T3X no longer runs this tool. The policy below keeps its name, because saved reviews hold the policy's digest.
const RUNNER_ACTOR = Object.freeze({
  kind: 'service' as const,
  id: 'service:t3x-workspace-esphome-runner',
});
const REPLAY_TOOL = Object.freeze({
  name: '@t3x-dev/transition/replay',
  version: '1',
});
const UNSPECIFIED_ENVIRONMENT = Object.freeze({ mode: 'unspecified' as const });
const OBSERVATION_SCOPE = Object.freeze({
  completeness: 'complete' as const,
  sources: ['server:workspace-source-transition-review'],
});

const WORKSPACE_SOURCE_POLICY = createAcceptancePolicyResource({
  uri: 't3x://policies/workspace-source-human-review/v1',
  policy: parseAcceptancePolicy({
    schema: 't3x.dev/acceptance-policy/v1',
    version: 1,
    authorization: {
      decide: { actors: { mode: 'any' } },
      override: { actors: { mode: 'any' } },
      allowSelfApproval: true,
    },
    claims: {
      intent: {
        allowedModes: ['authored', 'inferred', 'stated', 'unspecified'],
        minimumEvidence: 0,
        humanConfirmation: 'not_required',
      },
      rationale: {
        allowedModes: ['authored', 'inferred', 'stated', 'unspecified'],
        minimumEvidence: 0,
        humanConfirmation: 'not_required',
      },
    },
    checks: {
      replay: {
        issuers: { mode: 'one_of', values: [REPLAY_ACTOR] },
        tools: { mode: 'one_of', values: [REPLAY_TOOL] },
        environments: { mode: 'one_of', values: [UNSPECIFIED_ENVIRONMENT] },
      },
      validation: {
        requirement: 'optional',
        issuers: { mode: 'any' },
        tools: { mode: 'any' },
        environments: { mode: 'any' },
        profiles: { mode: 'any' },
        schemas: { mode: 'any' },
        contexts: { mode: 'any' },
      },
      runner: {
        requirement: 'optional',
        issuers: { mode: 'one_of', values: [RUNNER_ACTOR] },
        tools: { mode: 'any' },
        workflows: { mode: 'any' },
        environments: { mode: 'any' },
      },
      humanConfirmation: { issuers: { mode: 'any' } },
    },
    override: {
      allowClaimFailures: false,
      allowFailedValidation: false,
      allowMissingHumanConfirmation: false,
      allowMissingValidation: false,
      allowFailedRunner: true,
      allowMissingRunner: false,
    },
  }),
});

export interface WorkspaceSourceMaterialSelector {
  materialId: string;
  contentHash?: string;
}

export interface WorkspaceSourceResourceSelector extends WorkspaceSourceMaterialSelector {
  path: string;
}

export interface WorkspaceSourceArtifactSelector {
  format: typeof WORKSPACE_SOURCE_ARTIFACT_FORMAT;
  rootPath: string;
  resources: WorkspaceSourceResourceSelector[];
}

export type WorkspaceSourceChange =
  | {
      mode: 'import';
      root: WorkspaceSourceMaterialSelector;
    }
  | {
      mode: 'edit';
      operations: YamlSourceReplaceScalarOperation[];
    };

export interface WorkspaceSourceTransitionPrecondition {
  workspaceRevision: number;
  refHead: string | null;
  sourceSelectorDigest: string;
  sourceInputManifestDigest: string | null;
  effectDigest: string;
  proposalDigest: string;
  statementDigests: string[];
  policyDigest: string;
}

export interface BuildWorkspaceSourceProposalInput {
  projectId: string;
  workspaceId: string;
  artifact: WorkspaceSourceArtifactSelector;
  change: WorkspaceSourceChange;
  why?: string;
  expectedRevision?: number;
  actor: ActorRef;
}

export interface BuiltWorkspaceSourceProposal {
  actor: ActorRef;
  base: State;
  effect: ReturnType<typeof createStateImportEffect>['effect'];
  proposal: ProposalStatement;
  refHead: string | null;
  refName: string;
  result: State;
  sourceArtifact: Record<string, unknown>;
  sourceSelectorDigest: string;
  workspace: Record<string, unknown>;
  workspaceId: string;
  workspaceRevision: number;
  workspaceUpdatedAt: string;
}

export interface ReviewWorkspaceSourceTransitionResult {
  transitionId: string;
  transition: TransitionViewV1;
  precondition: WorkspaceSourceTransitionPrecondition;
  reviewSnapshot: ReviewSnapshotV1;
  changeProjection: ChangeProjectionV1;
}

export interface DecideWorkspaceSourceReviewInput {
  projectId: string;
  workspaceId: string;
  transitionId: string;
  outcome: 'accepted' | 'overridden' | 'rejected';
  decisionReason?: string;
  precondition: WorkspaceTransitionPrecondition;
  actor: ActorRef;
  policyBinding?: TransitionPolicyBinding | null;
}

export interface DecideWorkspaceSourceTransitionResult
  extends ReviewWorkspaceSourceTransitionResult {
  decisionDigest: string;
  commit?: CommitV2;
  workspace?: Record<string, unknown>;
}

export interface BuildWorkspaceSourceRevertProposalInput {
  projectId: string;
  workspaceId: string;
  commitId: string;
  why?: string;
  expectedRevision?: number;
  actor: ActorRef;
}

export class WorkspaceSourceArtifactError extends Error {
  readonly code = 'SOURCE_ARTIFACT_INVALID';

  constructor(
    message: string,
    readonly details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'WorkspaceSourceArtifactError';
  }
}

export class WorkspaceSourceRevertUnavailableError extends Error {
  readonly code = 'SOURCE_REVERT_UNAVAILABLE';

  constructor(message: string) {
    super(message);
    this.name = 'WorkspaceSourceRevertUnavailableError';
  }
}

interface ResolvedMaterial {
  materialId: string;
  contentHash: string;
  source: string;
}

interface ResolvedSourceArtifact {
  rootPath: string;
  root?: ResolvedMaterial;
  resources: Array<ResolvedMaterial & { path: string }>;
  selectorDigest: string;
  persistedSelector: Record<string, unknown>;
}

interface BuiltWorkspaceSourceProposalInternal extends BuiltWorkspaceSourceProposal {
  head: TransitionRefHead;
  resolvedSourceArtifact: ResolvedSourceArtifact;
}

function comparePortable(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function sha256(value: string): `sha256:${string}` {
  return `sha256:${createHash('sha256').update(value, 'utf8').digest('hex')}`;
}

function sourceSelectorDigest(value: Record<string, unknown>): `sha256:${string}` {
  return sha256(`t3x-workspace-source-selector-v1\0${JSON.stringify(value)}`);
}

function assertNonEmpty(value: string, field: string): string {
  const normalized = value.trim();
  if (normalized.length === 0) {
    throw new WorkspaceSourceArtifactError(`${field} must be a non-empty string`);
  }
  return normalized;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function sourceArtifactFromWorkspace(
  workspace: Record<string, unknown>
): WorkspaceSourceArtifactSelector {
  const value = workspace.sourceArtifact;
  if (!isRecord(value) || value.format !== WORKSPACE_SOURCE_ARTIFACT_FORMAT) {
    throw new WorkspaceSourceArtifactError(
      'The Workspace does not contain an exact-source artifact selector'
    );
  }
  if (typeof value.rootPath !== 'string' || !Array.isArray(value.resources)) {
    throw new WorkspaceSourceArtifactError('The stored source-artifact selector is malformed');
  }
  const resources = value.resources.map((resource, index) => {
    if (
      !isRecord(resource) ||
      typeof resource.path !== 'string' ||
      typeof resource.materialId !== 'string' ||
      (resource.contentHash !== undefined && typeof resource.contentHash !== 'string')
    ) {
      throw new WorkspaceSourceArtifactError(
        `The stored source-artifact resource ${index} is malformed`
      );
    }
    return {
      path: resource.path,
      materialId: resource.materialId,
      ...(resource.contentHash === undefined ? {} : { contentHash: resource.contentHash }),
    };
  });
  return {
    format: WORKSPACE_SOURCE_ARTIFACT_FORMAT,
    rootPath: value.rootPath,
    resources,
  };
}

async function resolveSourceArtifact(
  db: AnyDB,
  input: Pick<BuildWorkspaceSourceProposalInput, 'projectId' | 'artifact'> & {
    root?: { materialId: string; contentHash?: string };
  }
): Promise<ResolvedSourceArtifact> {
  if (input.artifact.format !== WORKSPACE_SOURCE_ARTIFACT_FORMAT) {
    throw new WorkspaceSourceArtifactError('Unsupported source-artifact selector format');
  }
  const rootPath = assertNonEmpty(input.artifact.rootPath, 'artifact.rootPath');
  const selectedPaths = new Set([rootPath]);
  input.artifact.resources.forEach((resource, index) => {
    const resourcePath = assertNonEmpty(resource.path, `artifact.resources[${index}].path`);
    if (selectedPaths.has(resourcePath)) {
      throw new WorkspaceSourceArtifactError('Source artifact paths must be unique', {
        path: resourcePath,
      });
    }
    selectedPaths.add(resourcePath);
  });

  const selected = [
    ...(input.root !== undefined
      ? [
          {
            role: 'root' as const,
            path: rootPath,
            materialId: assertNonEmpty(input.root.materialId, 'change.root.materialId'),
            claimedHash: input.root.contentHash,
          },
        ]
      : []),
    ...input.artifact.resources.map((resource, index) => ({
      role: 'resource' as const,
      path: assertNonEmpty(resource.path, `artifact.resources[${index}].path`),
      materialId: assertNonEmpty(resource.materialId, `artifact.resources[${index}].materialId`),
      claimedHash: resource.contentHash,
    })),
  ];
  const materials = await findMaterialsByIds(db, [
    ...new Set(selected.map((selector) => selector.materialId)),
  ]);
  const materialById = new Map(materials.map((material) => [material.id, material]));
  const resolved = selected.map((selector) => {
    const material = materialById.get(selector.materialId);
    if (material === undefined) {
      throw new WorkspaceSourceArtifactError('Selected source Material was not found', {
        materialId: selector.materialId,
      });
    }
    if (material.project_id !== input.projectId) {
      throw new WorkspaceSourceArtifactError(
        'Selected source Material belongs to another project',
        {
          materialId: selector.materialId,
        }
      );
    }
    if (isMachineIngestedMaterial(material)) {
      throw new WorkspaceSourceArtifactError(
        'Machine-ingested Material is not approved Source evidence',
        { materialId: material.id }
      );
    }
    if (selector.claimedHash !== undefined && selector.claimedHash !== material.content_hash) {
      throw new WorkspaceSourceArtifactError('Selected source Material content hash changed', {
        materialId: selector.materialId,
      });
    }
    return {
      ...selector,
      contentHash: material.content_hash,
      source: material.content_text,
    };
  });
  const root = resolved.find((resource) => resource.role === 'root');
  const resources = resolved
    .filter((resource) => resource.role === 'resource')
    .map((resource) => ({
      path: resource.path,
      materialId: resource.materialId,
      contentHash: resource.contentHash,
      source: resource.source,
    }))
    .sort((left, right) => comparePortable(left.path, right.path));
  const persistedSelector = {
    format: WORKSPACE_SOURCE_ARTIFACT_FORMAT,
    rootPath,
    ...(root === undefined
      ? {}
      : {
          root: {
            materialId: root.materialId,
            contentHash: root.contentHash,
          },
        }),
    resources: resources.map(({ path, materialId, contentHash }) => ({
      path,
      materialId,
      contentHash,
    })),
  };
  return {
    rootPath,
    ...(root === undefined
      ? {}
      : {
          root: {
            materialId: root.materialId,
            contentHash: root.contentHash,
            source: root.source,
          },
        }),
    resources,
    selectorDigest: sourceSelectorDigest(persistedSelector),
    persistedSelector,
  };
}

function sourceProviderArtifact(
  requestFacts: ProtocolValue | null
): WorkspaceSourceArtifactSelector {
  if (!isRecord(requestFacts) || !isRecord(requestFacts.artifact)) {
    throw new TypeError('Stored exact-source artifact facts are malformed');
  }
  const artifactFacts = requestFacts.artifact;
  if (
    artifactFacts.format !== WORKSPACE_SOURCE_ARTIFACT_FORMAT ||
    typeof artifactFacts.root_path !== 'string' ||
    !Array.isArray(artifactFacts.resources)
  ) {
    throw new TypeError('Stored exact-source artifact facts are malformed');
  }
  return {
    format: WORKSPACE_SOURCE_ARTIFACT_FORMAT,
    rootPath: artifactFacts.root_path,
    resources: artifactFacts.resources.map((resource) => {
      if (
        !isRecord(resource) ||
        typeof resource.path !== 'string' ||
        typeof resource.material_id !== 'string' ||
        (resource.content_hash !== undefined && typeof resource.content_hash !== 'string')
      ) {
        throw new TypeError('Stored exact-source resource facts are malformed');
      }
      return {
        path: resource.path,
        materialId: resource.material_id,
        ...(resource.content_hash === undefined ? {} : { contentHash: resource.content_hash }),
      };
    }),
  };
}

function sourceArtifactFromPreparation(preparationFacts: ProtocolValue): Record<string, unknown> {
  if (!isRecord(preparationFacts) || !isRecord(preparationFacts.artifact)) {
    throw new TypeError('Stored exact-source preparation facts are malformed');
  }
  const artifactFacts = preparationFacts.artifact;
  const selector = sourceProviderArtifact(preparationFacts);
  const root = artifactFacts.root;
  if (
    root !== undefined &&
    (!isRecord(root) ||
      typeof root.material_id !== 'string' ||
      typeof root.content_hash !== 'string')
  ) {
    throw new TypeError('Stored exact-source preparation root is malformed');
  }
  return {
    format: selector.format,
    rootPath: selector.rootPath,
    ...(root === undefined
      ? {}
      : {
          root: {
            materialId: root.material_id,
            contentHash: root.content_hash,
          },
        }),
    resources: selector.resources.map((resource) => {
      if (resource.contentHash === undefined) {
        throw new TypeError('Stored exact-source preparation resource is not content-addressed');
      }
      return {
        path: resource.path,
        materialId: resource.materialId,
        contentHash: resource.contentHash,
      };
    }),
  };
}

/**
 * Derive the canonical API's task projection from immutable server preparation.
 * Protocol Commit remains projection-agnostic; the route composes this adapter.
 */
export async function resolveCanonicalWorkspaceSourceCommitProjection(input: {
  db: AnyDB;
  projectId: string;
  transitionId: string;
}): Promise<TransitionWorkspaceCommitProjection | undefined> {
  const graph = await resolveTransitionProposalGraph(input.db, input.projectId, input.transitionId);
  if (
    graph.membership.requestKind !== 'exact_source_import' &&
    graph.membership.requestKind !== 'exact_source_edit' &&
    graph.membership.requestKind !== 'exact_source_revert'
  ) {
    return undefined;
  }
  if (graph.preparation === null) {
    throw new WorkspaceTransitionReviewStaleError();
  }
  const sourceArtifact = sourceArtifactFromPreparation(
    JSON.parse(graph.preparation.canonicalJson) as ProtocolValue
  );
  const requestFacts: ProtocolValue = {
    adapter: 'canonical_transition_exact_source',
    request_kind: graph.membership.requestKind,
    preparation_digest: graph.preparation.digest,
  };
  return {
    requestFacts,
    apply({ workspace }) {
      return { ...workspace, sourceArtifact };
    },
  };
}

function buildEffect(input: {
  head: TransitionRefHead;
  change: WorkspaceSourceChange;
  artifact: ResolvedSourceArtifact;
}): {
  base: State;
  effect: ReturnType<typeof createStateImportEffect>['effect'];
  result: State;
} {
  if (input.head.format === 'empty') {
    if (input.change.mode !== 'import' || input.artifact.root === undefined) {
      throw new WorkspaceSourceArtifactError('An empty ref requires an explicit source import');
    }
    const base = createYOpsState({});
    const imported = createYamlSourceState(input.artifact.root.source);
    const created = createStateImportEffect({
      base,
      imported,
      expectedBase: describeTransitionObject(base),
    });
    return { base, effect: created.effect, result: created.result };
  }
  if (input.change.mode !== 'edit') {
    throw new WorkspaceSourceArtifactError('An existing ref requires an exact-source edit');
  }
  const base = input.head.state;
  if (
    base.codec.mediaType !== yamlSourceStateCodec.mediaType ||
    base.codec.version !== yamlSourceStateCodec.version
  ) {
    throw new WorkspaceSourceArtifactError(
      'The current ref head is not an exact-source YAML State'
    );
  }
  const created = createYamlSourceEffect({
    base,
    operations: input.change.operations as unknown as readonly ProtocolValue[],
    expectedBase: describeTransitionObject(base),
  });
  return { base, effect: created.effect, result: created.result };
}

async function buildWorkspaceSourceProposalInternal(
  db: AnyDB,
  input: BuildWorkspaceSourceProposalInput,
  expectedPrecondition?: WorkspaceSourceTransitionPrecondition
): Promise<BuiltWorkspaceSourceProposalInternal> {
  const draft = await findWorkspaceDraft(db, input.projectId, input.workspaceId);
  if (!draft?.workspace_state) throw new WorkspaceTransitionNotFoundError(input.workspaceId);
  if (input.expectedRevision !== undefined && draft.revision !== input.expectedRevision) {
    throw new ConflictError(draft.id, input.expectedRevision);
  }
  const workspace = draft.workspace_state;
  const targetBranch =
    typeof workspace.targetBranch === 'string' && workspace.targetBranch.trim()
      ? workspace.targetBranch
      : 'main';
  const head = await getTransitionRefHead(db, {
    projectId: input.projectId,
    refName: targetBranch,
  });
  if (expectedPrecondition !== undefined && head.head !== expectedPrecondition.refHead) {
    throw new WorkspaceTransitionReviewStaleError();
  }

  if (input.change.mode === 'edit' && input.change.operations.length === 0) {
    throw new WorkspaceSourceArtifactError('Exact-source edit requires at least one operation');
  }
  const sourceArtifact = await resolveSourceArtifact(db, {
    projectId: input.projectId,
    artifact: input.artifact,
    ...(input.change.mode === 'import' ? { root: input.change.root } : {}),
  });
  if (
    expectedPrecondition !== undefined &&
    sourceArtifact.selectorDigest !== expectedPrecondition.sourceSelectorDigest
  ) {
    throw new WorkspaceTransitionReviewStaleError();
  }
  const { base, effect, result } = buildEffect({
    head,
    change: input.change,
    artifact: sourceArtifact,
  });
  const compiled = compileProposalDraft({
    draft: createHumanProposalDraft({ why: input.why?.trim() || undefined }),
    effect,
    actor: { kind: input.actor.kind, id: input.actor.id },
  });
  if (!compiled.ok) {
    throw new TypeError(
      `Workspace source Proposal compilation failed: ${JSON.stringify(compiled.issues)}`
    );
  }

  return {
    actor: input.actor,
    base,
    effect,
    head,
    proposal: compiled.proposal,
    refHead: head.head,
    refName: targetBranch,
    resolvedSourceArtifact: sourceArtifact,
    result,
    sourceArtifact: sourceArtifact.persistedSelector,
    sourceSelectorDigest: sourceArtifact.selectorDigest,
    workspace,
    workspaceId: input.workspaceId,
    workspaceRevision: draft.revision,
    workspaceUpdatedAt: draft.updated_at,
  };
}

/** Server-side exact-source builder shared by review and control-plane proposals. */
export async function buildWorkspaceSourceProposal(
  db: AnyDB,
  input: BuildWorkspaceSourceProposalInput
): Promise<BuiltWorkspaceSourceProposal> {
  const built = await buildWorkspaceSourceProposalInternal(db, input);
  const { head: _head, resolvedSourceArtifact: _resolved, ...safe } = built;
  return safe;
}

function sameObjectDescriptor(
  left: { kind: string; schema: string; digest: string },
  right: { kind: string; schema: string; digest: string }
): boolean {
  return left.kind === right.kind && left.schema === right.schema && left.digest === right.digest;
}

async function buildWorkspaceSourceRevertProposalInternal(
  db: AnyDB,
  input: BuildWorkspaceSourceRevertProposalInput,
  expectedPrecondition?: WorkspaceSourceTransitionPrecondition
): Promise<BuiltWorkspaceSourceProposalInternal> {
  const draft = await findWorkspaceDraft(db, input.projectId, input.workspaceId);
  if (!draft?.workspace_state) throw new WorkspaceTransitionNotFoundError(input.workspaceId);
  if (input.expectedRevision !== undefined && draft.revision !== input.expectedRevision) {
    throw new ConflictError(draft.id, input.expectedRevision);
  }
  const workspace = draft.workspace_state;
  const targetBranch =
    typeof workspace.targetBranch === 'string' && workspace.targetBranch.trim()
      ? workspace.targetBranch
      : 'main';
  const head = await getTransitionRefHead(db, {
    projectId: input.projectId,
    refName: targetBranch,
  });
  if (head.format !== 'transition_v2') {
    throw new WorkspaceSourceRevertUnavailableError(
      'A committed exact-source edit is required before revert can be reviewed'
    );
  }
  if (head.head !== input.commitId) throw new WorkspaceTransitionReviewStaleError();

  const graph = await getVerifiedTransitionCommitGraph(db, input.projectId, input.commitId);
  if (graph === null) {
    throw new WorkspaceSourceRevertUnavailableError(
      'The selected committed Transition could not be resolved'
    );
  }
  let operations: YamlSourceReplaceScalarOperation[];
  try {
    operations = deriveYamlSourceRevertOperations(graph.effect);
  } catch (error) {
    if (error instanceof TransitionProtocolError) {
      throw new WorkspaceSourceRevertUnavailableError(
        'Only a verified t3x.dev/yaml-source-edit@1 commit can be reverted'
      );
    }
    throw error;
  }

  const built = await buildWorkspaceSourceProposalInternal(
    db,
    {
      projectId: input.projectId,
      workspaceId: input.workspaceId,
      artifact: sourceArtifactFromWorkspace(workspace),
      change: { mode: 'edit', operations },
      why: input.why,
      expectedRevision: draft.revision,
      actor: input.actor,
    },
    expectedPrecondition
  );
  if (built.head.head !== input.commitId) throw new WorkspaceTransitionReviewStaleError();
  if (
    !sameObjectDescriptor(built.effect.base, graph.effect.result) ||
    !sameObjectDescriptor(built.effect.result, graph.effect.base)
  ) {
    throw new WorkspaceSourceRevertUnavailableError(
      'The server-derived reverse Effect does not restore the selected commit Base'
    );
  }
  return built;
}

/** Derive a reverse exact-source Proposal from the current CommitV2. */
export async function buildWorkspaceSourceRevertProposal(
  db: AnyDB,
  input: BuildWorkspaceSourceRevertProposalInput
): Promise<BuiltWorkspaceSourceProposal> {
  const built = await buildWorkspaceSourceRevertProposalInternal(db, input);
  const { head: _head, resolvedSourceArtifact: _resolved, ...safe } = built;
  return safe;
}

function sourceReviewPrecondition(
  precondition: WorkspaceSourceTransitionPrecondition,
  refName: string
): TransitionInspectionView['precondition'] {
  return {
    workspaceRevision: precondition.workspaceRevision,
    refName,
    refHead: precondition.refHead,
    effectDigest: precondition.effectDigest,
    proposalDigest: precondition.proposalDigest,
    statementDigests: [...precondition.statementDigests],
    policyDigest: precondition.policyDigest,
  };
}

function sourceInspectionWithPrecondition(
  inspection: TransitionInspectionView,
  precondition: TransitionInspectionView['precondition']
): TransitionInspectionView {
  return {
    ...inspection,
    precondition: {
      workspaceRevision: precondition.workspaceRevision,
      refName: precondition.refName,
      refHead: precondition.refHead,
      effectDigest: precondition.effectDigest,
      proposalDigest: precondition.proposalDigest,
      statementDigests: [...precondition.statementDigests],
      policyDigest: precondition.policyDigest,
    },
  };
}

function sourceInspectionWithTransition(
  inspection: TransitionInspectionView,
  transition: TransitionViewV1
): TransitionInspectionView {
  return { ...inspection, transition };
}

type WorkspaceSourceRequestKind =
  | 'exact_source_import'
  | 'exact_source_edit'
  | 'exact_source_revert';

type WorkspaceSourceDecisionInput = {
  projectId: string;
  workspaceId: string;
  transitionId?: string;
  outcome: 'accepted' | 'overridden' | 'rejected';
  decisionReason?: string;
  precondition: WorkspaceSourceTransitionPrecondition;
  actor: ActorRef;
  policyBinding?: TransitionPolicyBinding | null;
};

function compatibilityRequestId(action: 'decide' | 'commit', facts: ProtocolValue): string {
  const digest = canonicalTransitionRequest(facts).digest.slice('sha256:'.length);
  return `workspace-source-transition:${action}:${digest}`;
}

function canonicalPrecondition(
  precondition: WorkspaceSourceTransitionPrecondition,
  refName: string
) {
  return {
    workspaceRevision: precondition.workspaceRevision,
    refName,
    refHead: precondition.refHead,
    effectDigest: precondition.effectDigest,
    proposalDigest: precondition.proposalDigest,
    statementDigests: [...precondition.statementDigests],
    policyDigest: precondition.policyDigest,
  };
}

function assertSourceMembership(
  graph: Awaited<ReturnType<typeof resolveTransitionProposalGraph>>,
  input: WorkspaceSourceDecisionInput,
  requestKind: WorkspaceSourceRequestKind
): void {
  let requestFacts: unknown;
  try {
    requestFacts = JSON.parse(graph.membership.requestCanonicalJson);
  } catch {
    throw new WorkspaceTransitionReviewStaleError();
  }
  if (
    graph.membership.workspaceId !== input.workspaceId ||
    graph.membership.requestKind !== requestKind ||
    !isRecord(requestFacts) ||
    requestFacts.request_kind !== requestKind ||
    requestFacts.source_selector_digest !== input.precondition.sourceSelectorDigest ||
    requestFacts.source_input_manifest_digest !== input.precondition.sourceInputManifestDigest
  ) {
    throw new WorkspaceTransitionReviewStaleError();
  }
}

function sourceFactsPrecondition(input: {
  graph: Awaited<ReturnType<typeof resolveTransitionProposalGraph>>;
  precondition: WorkspaceTransitionPrecondition;
}): {
  requestKind: WorkspaceSourceRequestKind;
  precondition: WorkspaceSourceTransitionPrecondition;
} {
  const requestKind = input.graph.membership.requestKind;
  if (
    requestKind !== 'exact_source_import' &&
    requestKind !== 'exact_source_edit' &&
    requestKind !== 'exact_source_revert'
  ) {
    throw new WorkspaceTransitionReviewStaleError();
  }
  let requestFacts: unknown;
  try {
    requestFacts = JSON.parse(input.graph.membership.requestCanonicalJson);
  } catch {
    throw new WorkspaceTransitionReviewStaleError();
  }
  if (
    !isRecord(requestFacts) ||
    requestFacts.request_kind !== requestKind ||
    typeof requestFacts.source_selector_digest !== 'string' ||
    (requestFacts.source_input_manifest_digest !== null &&
      typeof requestFacts.source_input_manifest_digest !== 'string')
  ) {
    throw new WorkspaceTransitionReviewStaleError();
  }
  return {
    requestKind,
    precondition: {
      workspaceRevision: input.precondition.workspaceRevision,
      refHead: input.precondition.refHead,
      sourceSelectorDigest: requestFacts.source_selector_digest,
      sourceInputManifestDigest: requestFacts.source_input_manifest_digest,
      effectDigest: input.precondition.effectDigest,
      proposalDigest: input.precondition.proposalDigest,
      statementDigests: [...input.precondition.statementDigests],
      policyDigest: input.precondition.policyDigest,
    },
  };
}

function sourceArtifactForCommit(
  workspace: Record<string, unknown>,
  expectedSelectorDigest: string
): Record<string, unknown> {
  const value = workspace.sourceArtifact;
  if (!isRecord(value) || value.format !== WORKSPACE_SOURCE_ARTIFACT_FORMAT) {
    throw new WorkspaceTransitionReviewStaleError();
  }
  if (typeof value.rootPath !== 'string' || !Array.isArray(value.resources)) {
    throw new WorkspaceTransitionReviewStaleError();
  }
  const root = value.root;
  if (
    root !== undefined &&
    (!isRecord(root) || typeof root.materialId !== 'string' || typeof root.contentHash !== 'string')
  ) {
    throw new WorkspaceTransitionReviewStaleError();
  }
  const resources = value.resources.map((resource) => {
    if (
      !isRecord(resource) ||
      typeof resource.path !== 'string' ||
      typeof resource.materialId !== 'string' ||
      typeof resource.contentHash !== 'string'
    ) {
      throw new WorkspaceTransitionReviewStaleError();
    }
    return {
      path: resource.path,
      materialId: resource.materialId,
      contentHash: resource.contentHash,
    };
  });
  const normalized = {
    format: WORKSPACE_SOURCE_ARTIFACT_FORMAT,
    rootPath: value.rootPath,
    ...(root === undefined
      ? {}
      : { root: { materialId: root.materialId, contentHash: root.contentHash } }),
    resources,
  };
  if (sourceSelectorDigest(normalized) !== expectedSelectorDigest) {
    throw new WorkspaceTransitionReviewStaleError();
  }
  return normalized;
}

async function decideWorkspaceSourceTransition(
  db: AnyDB,
  input: WorkspaceSourceDecisionInput,
  requestKind: WorkspaceSourceRequestKind
): Promise<DecideWorkspaceSourceTransitionResult> {
  try {
    const transitionId = input.transitionId;
    if (transitionId === undefined) throw new WorkspaceTransitionReviewStaleError();

    const graph = await resolveTransitionProposalGraph(db, input.projectId, transitionId);
    assertSourceMembership(graph, input, requestKind);
    const precondition = canonicalPrecondition(input.precondition, graph.membership.refName);
    const reviewPrecondition = sourceReviewPrecondition(
      input.precondition,
      graph.membership.refName
    );
    const decisionFacts: ProtocolValue = {
      adapter: 'workspace_source_transition',
      operation: 'decide',
      request_kind: requestKind,
      transition_id: transitionId,
      workspace_id: input.workspaceId,
      outcome: input.outcome,
      source_selector_digest: input.precondition.sourceSelectorDigest,
      source_input_manifest_digest: input.precondition.sourceInputManifestDigest,
      ...(input.decisionReason === undefined
        ? {}
        : { decision_reason: input.decisionReason.trim() }),
    };
    const decided = await decideTransition({
      db,
      projectId: input.projectId,
      transitionId,
      actor: input.actor,
      requestId: compatibilityRequestId('decide', decisionFacts),
      outcome: input.outcome,
      ...(input.decisionReason === undefined ? {} : { rationale: input.decisionReason }),
      precondition,
      authoritySelection: {
        select({ graph: lockedGraph, refPolicyBinding }) {
          if (
            input.policyBinding !== undefined &&
            (input.policyBinding === null || refPolicyBinding === null
              ? input.policyBinding !== refPolicyBinding
              : !sameTransitionPolicyResource(
                  input.policyBinding.resource,
                  refPolicyBinding.resource
                ))
          ) {
            throw new TransitionReviewStaleError();
          }
          const policyBinding = refPolicyBinding ?? WORKSPACE_SOURCE_POLICY;
          return {
            policyDigest: policyBinding.resource.digest,
            authority: {
              async resolve() {
                return {
                  actorContext: { actor: input.actor },
                  observationScope: OBSERVATION_SCOPE,
                  policy: policyBinding.policy,
                  policyResource: policyBinding.resource,
                  statements: lockedGraph.observations.map((observation) => ({
                    statement: observation.statement as StatementObservation['statement'],
                    issuerContext: observation.issuerContext,
                  })),
                };
              },
            },
          };
        },
      },
    });
    const decidedInspection = sourceInspectionWithPrecondition(
      decided.view as TransitionInspectionView,
      reviewPrecondition
    );
    if (input.outcome === 'rejected') {
      const artifacts = buildWorkspaceReviewArtifacts({
        inspection: decidedInspection,
        createdAt: reviewSnapshotCreatedAt(decidedInspection),
      });
      await persistWorkspaceReviewArtifacts(db, artifacts);
      return {
        transitionId,
        transition: decidedInspection.transition,
        precondition: input.precondition,
        decisionDigest: decided.decisionDigest,
        ...artifacts,
      };
    }

    const projectionFacts: ProtocolValue = {
      adapter: 'workspace_source_transition',
      request_kind: requestKind,
      workspace_id: input.workspaceId,
      source_selector_digest: input.precondition.sourceSelectorDigest,
      source_input_manifest_digest: input.precondition.sourceInputManifestDigest,
    };
    const commitFacts: ProtocolValue = {
      adapter: 'workspace_source_transition',
      operation: 'commit',
      request_kind: requestKind,
      transition_id: transitionId,
      decision_digest: decided.decisionDigest,
      expected_head: input.precondition.refHead,
      workspace_projection: projectionFacts,
    };
    const committed = await commitTransition({
      db,
      projectId: input.projectId,
      transitionId,
      actor: input.actor,
      requestId: compatibilityRequestId('commit', commitFacts),
      decisionDigest: decided.decisionDigest,
      expectedHead: input.precondition.refHead,
      workspaceProjection: {
        requestFacts: projectionFacts,
        apply({ workspace }) {
          return {
            ...workspace,
            sourceArtifact: sourceArtifactForCommit(
              workspace,
              input.precondition.sourceSelectorDigest
            ),
          };
        },
      },
    });
    if (committed.workspace === undefined) {
      throw new WorkspaceTransitionReviewStaleError();
    }
    const committedInspection = sourceInspectionWithTransition(decidedInspection, committed.view);
    const artifacts = buildWorkspaceReviewArtifacts({
      inspection: committedInspection,
      createdAt: reviewSnapshotCreatedAt(committedInspection),
    });
    await persistWorkspaceReviewArtifacts(db, artifacts);
    return {
      transitionId,
      transition: committed.view,
      precondition: input.precondition,
      decisionDigest: decided.decisionDigest,
      commit: committed.commit,
      workspace: committed.workspace,
      ...artifacts,
    };
  } catch (error) {
    if (error instanceof TransitionDecisionDeniedError) {
      throw new WorkspaceTransitionDecisionDeniedError(error.failures);
    }
    if (
      error instanceof TransitionReviewStaleError ||
      error instanceof TransitionCommandConflictError ||
      error instanceof TransitionMembershipNotFoundError
    ) {
      throw new WorkspaceTransitionReviewStaleError();
    }
    throw error;
  }
}

export async function decideWorkspaceSourceReviewFromChanges(
  db: AnyDB,
  input: DecideWorkspaceSourceReviewInput
): Promise<DecideWorkspaceSourceTransitionResult> {
  const graph = await resolveTransitionProposalGraph(db, input.projectId, input.transitionId);
  if (graph.membership.workspaceId !== input.workspaceId) {
    throw new WorkspaceTransitionReviewStaleError();
  }
  const source = sourceFactsPrecondition({
    graph,
    precondition: input.precondition,
  });
  return decideWorkspaceSourceTransition(
    db,
    {
      projectId: input.projectId,
      workspaceId: input.workspaceId,
      transitionId: input.transitionId,
      outcome: input.outcome,
      ...(input.decisionReason === undefined ? {} : { decisionReason: input.decisionReason }),
      precondition: source.precondition,
      actor: input.actor,
      ...(input.policyBinding === undefined ? {} : { policyBinding: input.policyBinding }),
    },
    source.requestKind
  );
}
