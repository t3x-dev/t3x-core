import type { SemanticContent } from '@t3x-dev/core';
import {
  describeCommitV2,
  projectCommitV2,
  YOPS_STATE_MEDIA_TYPE,
  yvalueToTrees,
} from '@t3x-dev/core';
import {
  findTransitionCommitReceipt,
  getCommitHistoryEntry,
  getRepositoryDecisionAuditByDigest,
  getTransitionRefHead,
  getVerifiedTransitionCommitGraph,
} from '@t3x-dev/storage';
import { commitMoves, writtenMovePath } from './recorded-moves';
import {
  decodeRepositorySemanticContentState,
  RepositoryStateDomainUnsupportedError,
} from './repository-state-transition';

type VerifiedCommitGraph = NonNullable<
  Awaited<ReturnType<typeof getVerifiedTransitionCommitGraph>>
>;
type CommitHistoryEntry = NonNullable<Awaited<ReturnType<typeof getCommitHistoryEntry>>>;
type RepositoryDB = Parameters<typeof getVerifiedTransitionCommitGraph>[0];

function proposalMessage(graph: VerifiedCommitGraph): string | null {
  const intent = graph.proposal.predicate.intent;
  if (intent.mode !== 'unspecified') return intent.value;
  const rationale = graph.proposal.predicate.rationale;
  return rationale.mode === 'unspecified' ? null : rationale.value;
}

export function semanticContentFromTransitionState(
  state: VerifiedCommitGraph['state']
): SemanticContent & { rootValues?: Record<string, unknown> } {
  try {
    return decodeRepositorySemanticContentState(state);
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
      };
    }
    throw error;
  }
}

export async function commitReadFields(
  db: RepositoryDB,
  projectId: string,
  graph: VerifiedCommitGraph,
  receipt: Awaited<ReturnType<typeof findTransitionCommitReceipt>>,
  summary = false
) {
  const audit = await getRepositoryDecisionAuditByDigest(
    db,
    projectId,
    graph.commit.decision.digest
  );
  const moves = summary
    ? []
    : await commitMoves(
        db,
        projectId,
        describeCommitV2(graph.commit).digest,
        graph.commit.parents.map((parent) => parent.digest)
      );
  return {
    project_id: projectId,
    branch: audit?.refName ?? 'unknown',
    committed_by: receipt?.actor ?? null,
    decided_by: audit?.actor ?? null,
    operation_count: graph.effect.operations.length,
    ...(summary ? {} : { content: semanticContentFromTransitionState(graph.state) }),
    message: proposalMessage(graph),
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

export type HistoryPage = { limit: number; offset: number; summary: boolean };

async function withCommitFields(
  db: RepositoryDB,
  projectId: string,
  entry: CommitHistoryEntry,
  summary: boolean
) {
  const [graph, receipt] = await Promise.all([
    getVerifiedTransitionCommitGraph(db, projectId, entry.id),
    findTransitionCommitReceipt(db, projectId, entry.id),
  ]);
  if (!graph) throw new Error(`Missing Commit graph for ${entry.id}`);
  return { ...entry, ...(await commitReadFields(db, projectId, graph, receipt, summary)) };
}

export type HistoryCommit = Awaited<ReturnType<typeof withCommitFields>>;
/** Branches share most of their history, so one request reads each commit once. */
export type HistoryReads = Map<string, Promise<HistoryCommit | undefined>>;

export async function listCommitHistoryForRef(
  db: RepositoryDB,
  projectId: string,
  refName: string,
  options: HistoryPage,
  reads: HistoryReads = new Map()
) {
  const head = await getTransitionRefHead(db, { projectId, refName });
  if (head.format === 'empty') return [];
  const read = async (digest: string) => {
    const entry =
      digest === head.head
        ? projectCommitV2(head.commit, head.recordedAt)
        : await getCommitHistoryEntry(db, projectId, digest);
    return entry ? withCommitFields(db, projectId, entry, options.summary) : undefined;
  };
  const commits: HistoryCommit[] = [];
  const seen = new Set<string>();
  const stack = [head.head];
  while (stack.length > 0 && commits.length < options.limit + options.offset) {
    const digest = stack.shift()!;
    if (seen.has(digest)) continue;
    seen.add(digest);
    const known = reads.get(digest) ?? read(digest);
    reads.set(digest, known);
    const commit = await known;
    if (!commit) continue;
    commits.push(commit);
    stack.push(...commit.parents);
  }
  return commits.slice(options.offset, options.offset + options.limit);
}
