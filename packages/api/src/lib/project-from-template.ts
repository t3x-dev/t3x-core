import { createRepositorySemanticState, describeCommitV2, yvalueToTrees } from '@t3x-dev/core';
import {
  type AnyDB,
  addSchemaStudioCandidate,
  insertProjectOrigin,
  upsertWorkspaceDraft,
  type WorkspaceOwner,
} from '@t3x-dev/storage';
import { sha256CompositionValue } from '@t3x-dev/yschema';
import type { Context } from 'hono';
import { resolveStudioSource } from './schema-studio';
import { studioSchemaBinding } from './schema-studio-binding';
import { compileStudioSelection, StudioError } from './schema-studio-preview';
import {
  resolveCompatibilityTransitionWriteAuthority,
  transitionApiKey,
} from './transition-authority';
import {
  initializeWorkspaceAuthoring,
  publishWorkspaceAuthoringAction,
  readWorkspaceAuthoring,
} from './workspace-authoring';
import { prepareWorkspaceAuthoringReview } from './workspace-authoring-review';
import { decideWorkspaceTransition } from './workspace-transition';

export interface ProjectTemplateInput {
  name: string;
  version: string;
  /** The exact release the person saw. */
  hash?: string;
  /** False keeps the structure and starts empty. */
  withContent: boolean;
}

/**
 * Fill a new project from one published Schema: its example when asked for, and always its rules.
 * The first commit goes through the same checks and Decision as any other change, and the project
 * remembers that commit as its checkpoint. Run it in the transaction that creates the project.
 */
export async function startProjectFromTemplate(
  c: Context,
  db: AnyDB,
  input: { projectId: string; owner: WorkspaceOwner | null; template: ProjectTemplateInput }
): Promise<void> {
  const { projectId, owner, template } = input;
  const view = await resolveStudioSource(c, db, {
    sourceProjectId: null,
    canonicalName: template.name,
    version: template.version,
    artifactHash: template.hash,
  });
  if (!view) throw new StudioError('NOT_FOUND', 'This template is not available.');
  const example = view.manifest.starter;
  if (template.withContent && !isRecord(example))
    throw new StudioError('INVALID_REQUEST', 'This template has no example. Start empty instead.');

  const candidateId = `sc_${(await sha256CompositionValue({ projectId, artifactVersionId: view.artifactVersionId, hash: view.artifactHash })).slice(7)}`;
  await addSchemaStudioCandidate(db, {
    id: candidateId,
    projectId,
    sourceProjectId: null,
    canonicalName: view.canonicalName,
    version: view.version,
    artifactVersionId: view.artifactVersionId,
    artifactHash: view.artifactHash,
  });
  const selection = await compileStudioSelection(c, db, projectId, [candidateId]);
  if (!selection.adoption.allowed)
    throw new StudioError('FORBIDDEN', selection.adoption.reason ?? 'This template is not shared.');
  if (!selection.report.valid)
    throw new StudioError('INVALID_REQUEST', 'This template needs others to work on its own.');

  const rootKey = templateRootKey(view.canonicalName);
  const { binding, saveSnapshot } = await studioSchemaBinding(projectId, selection, {
    rootKey,
    published: selection.modules.length === 0,
  });
  await saveSnapshot(db);

  // The same id the website gives a person's own Workspace on main, so it opens this one.
  const workspaceId = `workspace_branch:main${owner?.kind === 'human' ? `:human:${encodeURIComponent(owner.id)}` : ''}`;
  const draft = await upsertWorkspaceDraft(db, {
    project_id: projectId,
    workspace_id: workspaceId,
    title: 'Main workspace',
    target_branch: 'main',
    ...(owner ? { owner } : {}),
    workspace_state: {
      id: workspaceId,
      projectId,
      title: 'Main workspace',
      summary: '',
      status: 'draft',
      updatedAt: new Date().toISOString(),
      baseCommitHash: null,
      targetBranch: 'main',
      sourceBundle: [],
      schemaBindings: [binding],
      schemaCandidate: { summary: '', fields: [] },
      schemaReview: { verdict: 'needs_review', summary: 'No changes proposed yet.', gaps: [] },
      yopsDraft: { id: `draft:${workspaceId}`, operations: [] },
      outputTargets: [],
    },
  });
  const scope = { projectId, workspaceId };
  const { principal, policyBinding } = await resolveCompatibilityTransitionWriteAuthority({
    db,
    apiKey: transitionApiKey(c),
    projectId,
    refName: 'main',
  });
  const { actor } = principal;
  const title = view.displayName ?? view.canonicalName;
  const reason = template.withContent
    ? `Start from the ${title} template`
    : `Start with the structure of the ${title} template`;
  await initializeWorkspaceAuthoring(db, {
    ...scope,
    expectedWorkspaceRevision: draft.revision,
    expectedRefHead: null,
    actionId: 'template:open',
    actor,
  });
  if (template.withContent) {
    const { value } = createRepositorySemanticState({
      trees: yvalueToTrees({ [rootKey]: example } as never),
      relations: [],
    });
    const { workspaceRevision, compositionRevision } = await readWorkspaceAuthoring(db, scope);
    await publishWorkspaceAuthoringAction(db, {
      ...scope,
      actionId: 'template:content',
      actor,
      channel: 'manual',
      operations: Object.entries(value as Record<string, unknown>).map(
        ([path, part]) => ({ set: { path, value: part } }) as never
      ),
      expectedRevision: compositionRevision,
      expectedWorkspaceRevision: workspaceRevision,
      expectedRefHead: null,
      reason,
    });
  }
  const ready = await readWorkspaceAuthoring(db, scope);
  const { view: review } = await prepareWorkspaceAuthoringReview({
    ...scope,
    db,
    requestId: 'template:review',
    actor,
    expectedRevision: ready.compositionRevision,
    expectedWorkspaceRevision: ready.workspaceRevision,
    expectedRefHead: null,
    reason,
  });
  const { precondition } = review;
  const decided = await decideWorkspaceTransition(db, {
    ...scope,
    transitionId: review.transitionId,
    actor,
    policyBinding,
    outcome: 'accepted',
    precondition: {
      ...precondition,
      statementDigests: [...precondition.statementDigests],
      policyDigest: precondition.policyDigest!,
    },
  });
  if (!decided.commit) throw new Error('The template was not committed.');
  await insertProjectOrigin(db, {
    projectId,
    templateName: view.canonicalName,
    templateVersion: view.version,
    templateTitle: title,
    templateHash: view.artifactHash,
    withContent: template.withContent,
    checkpointCommit: describeCommitV2(decided.commit).digest,
  });
}

/** `t3x/care-checklist` keeps its content under `care_checklist`. */
function templateRootKey(canonicalName: string): string {
  const key = canonicalName
    .split('/')
    .at(-1)!
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_');
  return /^[a-z]/.test(key) ? key : 'candidate';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
