/**
 * useBranches — branch dropdown data + creation for a project.
 *
 * Consolidates branch listing and creation so
 * components never reach into `@/infrastructure/*` directly.
 *
 * The branches table is the canonical inventory. Commit labels are historical
 * metadata and must not surface as switchable branches.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { formatUserFacingError } from '@/domain/format/errors';
import { subscribeProjectCommits } from '@/hooks/commits/commitEvents';
import { createBranch, listBranches } from '@/infrastructure/branches';
import type { Branch } from '@/infrastructure/types';

function dedupSortedBranches(names: Iterable<string>): string[] {
  const set = new Set<string>(names);
  return Array.from(set).sort((a, b) => {
    if (a === 'main') return -1;
    if (b === 'main') return 1;
    return a.localeCompare(b);
  });
}

function branchInfo({ updated_at, parent_branch, description, rules }: Branch) {
  return {
    updatedAt: updated_at,
    parent: parent_branch,
    description,
    /** A commit straight to this branch is refused. Changes come in through a pull request. */
    needsPullRequest: rules?.commit.require_pull_request === true,
  };
}

export interface UseBranchesResult {
  branchHeads: Readonly<Record<string, string | null>>;
  branchInfo: Readonly<Record<string, ReturnType<typeof branchInfo>>>;
  branches: string[];
  loading: boolean;
  hasFullList?: boolean;
  awaitingStateHead: boolean;
  isStateHeadCurrent: () => boolean;
  error: string | null;
  refresh: () => Promise<boolean>;
  create: (name: string, parentBranch: string, headCommitHash?: string) => Promise<Branch>;
}

export function useBranches(
  projectId: string | null,
  enabled: boolean,
  initialBranch?: { name: string; headCommitHash: string | null },
  stateBranch?: string
): UseBranchesResult {
  const scope = useMemo(
    () => ({
      active: true,
      read: 0,
      pendingRead: 0,
      completedRead: 0,
      invalidated: new Map<string, number>(),
      creates: new Map<string, object>(),
    }),
    [projectId, enabled]
  );
  // Only a reread caused by a known change to this branch can stand in for entering again.
  const entryRead = useMemo(() => {
    if (!stateBranch) return 0;
    const invalidated = scope.invalidated.get(stateBranch) ?? 0;
    if (scope.pendingRead && invalidated > scope.completedRead) return scope.pendingRead;
    return scope.read + 1;
  }, [scope, stateBranch]);
  const activeScope = useRef(scope);
  activeScope.current = scope;
  const lastInvalidation = stateBranch ? (scope.invalidated.get(stateBranch) ?? 0) : 0;
  const isStateHeadCurrent = useCallback(
    () =>
      scope.active &&
      activeScope.current === scope &&
      (!stateBranch || (scope.invalidated.get(stateBranch) ?? 0) === lastInvalidation),
    [scope, stateBranch, lastInvalidation]
  );
  const [snapshot, setSnapshot] = useState<{
    scope: typeof scope;
    branches: string[];
    branchHeads: Record<string, string | null>;
    branchInfo: UseBranchesResult['branchInfo'];
    verifiedRead: number;
    loading: boolean;
    error: string | null;
  }>();

  const refresh = useCallback(
    async (invalidated?: { branch: string }) => {
      if (!projectId || !enabled || !scope.active || activeScope.current !== scope) return false;
      const request = ++scope.read;
      scope.pendingRead = request;
      if (invalidated) scope.invalidated.set(invalidated.branch, request);
      const isCurrent = () =>
        scope.active && activeScope.current === scope && request === scope.read;
      setSnapshot((current) => {
        const previous = current?.scope === scope ? current : undefined;
        const branchHeads = {
          ...(previous?.branchHeads ??
            (initialBranch ? { [initialBranch.name]: initialBranch.headCommitHash } : {})),
        };
        // A State view opened before this read completes must not pin the superseded HEAD.
        if (invalidated?.branch) delete branchHeads[invalidated.branch];
        return {
          scope,
          branches: previous?.branches ?? (initialBranch ? [initialBranch.name] : []),
          branchHeads,
          branchInfo: previous?.branchInfo ?? {},
          verifiedRead: previous?.verifiedRead ?? 0,
          loading: true,
          error: previous?.error ?? null,
        };
      });
      try {
        let page = await listBranches(projectId);
        if (!isCurrent()) return false;
        // A name outside the first page must still resolve to a switch, never a creation.
        const registeredBranches = [...page.branches];
        while (page.limit > 0 && page.branches.length === page.limit) {
          const offset = registeredBranches.length;
          page = await listBranches(projectId, offset);
          if (!isCurrent()) return false;
          if (page.offset !== offset) throw new Error('Could not verify the branch list.');
          registeredBranches.push(...page.branches);
        }
        if (
          registeredBranches.some((branch) => branch.project_id && branch.project_id !== projectId)
        )
          throw new Error('Could not verify the branch list for this project.');
        scope.completedRead = request;
        setSnapshot({
          scope,
          branches: dedupSortedBranches(registeredBranches.map((branch) => branch.name)),
          branchHeads: Object.fromEntries(
            registeredBranches.map((branch) => [branch.name, branch.head_commit_hash ?? null])
          ),
          branchInfo: Object.fromEntries(
            registeredBranches.map((branch) => [branch.name, branchInfo(branch)])
          ),
          verifiedRead: request,
          loading: false,
          error: null,
        });
        return true;
      } catch (cause) {
        if (isCurrent())
          setSnapshot((current) => ({
            scope,
            branches: current?.scope === scope ? current.branches : [],
            branchHeads: current?.scope === scope ? current.branchHeads : {},
            branchInfo: current?.scope === scope ? current.branchInfo : {},
            verifiedRead: current?.scope === scope ? current.verifiedRead : 0,
            loading: false,
            error: formatUserFacingError(cause, 'Could not load branches.'),
          }));
        return false;
      } finally {
        if (scope.pendingRead === request) scope.pendingRead = 0;
      }
    },
    [projectId, enabled, initialBranch, scope]
  );

  useLayoutEffect(() => {
    scope.active = true;
    const unsubscribe =
      enabled && projectId
        ? subscribeProjectCommits(projectId, (branch) => void refresh({ branch }))
        : undefined;
    if (!initialBranch) void refresh();
    return () => {
      unsubscribe?.();
      scope.active = false;
      scope.pendingRead = 0;
      ++scope.read;
    };
  }, [enabled, initialBranch, projectId, refresh, scope]);

  const current = enabled && projectId && snapshot?.scope === scope ? snapshot : undefined;
  const verifiedRead = current?.verifiedRead ?? 0;
  const requiredRead = Math.max(entryRead, lastInvalidation);
  const awaitingStateHead =
    verifiedRead < requiredRead && Boolean(entryRead > 1 || initialBranch || lastInvalidation);
  useEffect(() => {
    if (
      requiredRead > scope.read ||
      (requiredRead > scope.completedRead && !scope.pendingRead && !current?.error)
    )
      void refresh();
  }, [requiredRead, refresh, scope, current?.loading, current?.error]);

  const create = useCallback(
    async (name: string, parentBranch: string, headCommitHash?: string) => {
      if (!projectId) throw new Error('A project is required to create a branch.');
      if (!enabled || !scope.active || activeScope.current !== scope)
        throw new Error('Branch context changed. Reopen the branch controls.');
      const request = {};
      const readAtStart = scope.read;
      scope.creates.set(name, request);
      try {
        const branch = await createBranch(
          projectId,
          name,
          parentBranch,
          undefined,
          headCommitHash,
          true
        );
        if (branch.name !== name || (branch.project_id && branch.project_id !== projectId))
          throw new Error('Could not verify the new branch. Refresh the branch list.');
        if (!scope.active || activeScope.current !== scope || scope.creates.get(name) !== request)
          return branch;
        // A list started before this acknowledgement may omit the new branch.
        ++scope.read;
        scope.pendingRead = 0;
        setSnapshot((current) => {
          const previous = current?.scope === scope ? current : undefined;
          const keepNewer =
            scope.completedRead > readAtStart &&
            previous &&
            Object.hasOwn(previous.branchHeads, name);
          return {
            scope,
            branches: dedupSortedBranches([...(previous?.branches ?? []), name]),
            branchHeads: keepNewer
              ? previous.branchHeads
              : { ...previous?.branchHeads, [name]: branch.head_commit_hash ?? null },
            branchInfo: keepNewer
              ? previous.branchInfo
              : { ...previous?.branchInfo, [name]: branchInfo(branch) },
            verifiedRead: previous?.verifiedRead ?? 0,
            loading: false,
            error: previous?.error ?? null,
          };
        });
        return branch;
      } finally {
        if (scope.creates.get(name) === request) scope.creates.delete(name);
      }
    },
    [projectId, enabled, scope]
  );

  return {
    branchHeads:
      current?.branchHeads ??
      (initialBranch ? { [initialBranch.name]: initialBranch.headCommitHash } : {}),
    branchInfo: current?.branchInfo ?? {},
    branches: current?.branches ?? (initialBranch ? [initialBranch.name] : []),
    loading: Boolean(enabled && projectId && (current?.loading ?? !initialBranch)),
    hasFullList: verifiedRead > 0,
    awaitingStateHead,
    isStateHeadCurrent,
    error: current?.error ?? null,
    refresh,
    create,
  };
}
