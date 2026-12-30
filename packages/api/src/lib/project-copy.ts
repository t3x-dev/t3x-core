import { resolveWorkspaceSchemaBindingMode } from '@t3x-dev/application';
import { createRepositorySemanticState, describeCommitV2, yvalueToTrees } from '@t3x-dev/core';
import {
  type AnyDB,
  addSchemaStudioCandidate,
  findProjectById,
  findProjectFieldOrder,
  getRepositoryAddress,
  insertProjectOrigin,
  type ProjectOrigin,
  saveYSchemaCompositionSnapshot,
  updateProject,
  upsertWorkspaceDraft,
  type WorkspaceOwner,
} from '@t3x-dev/storage';
import { normalizeYSchemaObject, sha256CompositionValue } from '@t3x-dev/yschema';
import type { Context } from 'hono';
import {
  type FieldOrder,
  fieldOrderOfSchema,
  fieldOrderOfValue,
  mergeFieldOrder,
  readFieldOrder,
} from './field-order';
import { readSharedMain, sharesValues } from './public-repository';
import { projectMetadataFields } from './repository-profile';
import { shippedStarter } from './schema-ecosystem-starters';
import { resolveStudioSource } from './schema-studio';
import { studioSchemaBinding } from './schema-studio-binding';
import { compileStudioSelection } from './schema-studio-preview';
import { StudioError } from './studio-error';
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

export type ProjectCopySource =
  | {
      kind: 'template';
      name: string;
      version: string;
      /** The exact release the person saw. */
      hash?: string;
    }
  /** A public project whose owner shares its values. */
  | { kind: 'project'; projectId: string };

type Prepared = {
  /** Null when the source has no Schema. */
  binding: Record<string, unknown> | null;
  /** The content as repository paths. Null when there is none to copy. */
  content: Record<string, unknown> | null;
  /** The order of its names, where the new project cannot know it from its Schema. */
  contentOrder?: FieldOrder;
  title: string;
  /** What the new project says about itself until its owner changes it. */
  about?: { description: string; readme: string; tags: string[] };
  origin: Pick<ProjectOrigin, 'sourceName' | 'sourceVersion' | 'sourceTitle' | 'sourceHash'>;
};

const semanticValue = (content: Parameters<typeof createRepositorySemanticState>[0]) =>
  createRepositorySemanticState(content).value as Record<string, unknown>;

async function prepareTemplate(
  c: Context,
  db: AnyDB,
  projectId: string,
  source: Extract<ProjectCopySource, { kind: 'template' }>
): Promise<Prepared> {
  const view = await resolveStudioSource(c, db, {
    sourceProjectId: null,
    canonicalName: source.name,
    version: source.version,
    artifactHash: source.hash,
  });
  if (!view) throw new StudioError('NOT_FOUND', 'This template is not available.');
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
  const shipped = await shippedStarter(view.canonicalName, view.version, view.artifactHash);
  const starter = shipped?.starter ?? view.manifest.starter;
  const { binding, saveSnapshot } = await studioSchemaBinding(projectId, selection, {
    rootKey,
    published: selection.modules.length === 0,
    // Only the source file still has the order. The registry stores a template without it.
    ...(shipped
      ? {
          fieldOrder: [
            [
              rootKey,
              mergeFieldOrder(
                fieldOrderOfSchema(shipped.contribution.nodes ?? {}),
                fieldOrderOfValue(starter)
              ),
            ],
          ],
        }
      : {}),
  });
  await saveSnapshot(db);
  const title = view.displayName ?? view.canonicalName;
  return {
    binding,
    content: isRecord(starter)
      ? semanticValue({
          trees: yvalueToTrees({ [rootKey]: starter } as never),
          relations: [],
        })
      : null,
    title,
    ...(shipped
      ? {
          about: {
            description: shipped.description,
            readme: shipped.readme,
            tags: shipped.tags.filter((tag) => !tag.startsWith('ecosystem:')),
          },
        }
      : {}),
    origin: {
      sourceName: view.canonicalName,
      sourceVersion: view.version,
      sourceTitle: title,
      sourceHash: view.artifactHash,
    },
  };
}

/** Copies exactly what the public page of a project shows, and nothing that it leaves out. */
async function prepareProject(
  db: AnyDB,
  projectId: string,
  source: Extract<ProjectCopySource, { kind: 'project' }>
): Promise<Prepared> {
  const project = await findProjectById(db, source.projectId);
  const address = project && (await getRepositoryAddress(db, project));
  if (!project || !sharesValues(project) || !address?.canonical_path)
    throw new StudioError('NOT_FOUND', 'This project is not available.');
  const shared = await readSharedMain(db, project.projectId);
  if (!shared) throw new StudioError('INVALID_REQUEST', 'This project has nothing to use yet.');
  const { trees, rootValues } = shared.content;
  if (rootValues)
    throw new StudioError(
      'INVALID_REQUEST',
      'This project keeps values that cannot be copied yet.'
    );
  let binding: Prepared['binding'] = null;
  if (shared.definition) {
    const schema = normalizeYSchemaObject(shared.definition);
    const hash = await sha256CompositionValue(schema);
    const compositionId = `copied:${hash}`;
    const rootKey = typeof shared.identity?.rootKey === 'string' ? shared.identity.rootKey : null;
    // The order of its content travels with the content. The rest could name what was removed.
    const fieldOrder = ((await findProjectFieldOrder(db, project.projectId)) ?? []) as FieldOrder;
    await saveYSchemaCompositionSnapshot(db, {
      snapshot_id: `copied_${projectId}_${hash.slice(7)}`,
      project_id: projectId,
      composition_id: compositionId,
      composition_revision: 1,
      composition_hash: hash,
      compiled_schema_hash: hash,
      compiler_version: 'copied-schema@1',
      manifest_json: {
        ...(rootKey ? { rootKey } : {}),
        ...(fieldOrder.length ? { fieldOrder } : {}),
      },
      schema_json: { ...schema },
      render_plan_json: [],
      origins_json: {},
    });
    binding = {
      rootKey: rootKey ?? 'candidate',
      canonicalName: compositionId,
      schemaName: schema.name ?? project.name,
      version: '1',
      mode: resolveWorkspaceSchemaBindingMode({ source: 'workspace_schema' }),
      schemaHash: hash,
      compositionId,
      compositionRevision: 1,
      compositionHash: hash,
    };
  }
  return {
    binding,
    content: trees.length ? semanticValue({ trees, relations: [] }) : null,
    contentOrder: await readFieldOrder(db, project.projectId),
    title: project.name,
    origin: {
      sourceName: address.canonical_path.slice(1),
      sourceVersion: shared.head,
      sourceTitle: project.name,
      sourceHash: shared.head,
    },
  };
}

/**
 * Fill a new project from something public: its content when asked for, and always its rules.
 * The first commit goes through the same checks and Decision as any other change, and the project
 * remembers that commit as its checkpoint. Run it in the transaction that creates the project.
 */
export async function copyIntoProject(
  c: Context,
  db: AnyDB,
  input: {
    projectId: string;
    owner: WorkspaceOwner | null;
    source: ProjectCopySource;
    /** False keeps the structure and starts empty. */
    withContent: boolean;
  }
): Promise<void> {
  const { projectId, owner, source, withContent } = input;
  const {
    binding,
    content,
    contentOrder = [],
    title,
    about,
    origin,
  } = source.kind === 'template'
    ? await prepareTemplate(c, db, projectId, source)
    : await prepareProject(db, projectId, source);
  if (withContent && !content)
    throw new StudioError('INVALID_REQUEST', 'There is no content to use. Start empty instead.');
  if (!withContent && !binding)
    throw new StudioError('INVALID_REQUEST', 'There is no structure to keep. Use the content too.');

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
      schemaBindings: binding ? [binding] : [],
      schemaCandidate: { summary: '', fields: [] },
      schemaReview: { verdict: 'needs_review', summary: 'No changes proposed yet.', gaps: [] },
      yopsDraft: { id: `draft:${workspaceId}`, operations: [] },
      outputTargets: [],
      ...(withContent ? { fieldOrder: contentOrder } : {}),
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
  const reason = withContent ? `Start from ${title}` : `Start with the structure of ${title}`;
  await initializeWorkspaceAuthoring(db, {
    ...scope,
    expectedWorkspaceRevision: draft.revision,
    expectedRefHead: null,
    actionId: 'copy:open',
    actor,
  });
  if (withContent && content) {
    const { workspaceRevision, compositionRevision } = await readWorkspaceAuthoring(db, scope);
    await publishWorkspaceAuthoringAction(db, {
      ...scope,
      actionId: 'copy:content',
      actor,
      channel: 'import',
      operations: Object.entries(content).map(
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
    requestId: 'copy:review',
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
  if (!decided.commit) throw new Error('The copy was not committed.');
  await insertProjectOrigin(db, {
    projectId,
    sourceKind: source.kind,
    ...origin,
    withContent,
    checkpointCommit: describeCommitV2(decided.commit).digest,
  });
  if (about) await introduce(db, projectId, about);
  if (source.kind === 'project') {
    // A withdrawal during preparation must roll back the entire new repository.
    const current = await findProjectById(db, source.projectId, { lock: 'share' });
    if (!current || !sharesValues(current))
      throw new StudioError('NOT_FOUND', 'This project is not available.');
  }
}

/** Fills in only what the person left out when they made the project. */
async function introduce(
  db: AnyDB,
  projectId: string,
  about: NonNullable<Prepared['about']>
): Promise<void> {
  const project = await findProjectById(db, projectId);
  if (!project) return;
  const { metadata, repository_profile: profile } = projectMetadataFields(project);
  await updateProject(db, projectId, {
    metadata: metadata?.description ? {} : { description: about.description },
    repositoryProfile: {
      readme: profile.readme || about.readme,
      tags: profile.tags.length ? profile.tags : about.tags,
    },
  });
}

/** `t3x/care-checklist` keeps its content under `care_checklist`. */
export function templateRootKey(canonicalName: string): string {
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
