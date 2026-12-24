import type { ApiCommit } from '@/types/api';

export type CommitRange = {
  revisions: ApiCommit[];
  missing?: string;
  direction?: 'forward' | 'reverse' | 'separate';
};

/** Direction follows links, never timestamps or repository numbers. The earlier
 * endpoint is excluded, so the range describes the steps from it to the later one. */
export function firstParentRange(
  known: Map<string, ApiCommit>,
  base: ApiCommit,
  target: ApiCommit
): CommitRange {
  function chain(start: ApiCommit, stop: string) {
    const revisions: ApiCommit[] = [];
    const visited = new Set<string>();
    let hash: string | undefined = start.hash;
    while (hash && hash !== stop) {
      if (visited.has(hash)) throw new Error('History contains a cycle.');
      visited.add(hash);
      const commit = known.get(hash);
      if (!commit) break;
      revisions.push(commit);
      hash = commit.parents[0];
    }
    return { revisions, hash };
  }
  const forward = chain(target, base.hash);
  if (forward.hash === base.hash)
    return { revisions: forward.revisions.reverse(), direction: 'forward' };
  const reverse = chain(base, target.hash);
  if (reverse.hash === target.hash) return { revisions: reverse.revisions, direction: 'reverse' };
  const common = new Set(forward.revisions.map((commit) => commit.hash));
  if (reverse.revisions.some((commit) => common.has(commit.hash)) || forward.hash === reverse.hash)
    return { revisions: [], direction: 'separate' };
  const next = forward.revisions.length <= reverse.revisions.length ? forward.hash : reverse.hash;
  return { revisions: [], missing: next ?? forward.hash ?? reverse.hash };
}

/** An unloaded path cannot prove that a commit is absent from a branch. */
export function containsCommit(known: Map<string, ApiCommit>, head: string, hash: string) {
  const seen = new Set<string>();
  const pending = [head];
  let incomplete = false;
  while (pending.length) {
    const current = pending.pop()!;
    if (current === hash) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    const commit = known.get(current);
    if (commit) pending.push(...commit.parents);
    else incomplete = true;
  }
  return incomplete ? undefined : false;
}

/** Exclude every ancestor already reachable from the first parent. A shared
 * ancestor is neither a new contribution nor a second copy of the same work. */
export function mergeRange(known: Map<string, ApiCommit>, merge: ApiCommit): CommitRange {
  const [base, ...sources] = merge.parents;
  const seen = new Set([merge.hash]);
  const revisions: ApiCommit[] = [];
  for (const roots of [[base], sources]) {
    const todo = roots.toReversed();
    while (todo.length) {
      const hash = todo.pop()!;
      if (!hash || seen.has(hash)) continue;
      const commit = known.get(hash);
      if (!commit) return { revisions: [], missing: hash };
      seen.add(hash);
      if (roots === sources) revisions.push(commit);
      todo.push(...commit.parents.toReversed());
    }
  }
  return { revisions };
}
