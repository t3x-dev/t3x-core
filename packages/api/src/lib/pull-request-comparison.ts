import { z } from '@hono/zod-openapi';
import { diffCommits, type SemanticContent } from '@t3x-dev/core';
import {
  type AnyDB,
  type Branch,
  getYOpsForTransitionCommit,
  type PullRequest as StoredPullRequest,
  TransitionHistoryReader,
} from '@t3x-dev/storage';
import { commitDistances } from './commit-distances';
import { hasRepositorySchemaChanges } from './repository-schema-merge';
import {
  getRepositoryMergeCommit,
  RepositoryStateDomainUnsupportedError,
} from './repository-state-transition';

/**
 * The words of a new pull request: what a person wrote about the branch, or else its name, so that
 * "one-more-night" reads as "One more night". An AI tool marks its own branch to find it again.
 */
export function suggestedPullRequestWords(branch: { name: string; description?: string | null }) {
  const written = branch.description?.trim() ?? '';
  const description = /^Started by t3x_propose_change, request \S+$/.test(written) ? '' : written;
  const name = branch.name.replace(/[-_\s]+/g, ' ').trim() || branch.name;
  return { title: description || name.charAt(0).toUpperCase() + name.slice(1), description };
}

const ComparedBranchSchema = z.object({
  id: z.string(),
  branch: z.string(),
  base_branch: z.string(),
  title: z.string(),
  description: z.string(),
  head_commit_id: z.string(),
  base_commit_id: z.string().nullable(),
  merge_base_commit_id: z.string().nullable(),
  head_commit_number: z.string().optional(),
  base_commit_number: z.string().optional(),
  merge_base_commit_number: z.string().optional(),
  updated_at: z.string(),
  ahead_by: z.number().int().nonnegative(),
  behind_by: z.number().int().nonnegative(),
  yops_changes: z.number().int().nonnegative(),
  changed_nodes: z.number().int().nonnegative(),
  output_impacts: z.number().int().nonnegative(),
  source_refs: z.number().int().nonnegative(),
  schema: z.string(),
  status: z.enum(['ready', 'already_open', 'no_changes', 'base_empty']),
  status_label: z.string(),
  open_pull_request_number: z.number().int().positive().nullable(),
});

// A branch may point at a verified State which this comparison codec cannot read.
// Never describe a missing comparison as zero changes or hide other candidates.
export const PullRequestCompareCandidateSchema = z.union([
  ComparedBranchSchema,
  ComparedBranchSchema.extend({
    status: z.literal('unavailable'),
    ahead_by: z.null(),
    behind_by: z.null(),
    changed_nodes: z.null(),
    yops_changes: z.null(),
    output_impacts: z.null(),
    source_refs: z.null(),
    merge_base_commit_id: z.null(),
  }),
]);

export type PullRequestCompareCandidate = z.infer<typeof PullRequestCompareCandidateSchema>;

export interface RepositoryCommitView {
  format: NonNullable<Awaited<ReturnType<typeof getRepositoryMergeCommit>>>['format'];
  hash: string;
  project_id: string;
  parents: string[];
  content: SemanticContent;
  schema: string;
  yops_log_ids: string[];
  sources: unknown[];
}

export async function loadRepositoryCommit(
  db: AnyDB,
  projectId: string,
  digest: string
): Promise<RepositoryCommitView | null> {
  const commit = await getRepositoryMergeCommit(db, digest, projectId);
  if (commit === null) return null;
  const yopsRows = await getYOpsForTransitionCommit(db, projectId, digest);
  return {
    format: commit.format,
    hash: commit.digest,
    project_id: commit.projectId,
    parents: commit.parents,
    content: commit.semanticContent,
    schema: commit.schema,
    yops_log_ids: yopsRows.map((row) => row.id),
    sources: [...commit.evidence],
  };
}

function summarizeCommitChanges(source: RepositoryCommitView, target: RepositoryCommitView) {
  const diff = diffCommits(target.content, source.content);
  const changedNodes = diff.modified.length + diff.onlyInSource.length + diff.onlyInTarget.length;
  const changedRelations = diff.relationsAdded.length + diff.relationsRemoved.length;
  return { changedNodes, hasChanges: changedNodes > 0 || changedRelations > 0 };
}

/** A branch's changes are measured from the merge base, so target-only work never reads as removed. */
export async function summarizeBranchChanges(
  db: AnyDB,
  projectId: string,
  sourceCommit: RepositoryCommitView,
  targetCommit: RepositoryCommitView,
  mergeBase: string | null
) {
  const baseCommit =
    mergeBase === null || mergeBase === targetCommit.hash
      ? targetCommit
      : await loadRepositoryCommit(db, projectId, mergeBase);
  if (
    !baseCommit ||
    sourceCommit.format !== targetCommit.format ||
    baseCommit.format !== sourceCommit.format ||
    (sourceCommit.format === 'document' && mergeBase === null)
  )
    throw new RepositoryStateDomainUnsupportedError(
      'Branches must share a compatible merge base and document format.'
    );
  const summary = summarizeCommitChanges(sourceCommit, baseCommit);
  return {
    ...summary,
    hasChanges:
      summary.hasChanges ||
      (await hasRepositorySchemaChanges(db, projectId, sourceCommit.hash, baseCommit.hash)),
  };
}

export async function buildCompareCandidates(
  db: AnyDB,
  projectId: string,
  baseBranch: Branch,
  branches: Branch[],
  activePullRequests: StoredPullRequest[]
): Promise<PullRequestCompareCandidate[]> {
  const comparisonBranches = branches.filter(
    (branch) => branch.name !== baseBranch.name && branch.headCommitHash
  );
  // A lone committed base has nothing to compare. Return its branch metadata
  // without decoding the immutable head; semantic decoding belongs to an
  // actual comparison, not to populating the base selector.
  if (comparisonBranches.length === 0) return [];

  const requiresSemanticComparison = comparisonBranches.some(
    (branch) => branch.headCommitHash !== baseBranch.headCommitHash
  );
  const targetRead =
    baseBranch.headCommitHash && requiresSemanticComparison
      ? loadRepositoryCommit(db, projectId, baseBranch.headCommitHash)
      : null;

  const openByBranch = new Map(
    activePullRequests.map((pullRequest) => [
      `${pullRequest.targetBranch}:${pullRequest.sourceBranch}`,
      pullRequest.number,
    ])
  );

  const candidates = await Promise.all(
    comparisonBranches.map(async (branch): Promise<PullRequestCompareCandidate | null> => {
      const openPullRequestNumber = openByBranch.get(`${baseBranch.name}:${branch.name}`) ?? null;
      if (!branch.headCommitHash) return null;
      const refs = {
        id: `${projectId}:compare:${branch.branchId}`,
        branch: branch.name,
        base_branch: baseBranch.name,
        // A pull request already names its branches. Only words that a person wrote describe it.
        ...suggestedPullRequestWords(branch),
        head_commit_id: branch.headCommitHash,
        base_commit_id: baseBranch.headCommitHash,
        updated_at: branch.updatedAt.toISOString(),
        open_pull_request_number: openPullRequestNumber,
      };
      if (branch.headCommitHash === baseBranch.headCommitHash) {
        return {
          ...refs,
          merge_base_commit_id: baseBranch.headCommitHash,
          ahead_by: 0,
          behind_by: 0,
          yops_changes: 0,
          changed_nodes: 0,
          output_impacts: 0,
          source_refs: 0,
          schema: 't3x/commit/v2',
          status: openPullRequestNumber ? 'already_open' : 'no_changes',
          status_label: openPullRequestNumber
            ? `PR #${openPullRequestNumber} already open`
            : 'No semantic changes',
        };
      }
      try {
        const targetCommit = await targetRead;
        if (baseBranch.headCommitHash && !targetCommit) return null;
        const sourceCommit = await loadRepositoryCommit(db, projectId, branch.headCommitHash);
        if (!sourceCommit) return null;
        const distances = targetCommit
          ? await commitDistances(db, projectId, sourceCommit.hash, targetCommit.hash)
          : {
              ahead: (await new TransitionHistoryReader(db, projectId).distances(sourceCommit.hash))
                .size,
              behind: 0,
              mergeBase: null,
            };
        const { changedNodes, hasChanges: hasSemanticChanges } = targetCommit
          ? await summarizeBranchChanges(
              db,
              projectId,
              sourceCommit,
              targetCommit,
              distances.mergeBase
            )
          : summarizeCommitChanges(sourceCommit, {
              ...sourceCommit,
              content: { trees: [], relations: [] },
            });
        const hasChanges = distances.ahead > 0 && hasSemanticChanges;
        const status = !targetCommit
          ? 'base_empty'
          : openPullRequestNumber
            ? 'already_open'
            : hasChanges
              ? 'ready'
              : 'no_changes';
        return {
          ...refs,
          merge_base_commit_id: distances.mergeBase,
          ahead_by: distances.ahead,
          behind_by: distances.behind,
          yops_changes: sourceCommit.yops_log_ids.length,
          changed_nodes: changedNodes,
          output_impacts: 0,
          source_refs: sourceCommit.sources?.length ?? 0,
          schema: sourceCommit.schema,
          status,
          status_label:
            status === 'already_open'
              ? `PR #${openPullRequestNumber} already open`
              : status === 'ready'
                ? 'Available'
                : status === 'base_empty'
                  ? 'Base has no commit'
                  : distances.ahead === 0 && distances.behind > 0
                    ? 'Behind base'
                    : hasSemanticChanges
                      ? 'No changes'
                      : 'No semantic changes',
        };
      } catch (error) {
        if (!(error instanceof RepositoryStateDomainUnsupportedError)) throw error;
        return {
          ...refs,
          merge_base_commit_id: null,
          ahead_by: null,
          behind_by: null,
          yops_changes: null,
          changed_nodes: null,
          output_impacts: null,
          source_refs: null,
          schema: 't3x/commit/v2',
          status: 'unavailable',
          status_label: 'State format unavailable for comparison',
        };
      }
    })
  );
  return candidates.filter(
    (candidate): candidate is PullRequestCompareCandidate => candidate !== null
  );
}
