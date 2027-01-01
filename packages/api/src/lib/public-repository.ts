import { type PublicRepository, PublicRepositorySchema } from '@t3x-dev/api-client';
import { parseSerializedTransitionObject } from '@t3x-dev/core';
import {
  type AnyDB,
  findMainStateDocuments,
  findUserProfilesByIds,
  getTransitionRefHead,
  getVerifiedTransitionCommitGraph,
  type Project,
  TransitionRefNotFoundError,
} from '@t3x-dev/storage';
import { listCommitHistoryForRef, semanticContentFromTransitionState } from './commit-reading';
import { orderContent, orderSchema, readFieldOrder } from './field-order';
import { publicCard } from './public-project-card';
import { visitorDefinition } from './public-schema-projection';
import { projectMetadataFields } from './repository-profile';
import { readCommittedSchemaBinding } from './workspace-schema-review';

const COMMITS_SHOWN = 30;

/** Count values the way the State page does: one for each value, whatever holds it. */
function countValues(value: unknown): number {
  if (Array.isArray(value))
    return value.some((item) => item !== null && typeof item === 'object')
      ? value.reduce<number>((sum, item) => sum + countValues(item), 0)
      : 1;
  if (value === null || typeof value !== 'object') return 1;
  return Object.values(value).reduce<number>((sum, item) => sum + countValues(item), 0);
}

type Content = ReturnType<typeof semanticContentFromTransitionState>;
export function countContent(content: Content): number {
  const inTree = (node: Content['trees'][number]): number =>
    countValues(node.slots) + node.children.reduce((sum, child) => sum + inTree(child), 0);
  return (
    content.trees.reduce((sum, tree) => sum + inTree(tree), 0) +
    countValues(content.rootValues ?? {})
  );
}

/** How many values main holds. A project without a readable main has no entry. */
export async function countMainFields(db: AnyDB, projectIds: string[]) {
  const counts = new Map<string, { fields: number; updatedAt: string }>();
  for (const [projectId, { document, committedAt }] of await findMainStateDocuments(
    db,
    projectIds
  )) {
    try {
      const state = parseSerializedTransitionObject(document);
      if (state.schema !== 't3x/state/v1') continue;
      counts.set(projectId, {
        fields: countContent(semanticContentFromTransitionState(state)),
        updatedAt: committedAt.toISOString(),
      });
    } catch {
      // A count only decorates a card. Opening the project reports a damaged State.
    }
  }
  return counts;
}

export function sharesValues(project: Pick<Project, 'visibility' | 'publicReading'>) {
  return project.visibility === 'public' && project.publicReading === 'values';
}

type Values = NonNullable<PublicRepository['values']>;

/** What visitors may read of main at one commit. Null before the first commit. */
export async function readSharedMain(db: AnyDB, projectId: string) {
  let head: string | null;
  try {
    ({ head } = await getTransitionRefHead(db, { projectId, refName: 'main' }));
  } catch (error) {
    if (error instanceof TransitionRefNotFoundError) return null;
    throw error;
  }
  if (!head) return null;
  const [graph, binding, order] = await Promise.all([
    getVerifiedTransitionCommitGraph(db, projectId, head),
    readCommittedSchemaBinding(db, projectId, head),
    readFieldOrder(db, projectId),
  ]);
  if (!graph) return null;
  const { trees, rootValues } = orderContent(
    semanticContentFromTransitionState(graph.state),
    order
  );
  const definition =
    binding?.status === 'bound' ? visitorDefinition.safeParse(binding.definition) : null;
  return {
    head,
    // Relations can name other projects, so they stay with the people who have access.
    content: { trees, ...(rootValues ? { rootValues } : {}) },
    definition: definition?.success
      ? orderSchema(
          definition.data,
          order,
          binding?.bindings.map((bound) => bound.rootKey)
        )
      : null,
    identity: binding?.bindings[0],
  };
}

async function readSharedValues(db: AnyDB, projectId: string): Promise<Values> {
  const [main, history] = await Promise.all([
    readSharedMain(db, projectId),
    listCommitHistoryForRef(db, projectId, 'main', {
      limit: COMMITS_SHOWN + 1,
      offset: 0,
      summary: true,
    }),
  ]);
  if (!main) return { content: null, schema: null, commits: [], moreCommits: false };
  const { content, definition, identity } = main;
  const commits = history.slice(0, COMMITS_SHOWN);
  const actors = commits.map((commit) => commit.committed_by ?? commit.decided_by);
  const people = await findUserProfilesByIds(db, [
    ...new Set(
      actors.flatMap((actor) => (actor?.id.startsWith('user:') ? [actor.id.slice(5)] : []))
    ),
  ]);
  const names = new Map(people.map((user) => [`user:${user.id}`, `@${user.username}`]));
  const text = (value: unknown) => (typeof value === 'string' ? value : null);
  return {
    content,
    schema: definition && {
      name: definition.name ?? text(identity?.canonicalName),
      version: text(identity?.version),
      definition,
    },
    commits: commits.map((commit, index) => {
      const actor = actors[index];
      return {
        hash: commit.id,
        message: commit.message,
        operations: commit.operation_count,
        // An app or an unknown account is named by its kind, never by a stored credential.
        who: actor ? (names.get(actor.id) ?? (actor.kind === 'human' ? null : 'An app')) : null,
        at: commit.recordedAt,
      };
    }),
    moreCommits: history.length > COMMITS_SHOWN,
  };
}

/** The only repository reading that needs no access. The caller resolves a public project first. */
export async function readPublicRepository(
  db: AnyDB,
  project: Project,
  address: { namespace: string | null; canonical_path: string | null },
  introductionOnly = false
): Promise<PublicRepository> {
  const shared = !introductionOnly && sharesValues(project);
  const [counts, values] = shared
    ? await Promise.all([
        countMainFields(db, [project.projectId]),
        readSharedValues(db, project.projectId),
      ])
    : [undefined, null];
  return PublicRepositorySchema.parse({
    project: publicCard(project, address, false, counts?.get(project.projectId)),
    readme: projectMetadataFields(project).repository_profile.readme,
    values,
    issues: shared ? project.publicIssues : 'off',
    use:
      values?.content && !values.content.rootValues
        ? {
            kind: 'project',
            projectId: project.projectId,
            content: true,
            structure: !!values.schema,
          }
        : null,
  });
}
