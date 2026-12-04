/**
 * useBranches — branch dropdown data + creation for a project.
 *
 * Consolidates branch listing and creation so
 * components never reach into `@/infrastructure/*` directly.
 *
 * The branches table is the canonical inventory. Commit labels are historical
 * metadata and must not surface as switchable branches.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatUserFacingError } from '@/domain/format/errors';
import { COMMIT_CREATED_EVENT, isCommitCreatedForProject } from '@/hooks/commits/commitEvents';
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

export interface UseBranchesResult {
  branchHeads: Readonly<Record<string, string | null>>;
  branches: string[];
  loading: boolean;
  hasFullList?: boolean;
  error: string | null;
  refresh: () => Promise<boolean>;
  create: (name: string, parentBranch: string, headCommitHash?: string) => Promise<Branch>;
}

export function useBranches(
  projectId: string | null,
  enabled: boolean,
  initialBranch?: { name: string; headCommitHash: string | null }
): UseBranchesResult {
  const scope = useMemo(
    () => ({ active: true, read: 0, completedRead: 0, creates: new Map<string, object>() }),
    [projectId, enabled]
  );
  const activeScope = useRef(scope);
  activeScope.current = scope;
  const [snapshot, setSnapshot] = useState<{
    scope: typeof scope;
    branches: string[];
    branchHeads: Record<string, string | null>;
    loading: boolean;
    error: string | null;
  }>();

  const refresh = useCallback(
    async (invalidated?: { branch: string }) => {
      if (!projectId || !enabled || !scope.active || activeScope.current !== scope) return false;
      const request = ++scope.read;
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
          loading: true,
          error: previous?.error ?? null,
        };
      });
      try {
        const branchData = await listBranches(projectId);
        if (!isCurrent()) return false;
        const registeredBranches = (branchData.branches ?? []) as Branch[];
        scope.completedRead = request;
        setSnapshot({
          scope,
          branches: dedupSortedBranches(registeredBranches.map((branch) => branch.name)),
          branchHeads: Object.fromEntries(
            registeredBranches.map((branch) => [branch.name, branch.head_commit_hash ?? null])
          ),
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
            loading: false,
            error: formatUserFacingError(cause, 'Could not load branches.'),
          }));
        return false;
      }
    },
    [projectId, enabled, initialBranch, scope]
  );

  useEffect(() => {
    scope.active = true;
    if (!initialBranch) void refresh();
    return () => {
      scope.active = false;
      ++scope.read;
    };
  }, [initialBranch, refresh, scope]);

  useEffect(() => {
    if (!enabled || !projectId) return;
    const onCommitCreated = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      if (isCommitCreatedForProject(detail, projectId) && detail.branch) {
        void refresh({ branch: detail.branch });
      }
    };
    window.addEventListener(COMMIT_CREATED_EVENT, onCommitCreated);
    return () => window.removeEventListener(COMMIT_CREATED_EVENT, onCommitCreated);
  }, [enabled, projectId, refresh]);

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
          false,
          headCommitHash
        );
        if (!scope.active || activeScope.current !== scope || scope.creates.get(name) !== request)
          return branch;
        // A list started before this acknowledgement may omit the new branch.
        ++scope.read;
        setSnapshot((current) => ({
          scope,
          branches: dedupSortedBranches([
            ...(current?.scope === scope ? current.branches : []),
            branch.name,
          ]),
          branchHeads: {
            ...(current?.scope === scope ? current.branchHeads : {}),
            [branch.name]:
              scope.completedRead > readAtStart &&
              current?.scope === scope &&
              Object.hasOwn(current.branchHeads, branch.name)
                ? current.branchHeads[branch.name]
                : (branch.head_commit_hash ?? null),
          },
          loading: false,
          error: current?.scope === scope ? current.error : null,
        }));
        return branch;
      } finally {
        if (scope.creates.get(name) === request) scope.creates.delete(name);
      }
    },
    [projectId, enabled, scope]
  );

  const current = enabled && projectId && snapshot?.scope === scope ? snapshot : undefined;
  return {
    branchHeads:
      current?.branchHeads ??
      (initialBranch ? { [initialBranch.name]: initialBranch.headCommitHash } : {}),
    branches: current?.branches ?? (initialBranch ? [initialBranch.name] : []),
    loading: Boolean(enabled && projectId && (current?.loading ?? !initialBranch)),
    hasFullList: scope.completedRead > 0,
    error: current?.error ?? null,
    refresh,
    create,
  };
}
