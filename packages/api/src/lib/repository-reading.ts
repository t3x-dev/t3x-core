import type { DraftDocument } from '@t3x-dev/application';
import {
  type AnyDB,
  findBranchesByProject,
  findRepositoryObjectAddress,
  findTransitionCommitReceipt,
  getVerifiedTransitionCommitGraph,
  listRepositoryObjectAddresses,
} from '@t3x-dev/storage';
import { normalizeYSchemaObject } from '@t3x-dev/yschema';
import { commitDistances } from './commit-distances';
import { commitReadFields, listCommitHistoryForRef } from './commit-reading';
import { readRequests } from './request-notes';
import { semanticSchemaLayout } from './semantic-schema-layout';
import {
  documentChanges,
  RESULT_CHARS,
  readPart,
  searchDocument,
} from './workspace-assistant/document-parts';
import { readCommittedSchemaBinding } from './workspace-schema-review';
import { schemaRootKeyFromBinding } from './yschema-registry';

/** What the Workspace assistant and connected apps read: small parts, never a whole repository. */

const PAGE = 20;
const DIGEST = /^sha256:[0-9a-f]{64}$/;

/** A branch stands for its latest commit, a number for the commit that the History page calls so. */
export async function findCommit(db: AnyDB, projectId: string, name: string) {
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

type Author = { kind: string; id: string } | null | undefined;

const unknown = (name: string) => ({ error: `There is no branch or commit called ${name}.` });

/** One part of a branch or commit, or an outline with paths to open next. */
export async function readContent(
  db: AnyDB,
  projectId: string,
  { at, path, from }: { at: string; path: string; from: number }
) {
  const found = await findCommit(db, projectId, at);
  if (!found) return unknown(at);
  if (!found.digest) return { error: `${at} has no commit yet.` };
  const content = await stateOf(db, projectId, found.digest);
  return content === undefined ? unknown(at) : { at, ...readPart(content, path, from) };
}

/** What the Schema of a branch or commit asks: every field with its path, limits and meaning. */
export async function readSchema(
  db: AnyDB,
  projectId: string,
  { at, path, from }: { at: string; path: string; from: number }
) {
  const found = await findCommit(db, projectId, at);
  if (!found) return unknown(at);
  if (!found.digest) return { error: `${at} has no commit yet.` };
  const bound = await readCommittedSchemaBinding(db, projectId, found.digest);
  if (bound?.status !== 'bound' || !bound.definition)
    return {
      at,
      schema: null,
      note:
        bound?.status === 'unbound'
          ? 'This version has no Schema. Any structure can be committed.'
          : 'T3X cannot tell which Schema this version used.',
    };
  const layout = semanticSchemaLayout(
    normalizeYSchemaObject(bound.definition),
    schemaRootKeyFromBinding(bound.bindings[0])
  );
  // A part is found by its path, and a path needs plain JSON.
  return { at, ...readPart(JSON.parse(JSON.stringify(layout)) as DraftDocument, path, from) };
}

export async function searchContent(
  db: AnyDB,
  projectId: string,
  { at, query, from }: { at: string; query: string; from: number }
) {
  const found = await findCommit(db, projectId, at);
  if (!found) return unknown(at);
  if (!found.digest) return { error: `${at} has no commit yet.` };
  const content = await stateOf(db, projectId, found.digest);
  return content === undefined ? unknown(at) : { at, ...searchDocument(content, query, from) };
}

/** What one commit changed, and what was asked for it. */
export async function readCommit(
  db: AnyDB,
  projectId: string,
  { commit, from, by }: { commit: string; from: number; by: (who: Author) => string }
) {
  const { digest } = (await findCommit(db, projectId, commit)) ?? {};
  const graph = digest && (await getVerifiedTransitionCommitGraph(db, projectId, digest));
  if (!graph) return unknown(commit);
  const receipt = await findTransitionCommitReceipt(db, projectId, digest);
  const { message, committed_by, decided_by } = await commitReadFields(
    db,
    projectId,
    graph,
    receipt
  );
  return {
    commit,
    message,
    // A merge has no committer of its own: it is recorded under who decided it.
    by: by(committed_by ?? decided_by),
    at: graph.recordedAt,
    ...(await readRequests(db, projectId, graph.proposal)),
    ...documentChanges(graph.base.value as DraftDocument, graph.state.value as DraftDocument, from),
  };
}

/** The commits of a branch, newest first. */
export async function listCommits(
  db: AnyDB,
  projectId: string,
  { branch, from, by }: { branch: string; from: number; by: (who: Author) => string }
) {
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
    branch,
    commits: shown.map((row) => ({
      commit: numbers.get(row.id) ?? row.id,
      message: row.message?.slice(0, 300) ?? null,
      by: by(row.committed_by ?? row.decided_by),
      at: row.recordedAt,
    })),
    ...(rows.length > PAGE ? { nextFrom: from + PAGE } : {}),
    otherBranches: branches
      .filter(({ name }) => name !== branch)
      .slice(0, 50)
      .map(({ name }) => name),
  };
}

/** The values that differ between two saved versions. Two branches compare like a pull request. */
export async function compareVersions(
  db: AnyDB,
  projectId: string,
  { from, to, skip }: { from: string; to: string; skip: number }
) {
  const [base, target] = await Promise.all([
    findCommit(db, projectId, from),
    findCommit(db, projectId, to),
  ]);
  if (!base) return unknown(from);
  if (!target) return unknown(to);
  if (!base.digest || !target.digest)
    return { error: `${base.digest ? to : from} has no commit yet.` };
  if (base.branch && target.branch) {
    const changes = await branchChanges(db, projectId, base.digest, target.digest, skip);
    return changes ? { from, to, ...changes } : unknown(to);
  }
  const [before, after] = await Promise.all([
    stateOf(db, projectId, base.digest),
    stateOf(db, projectId, target.digest),
  ]);
  if (before === undefined) return unknown(from);
  if (after === undefined) return unknown(to);
  return { from, to, ...documentChanges(before, after, skip) };
}
