import { operationPaths } from '@t3x-dev/application';
import type { SemanticContent } from '@t3x-dev/core';
import {
  describeCommitV2,
  projectCommitV2,
  YOPS_STATE_MEDIA_TYPE,
  yvalueToTrees,
} from '@t3x-dev/core';
import {
  findBranchesByProject,
  type findTransitionCommitReceipt,
  getRepositoryDecisionAuditByDigest,
  getTransitionRefHead,
  type getVerifiedTransitionCommitGraph,
  TransitionHistoryReader,
  type TransitionHistoryRow,
  TransitionRefHeadIntegrityError,
} from '@t3x-dev/storage';
import { type FieldOrder, orderContent, readFieldOrder } from './field-order';
import { commitMoves, writtenMovePath } from './recorded-moves';
import {
  decodeRepositorySemanticContentState,
  RepositoryStateDomainUnsupportedError,
} from './repository-state-transition';
import { FILES_ROOT_KEY, isFilesDocument } from './workspace-starter-schema';

type VerifiedCommitGraph = NonNullable<
  Awaited<ReturnType<typeof getVerifiedTransitionCommitGraph>>
>;
type CommitRecord = Pick<TransitionHistoryRow, 'commit' | 'proposal' | 'effect' | 'state'>;
type RepositoryDB = Parameters<typeof getVerifiedTransitionCommitGraph>[0];

function proposalMessage(graph: Pick<CommitRecord, 'proposal'>): string | null {
  const intent = graph.proposal.predicate.intent;
  if (intent.mode !== 'unspecified') return intent.value;
  const rationale = graph.proposal.predicate.rationale;
  return rationale.mode === 'unspecified' ? null : rationale.value;
}

/** Above this, a name made from the places would take more to send than it tells. */
const NAMED_PATHS = 50;

/**
 * The places a commit without a message touched, so that a page can name it by them. Nothing is
 * added to the record. An operation that touches no single place, or replaces the whole document,
 * leaves the commit without a name.
 */
export function changedPaths(recorded: readonly unknown[]): string[] | undefined {
  const edits = (recorded as Parameters<typeof operationPaths>[0]).filter(
    (operation) => !('assert' in operation)
  );
  const places = edits.map((edit) => operationPaths([edit]));
  const paths = [...new Set(places.flat())];
  const whole = ['content', 'content/trees'];
  const complete = places.every((place) => place.length && !place.some((at) => whole.includes(at)));
  return complete && paths.length && paths.length <= NAMED_PATHS ? paths : undefined;
}

export function semanticContentFromTransitionState(
  state: VerifiedCommitGraph['state']
): SemanticContent & { rootValues?: Record<string, unknown>; schemaRoot?: string } {
  try {
    const content = decodeRepositorySemanticContentState(state);
    // A schema keeps the whole document under one name. People did not write that name.
    return content.trees.length === 1 ? { ...content, schemaRoot: content.trees[0]!.key } : content;
  } catch (error) {
    if (
      error instanceof RepositoryStateDomainUnsupportedError &&
      state.codec.mediaType === YOPS_STATE_MEDIA_TYPE
    ) {
      // TreeNode roots only represent mappings. Keep the exact other values on
      // this read projection, without adding synthetic paths to stored content.
      const document = state.value;
      const roots =
        document && typeof document === 'object' && !Array.isArray(document)
          ? Object.entries(document).filter(
              ([, value]) => value === null || typeof value !== 'object' || Array.isArray(value)
            )
          : [];
      return {
        trees: yvalueToTrees(document),
        relations: [],
        ...(roots.length ? { rootValues: Object.fromEntries(roots) } : {}),
        ...(isFilesDocument(document) ? { schemaRoot: FILES_ROOT_KEY } : {}),
      };
    }
    throw error;
  }
}

/** What every commit read says about one checked commit, in lists and on its own. */
async function commitFields(
  db: RepositoryDB,
  projectId: string,
  graph: CommitRecord,
  audit: TransitionHistoryRow['audit'],
  receipt: TransitionHistoryRow['receipt'],
  order: FieldOrder
) {
  // Without its State, a row is a summary.
  const { state } = graph;
  const message = proposalMessage(graph);
  const paths = message?.trim() ? undefined : changedPaths(graph.effect.operations);
  const moves = state
    ? await commitMoves(
        db,
        projectId,
        describeCommitV2(graph.commit).digest,
        graph.commit.parents.map((parent) => parent.digest)
      )
    : [];
  return {
    project_id: projectId,
    branch: audit?.refName ?? 'unknown',
    committed_by: receipt?.actor ?? null,
    decided_by: audit?.actor ?? null,
    operation_count: graph.effect.operations.length,
    ...(state
      ? {
          content: orderContent(semanticContentFromTransitionState(state), order),
        }
      : {}),
    message,
    ...(paths ? { changed_paths: paths } : {}),
    ...(moves.length
      ? {
          moves: moves.map(({ from, to }) => ({
            from: writtenMovePath(from),
            to: writtenMovePath(to),
          })),
        }
      : {}),
  };
}

export async function commitReadFields(
  db: RepositoryDB,
  projectId: string,
  graph: VerifiedCommitGraph,
  receipt: Awaited<ReturnType<typeof findTransitionCommitReceipt>>
) {
  const [audit, order] = await Promise.all([
    getRepositoryDecisionAuditByDigest(db, projectId, graph.commit.decision.digest),
    readFieldOrder(db, projectId),
  ]);
  return commitFields(db, projectId, graph, audit, receipt, order);
}

export type HistoryPage = { limit: number; offset: number; summary: boolean };

async function historyRows(
  db: RepositoryDB,
  projectId: string,
  reader: TransitionHistoryReader,
  digests: string[],
  summary: boolean
) {
  const order = summary ? [] : await readFieldOrder(db, projectId);
  return Promise.all(
    (await reader.rows(digests, summary)).map(async (row) => ({
      ...projectCommitV2(row.commit, row.recordedAt),
      ...(await commitFields(db, projectId, row, row.audit, row.receipt, order)),
    }))
  );
}

export async function listCommitHistoryForRef(
  db: RepositoryDB,
  projectId: string,
  refName: string,
  { limit, offset, summary }: HistoryPage
) {
  const head = await getTransitionRefHead(db, { projectId, refName });
  if (head.format === 'empty') return [];
  const reader = new TransitionHistoryReader(db, projectId);
  const digests = await reader.walk(head.head, limit + offset);
  return historyRows(db, projectId, reader, digests.slice(offset), summary);
}

/** The commits that `source` has and `target` does not, oldest first, as a pull request adds them. */
export async function listCommitsAhead(
  db: RepositoryDB,
  projectId: string,
  source: string,
  target: string,
  limit: number
) {
  const reader = new TransitionHistoryReader(db, projectId);
  const known = await reader.distances(target);
  const ahead = [...(await reader.distances(source)).keys()].filter((digest) => !known.has(digest));
  const dated = await Promise.all(
    ahead.map(async (digest, distance) => ({
      digest,
      distance,
      at: Date.parse((await reader.commit(digest))?.recordedAt ?? ''),
    }))
  );
  const digests = dated
    .sort((left, right) => left.at - right.at || right.distance - left.distance)
    .slice(-limit)
    .map(({ digest }) => digest);
  return {
    commits: await historyRows(db, projectId, reader, digests, true),
    total: ahead.length,
  };
}

/** The newest commits on any branch. Branches share most of their history, so each is read once. */
export async function listCommitHistoryForAllRefs(
  db: RepositoryDB,
  projectId: string,
  { limit, offset, summary }: HistoryPage
) {
  const branches = await findBranchesByProject(db, { projectId, limit: 1000, offset: 0 });
  const reader = new TransitionHistoryReader(db, projectId);
  await reader.loadCommits(branches.flatMap(({ headCommitHash }) => headCommitHash ?? []));
  const found = new Map<string, number>();
  for (const { name, headCommitHash: head } of branches) {
    if (!head) continue;
    if (!(await reader.commit(head)))
      throw new TransitionRefHeadIntegrityError(projectId, name, head);
    if (found.has(head)) continue;
    for (const digest of await reader.walk(head, limit + offset)) {
      const commit = await reader.commit(digest);
      if (commit) found.set(digest, Date.parse(commit.recordedAt));
    }
  }
  const digests = [...found]
    .sort(([, left], [, right]) => right - left)
    .slice(offset, offset + limit)
    .map(([digest]) => digest);
  return historyRows(db, projectId, reader, digests, summary);
}
