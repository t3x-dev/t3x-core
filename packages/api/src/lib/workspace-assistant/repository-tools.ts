import type { DraftActionActor, DraftDocument } from '@t3x-dev/application';
import {
  type AnyDB,
  findBranchesByProject,
  findRepositoryObjectAddress,
  findTransitionCommitReceipt,
  getVerifiedTransitionCommitGraph,
  listRepositoryObjectAddresses,
} from '@t3x-dev/storage';
import { z } from 'zod';
import { commitDistances } from '../commit-distances';
import { commitReadFields, listCommitHistoryForRef } from '../commit-reading';
import type { AssistantCapabilities } from './contracts';
import { documentChanges, RESULT_CHARS, readPart } from './document-parts';
import type { ToolContext } from './tool-context';

const PAGE = 20;
const DIGEST = /^sha256:[0-9a-f]{64}$/;

/** A branch stands for its latest commit, a number for the commit that the History page calls so. */
async function findCommit(db: AnyDB, projectId: string, name: string) {
  const branches = await findBranchesByProject(db, { projectId, limit: 1000, offset: 0 });
  const branch = branches.find((item) => item.name === name);
  if (branch) return { digest: branch.headCommitHash ?? undefined, branch: name };
  if (DIGEST.test(name)) return { digest: name };
  const number = /^#?([1-9]\d{0,14})$/.exec(name.trim())?.[1];
  const address =
    number && (await findRepositoryObjectAddress(db, projectId, 'commit', { number }));
  return address ? { digest: address.id } : undefined;
}

const stateOf = async (db: AnyDB, projectId: string, digest: string) =>
  (await getVerifiedTransitionCommitGraph(db, projectId, digest))?.state.value as
    | DraftDocument
    | undefined;

/**
 * What a branch adds to another one, value by value. As on a pull request, it counts from the
 * commit that both build on, so newer work on the other branch never reads as removed.
 */
export async function branchChanges(
  db: AnyDB,
  projectId: string,
  from: string,
  to: string,
  skip = 0,
  budget = RESULT_CHARS - 2_000
) {
  const { ahead, behind, mergeBase } = await commitDistances(db, projectId, to, from);
  const [before, after] = await Promise.all([
    mergeBase ? stateOf(db, projectId, mergeBase) : {},
    stateOf(db, projectId, to),
  ]);
  if (before === undefined || after === undefined) return;
  return { newCommits: ahead, behind, ...documentChanges(before, after, skip, budget) };
}

/** Read what is committed in this project. Commits never change, so nothing here is pinned. */
export function createRepositoryTools(
  db: AnyDB,
  actor: DraftActionActor,
  { capability, prepared, version }: ToolContext
): AssistantCapabilities {
  if (!prepared.input.richMessages) return {};
  const { projectId } = prepared.input;
  const currentBranch = prepared.basis.refName;
  const by = (who?: { kind: string; id: string } | null) =>
    who ? (who.id === actor.id ? 'the user you talk with' : who.kind) : 'unknown';
  const from = z
    .number()
    .int()
    .min(0)
    .default(0)
    .describe('Leave at 0. Only send the nextFrom of an earlier result to read on.');
  const unknown = (name: string) => ({
    ...version,
    error: `There is no branch or commit called ${name}.`,
  });

  return {
    readCommits: capability(
      'readCommits',
      'Read the saved history. Without a commit, it lists the commits of a branch, newest first, with their message, time and branches of this project. With a commit number, it shows exactly what that commit changed. With a commit and a path, it reads that part as it was then. History is context, not source evidence.',
      z
        .object({
          branch: z.string().trim().min(1).max(200).default(currentBranch),
          commit: z.string().trim().min(1).max(200).optional().describe('A commit number.'),
          path: z.string().max(1000).optional().describe('Only with a commit.'),
          from,
        })
        .strict(),
      async ({ branch, commit, path, from }) => {
        if (commit) {
          const { digest } = (await findCommit(db, projectId, commit)) ?? {};
          const graph = digest && (await getVerifiedTransitionCommitGraph(db, projectId, digest));
          if (!graph) return unknown(commit);
          const after = graph.state.value as DraftDocument;
          if (path !== undefined) return { ...version, commit, ...readPart(after, path, from) };
          const receipt = await findTransitionCommitReceipt(db, projectId, digest);
          const { message, committed_by } = await commitReadFields(db, projectId, graph, receipt);
          return {
            ...version,
            commit,
            message,
            by: by(committed_by),
            at: graph.recordedAt,
            ...documentChanges(graph.base.value as DraftDocument, after, from),
          };
        }
        const branches = await findBranchesByProject(db, { projectId, limit: 1000, offset: 0 });
        if (!branches.some(({ name }) => name === branch)) return unknown(branch);
        const rows = await listCommitHistoryForRef(db, projectId, branch, {
          limit: PAGE + 1,
          offset: from,
          summary: true,
        });
        const shown = rows.slice(0, PAGE);
        const numbers = await listRepositoryObjectAddresses(
          db,
          projectId,
          'commit',
          shown.map(({ id }) => id)
        );
        return {
          ...version,
          branch,
          commits: shown.map((row) => ({
            commit: numbers.get(row.id) ?? row.id,
            message: row.message?.slice(0, 300) ?? null,
            by: by(row.committed_by),
            at: row.recordedAt,
          })),
          ...(rows.length > PAGE ? { nextFrom: from + PAGE } : {}),
          otherBranches: branches
            .filter(({ name }) => name !== branch)
            .slice(0, 50)
            .map(({ name }) => name),
        };
      }
    ),
    compareVersions: capability(
      'compareVersions',
      'Show the values that differ between two saved versions, each a branch name or a commit number. Two branches compare like a pull request: what "to" adds to "from". Only committed changes count, never the Draft.',
      z
        .object({
          from: z.string().trim().min(1).max(200).default('main'),
          to: z.string().trim().min(1).max(200).default(currentBranch),
          skip: from,
        })
        .strict(),
      async ({ from, to, skip }) => {
        const [base, target] = await Promise.all([
          findCommit(db, projectId, from),
          findCommit(db, projectId, to),
        ]);
        if (!base) return unknown(from);
        if (!target) return unknown(to);
        if (!base.digest || !target.digest)
          return { ...version, error: `${base.digest ? to : from} has no commit yet.` };
        if (base.branch && target.branch) {
          const changes = await branchChanges(db, projectId, base.digest, target.digest, skip);
          return changes ? { ...version, from, to, ...changes } : unknown(to);
        }
        const [before, after] = await Promise.all([
          stateOf(db, projectId, base.digest),
          stateOf(db, projectId, target.digest),
        ]);
        if (before === undefined) return unknown(from);
        if (after === undefined) return unknown(to);
        return { ...version, from, to, ...documentChanges(before, after, skip) };
      }
    ),
  };
}
