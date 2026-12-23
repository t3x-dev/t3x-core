'use client';

import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Code2,
  ExternalLink,
  FileText,
  GitCommit,
  History,
  Link2,
  ListTree,
  type LucideIcon,
  Network,
  ShieldCheck,
  TableProperties,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { CanvasWorkspace } from '@/components/canvas';
import { HistoryChangeInspector } from '@/components/history/HistoryChangeInspector';
import historyStyles from '@/components/history/HistoryStructure.module.css';
import { StateNodeHistoryPanel } from '@/components/history/StateNodeHistoryPanel';
import { ErrorMessage, LoadingSpinner } from '@/components/layout/ApiStatus';
import {
  RepositoryAddressContext,
  useRepositoryViewData,
} from '@/components/project/RepositoryRouteContext';
import { StateCodeView } from '@/components/project/StateCodeView';
import { StateOverviewView } from '@/components/project/StateOverviewView';
import { StatePrdReader } from '@/components/project/StatePrdReader';
import { StatePromptReader } from '@/components/project/StatePromptReader';
import { StateScrollArea } from '@/components/project/StateScrollArea';
import { StateSkillReader } from '@/components/project/StateSkillReader';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Tabs } from '@/components/ui/tabs';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { ComposeChangeReason } from '@/components/workspaces/ComposeNodeHistoryPanel';
import {
  buildStructuredStateDiff,
  type StructuredDiffChange,
  type StructuredDiffKind,
} from '@/domain/diff/structuredStateDiff';
import {
  commitByline,
  commitTitle,
  formatDate,
  relativeTime,
  shortHash,
} from '@/domain/format/formatters';
import { checksHref } from '@/domain/project/checks';
import {
  commitStructureHref,
  historyCommitHref,
  stateVersionHref,
} from '@/domain/project/objectLocation';
import {
  getCanonicalRepositoryPath,
  getProjectIdHistoryPath,
  getProjectIdRepoPath,
  repositoryAgentAccessHref,
  repositoryBranch,
  repositoryBranchHref,
  workspaceShellLocation,
} from '@/domain/project/repoPath';
import {
  buildStoredStateRows,
  filterCollapsedStateRows,
  filterStateStructureRows,
  isOverviewFolder,
  isStateStructureRowExpanded,
} from '@/domain/project/stateFieldTable';
import {
  buildCanonicalStateYaml,
  indexStatePointValues,
  resolveStateReaderKind,
  type StateOperationEntry,
  type StatePointRow,
  type StateValidationGapLike,
  selectPrdRenderModel,
  selectPromptRenderModel,
  selectSkillRenderModel,
  workspaceDraftOperationsToStateOperations,
} from '@/domain/project/stateViewModel';
import { stateWorkspaceHref } from '@/domain/project/workspaceEntry';
import type { YSchemaValidationSummary } from '@/domain/project/yschemaValidation';
import { commitSchemaHref, fieldAtBinding } from '@/domain/schemas/schemaReading';
import { repositoryConversationSourceHref } from '@/domain/sourceEvidenceNavigation';
import { authoringSemanticPath } from '@/domain/workspaces/authoringReview';
import { composeDraftChangeCards } from '@/domain/workspaces/composeDraftChanges';
import { useCanvasNodeActions } from '@/hooks/canvas/useCanvasNodeActions';
import { useCommitByHash } from '@/hooks/commits/useCommitByHash';
import { useCommitOperations } from '@/hooks/commits/useCommitOperations';
import { useCommitsList } from '@/hooks/commits/useCommitsList';
import { type CommittedSchemaState, useCommittedSchema } from '@/hooks/commits/useCommittedSchema';
import { useStateFieldModifiedTimes } from '@/hooks/commits/useStateFieldModifiedTimes';
import { type StateReading, useStateReading } from '@/hooks/commits/useStateReading';
import {
  useRepositoryDescription,
  useRepositoryProfile,
} from '@/hooks/projects/useRepositoryProfile';
import { useSkillArtifact } from '@/hooks/projects/useSkillArtifact';
import { useSchemaArtifactRegistry } from '@/hooks/schemas/useSchemaArtifactRegistry';
import { useStateViewPreference } from '@/hooks/shared/useStateViewPreference';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import { useCommitTransitionView } from '@/hooks/workspaces/useCommitTransitionView';
import { useWorkspaceCommitChanges } from '@/hooks/workspaces/useWorkspaceCommitChanges';
import { useCanvasStore } from '@/store/canvasStore';
import type { ApiCommit } from '@/types/api';
import type { WorkspaceCandidate } from '@/types/workspaces';
import { cn } from '@/utils/cn';
import { buildReturnTo, safeInternalReturnTo } from '@/utils/navigationReturn';
import { markNavigationTiming } from '@/utils/navigationTiming';
import { BranchLoadError } from './BranchLoadError';
import { StartRow } from './RepositoryStart';
import { StateArtifactDialog } from './StateArtifactDialog';
import { StateEmptyContent } from './StateEmptyContent';
import { StateFieldDetails } from './StateFieldDetails';
import {
  StateFieldTable,
  StateValueCell,
  stateStructureValueTypographyClass,
} from './StateFieldTable';
import inspectionStyles from './StateInspection.module.css';
import { StatePageFrame } from './StatePageFrame';
import frameStyles from './StatePageFrame.module.css';
import { StatePageToolbar } from './StatePageToolbar';

export type ProjectSnapshotView = 'overview' | 'structure' | 'code';
export type ProjectStateView = ProjectSnapshotView | 'canvas';
type ProjectStateMode = 'snapshot' | 'canvas';
type BranchFocus = string;

interface ProjectStateTabProps {
  commitAddress?: { id: string; number: string };
  repositoryPath?: string;
  repositoryProfile?: import('@t3x-dev/api-client').RepositoryProfile;
  canEditRepository?: boolean;
  canManageAgentAccess?: boolean;
  initialView?: ProjectStateView;
  onRunValidation?: (commitHash: string, schemaName: string) => Promise<void> | void;
  projectId: string;
  projectName: string;
  projectDescription?: string;
  projectTags?: string[];
  projectOwner?: string;
  repositoryNamespace?: string;
  projectVisibility?: string;
  validation?: YSchemaValidationSummary | null;
  validationError?: string | null;
  validationLoading?: boolean;
  validationRunning?: boolean;
  detailsError?: string;
  onRetryDetails?: () => void;
}

interface StateSnapshot {
  commits: ApiCommit[];
  headCommit: ApiCommit | null;
  loading: boolean;
  primaryError: string | null;
  scope: string;
}

const EMPTY_SNAPSHOT: StateSnapshot = {
  commits: [],
  headCommit: null,
  loading: true,
  primaryError: null,
  scope: '',
};

interface StateSnapshotContext {
  commit: ApiCommit;
  error: string | null;
  loading: boolean;
  operations: StateOperationEntry[];
  parentCommit: ApiCommit | null;
}

const SNAPSHOT_VIEWS: Array<{
  id: ProjectSnapshotView;
  label: string;
  subtitle: string;
  icon: typeof TableProperties;
}> = [
  { id: 'overview', label: 'Overview', subtitle: 'introduction and state', icon: FileText },
  { id: 'structure', label: 'Structure', subtitle: 'state tree', icon: TableProperties },
  { id: 'code', label: 'Code', subtitle: 'canonical YAML', icon: Code2 },
];

const EMPTY_BRANCH_HEADS: Readonly<Record<string, string | null>> = {};
function parseStateView(value: string | null, fallback: ProjectStateView): ProjectStateView {
  if (value === 'render') return 'overview';
  if (value === 'canvas') return 'canvas';
  if (value === 'points' || value === 'data') return 'structure';
  return SNAPSHOT_VIEWS.some((view) => view.id === value)
    ? (value as ProjectSnapshotView)
    : fallback;
}

export function ProjectStateTab({
  commitAddress,
  repositoryPath,
  initialView,
  onRunValidation,
  projectId,
  projectName,
  projectDescription,
  projectOwner,
  repositoryNamespace,
  projectVisibility,
  repositoryProfile,
  canEditRepository = false,
  canManageAgentAccess = false,
  validation,
  validationError,
  validationLoading = false,
  validationRunning = false,
  detailsError,
  onRetryDetails,
}: ProjectStateTabProps) {
  const saveRepositoryProfile = useRepositoryProfile(projectId);
  const saveRepositoryDescription = useRepositoryDescription(projectId);
  const pathname = usePathname();
  const { push: pushRoute, replace: replaceRoute } = useRouter();
  const searchParams = useSearchParams();
  const routeQuery = searchParams.toString();
  const routeQueryRef = useRef(routeQuery);
  routeQueryRef.current = routeQuery;
  const branchCreationScope = useMemo(
    () => ({ active: true, request: 0 }),
    [projectId, pathname, routeQuery]
  );
  const activeBranchCreation = useRef(branchCreationScope);
  activeBranchCreation.current = branchCreationScope;
  useEffect(() => {
    branchCreationScope.active = true;
    return () => {
      branchCreationScope.active = false;
      ++branchCreationScope.request;
    };
  }, [branchCreationScope]);
  const { preferredView, remember } = useStateViewPreference(projectId);
  const surface = useViewPreference({
    key: 't3x.state-surface',
    scope: { projectId },
    options: ['snapshot', 'canvas'],
    defaultValue: 'snapshot',
  });
  const snapshotTarget =
    commitAddress || searchParams.has('commit') || searchParams.has('artifact');
  const openingView = searchParams.has('field')
    ? 'structure'
    : !snapshotTarget && surface.value === 'canvas'
      ? 'canvas'
      : preferredView;
  const routeView = parseStateView(searchParams.get('view'), initialView ?? openingView);
  const [activeView, setActiveView] = useState<ProjectStateView>(routeView);
  const snapshotEnabled = activeView !== 'canvas';
  const [lastSnapshotView, setLastSnapshotView] = useState<ProjectSnapshotView>(
    routeView === 'canvas'
      ? initialView === 'canvas'
        ? preferredView
        : (initialView ?? preferredView)
      : routeView
  );
  const branchFocus: BranchFocus = repositoryBranch(pathname, searchParams) ?? 'main';
  const addressedCommit = commitAddress?.id ?? (searchParams.get('commit')?.trim() || undefined);
  const inspectedHead = useMemo<{ hash?: string | null }>(
    () => ({}),
    [projectId, branchFocus, addressedCommit]
  );
  const artifactParam = searchParams.get('artifact')?.trim();
  const artifactCommit = artifactParam === '1' ? addressedCommit : artifactParam || undefined;
  // A card opened over the inspected HEAD keeps the Structure view mounted.
  // A direct preview address can still select its Commit independently of HEAD.
  const focusedCommitHash =
    addressedCommit ?? (artifactCommit === inspectedHead.hash ? undefined : artifactCommit);
  const [snapshotRefreshVersion, setSnapshotRefreshVersion] = useState(0);
  const [dismissedHeadHash, setDismissedHeadHash] = useState<string | null>(null);
  const [freshnessChecking, setFreshnessChecking] = useState(false);
  const checkingFreshness = useRef(false);
  const [lastCheckedAt, setLastCheckedAt] = useState<Date | null>(null);
  const { branches: projectBranches, workspaces: projectWorkspaces } = useRepositoryViewData(
    projectId,
    undefined,
    !focusedCommitHash ? branchFocus : undefined
  );
  const refreshWorkspaces = projectWorkspaces.refresh;
  const {
    branchHeads = EMPTY_BRANCH_HEADS,
    awaitingStateHead: branchHeadUnverified,
    isStateHeadCurrent,
    branches,
    create: createBranch,
    loading: branchesLoading,
    error: branchesError,
    refresh,
  } = projectBranches;
  const { directoryStateEntry } = useContext(RepositoryAddressContext);
  const directoryHead =
    directoryStateEntry?.project.id === projectId &&
    branchFocus === 'main' &&
    !focusedCommitHash &&
    snapshotRefreshVersion === 0
      ? directoryStateEntry.head
      : undefined;
  const directoryHeadStale = Boolean(directoryHead && directoryStateEntry?.headValidity?.aborted);
  const awaitingStateHead =
    branchHeadUnverified || (directoryHeadStale && (branchesLoading || Boolean(branchesError)));
  const waitingForVerifiedHead = awaitingStateHead && (branchesLoading || !branchesError);
  const { loadCommit } = useCommitByHash();
  const { loadCommits } = useCommitsList();
  const { loadOperations } = useCommitOperations();
  const selectionScope = JSON.stringify([
    projectId,
    branchFocus,
    focusedCommitHash,
    snapshotRefreshVersion,
  ]);
  const [loadedSnapshot, setSnapshot] = useState<StateSnapshot>(EMPTY_SNAPSHOT);
  // Never render the previous branch/project while its replacement effect is starting.
  const snapshot = loadedSnapshot.scope === selectionScope ? loadedSnapshot : EMPTY_SNAPSHOT;
  const [loadedContext, setLoadedContext] = useState<StateSnapshotContext | null>(null);

  useEffect(() => {
    setActiveView(routeView);
    if (routeView !== 'canvas') setLastSnapshotView(routeView);
  }, [routeView]);

  const updateActiveView = useCallback(
    (view: ProjectStateView, field?: string, rememberSnapshot = true) => {
      ++branchCreationScope.request;
      // A directory link must mount Structure with its field, before the
      // default selection can briefly show a different value.
      if (!field) {
        setActiveView(view);
        if (view !== 'canvas') setLastSnapshotView(view);
      }
      const params = new URLSearchParams(routeQueryRef.current);
      params.set('view', view);
      if (field) params.set('field', field);
      if (view === 'overview' || view === 'canvas') params.delete('field');
      if (rememberSnapshot && view !== 'canvas' && field === undefined) remember(view);
      const navigate = field ? pushRoute : replaceRoute;
      navigate(`${pathname}?${params}${window.location.hash}`, { scroll: false });
    },
    [branchCreationScope, pathname, pushRoute, replaceRoute, remember]
  );

  const branchOptions = useMemo(
    () =>
      mergeBranchNames([
        'main',
        branchFocus,
        ...branches,
        ...snapshot.commits.map((commit) => commit.branch),
      ]),
    [branchFocus, branches, snapshot.commits]
  );

  const updateBranchFocus = useCallback(
    (focus: BranchFocus) => {
      ++branchCreationScope.request;
      const params = new URLSearchParams(routeQueryRef.current);
      params.delete('commit');
      params.delete('field');
      params.delete('artifact');
      replaceRoute(
        repositoryBranchHref(repositoryPath ?? getProjectIdRepoPath(projectId), '', focus, params),
        { scroll: false }
      );
    },
    [branchCreationScope, projectId, replaceRoute, repositoryPath]
  );

  const snapshotTargetHead =
    focusedCommitHash ?? (awaitingStateHead ? undefined : branchHeads[branchFocus]);
  const loadedSnapshotScope = useRef('');
  const initialBranchRead = useRef<{
    scope: string;
    promise: Promise<ApiCommit[]>;
    fromDirectory: boolean;
    isCurrent: () => boolean;
  } | null>(null);
  const waitingForBranch =
    snapshotTargetHead === undefined && inspectedHead.hash === undefined && branchesLoading;

  useEffect(() => {
    if (initialBranchRead.current?.scope !== selectionScope) initialBranchRead.current = null;
    if (initialBranchRead.current?.fromDirectory && !directoryHead) {
      initialBranchRead.current = null;
      loadedSnapshotScope.current = '';
      delete inspectedHead.hash;
    }
    if (!snapshotEnabled) return;
    if (initialBranchRead.current && !initialBranchRead.current.isCurrent())
      initialBranchRead.current = null;

    const selectedHead =
      inspectedHead.hash === undefined
        ? snapshotTargetHead
        : (focusedCommitHash ?? inspectedHead.hash);
    if (selectedHead === undefined && awaitingStateHead) {
      // This visit still has an unverified pointer, or a commit superseded its first read.
      initialBranchRead.current = null;
      if (waitingForVerifiedHead) return;
    }
    const scopePrefix = `${selectionScope}:`;
    if (loadedSnapshotScope.current === `${scopePrefix}${selectedHead ?? ''}`) return;
    // The branch-filtered endpoint starts at the verified ref head, so the selector
    // inventory can finish independently without starting a second snapshot request.
    if (
      !awaitingStateHead &&
      !directoryHeadStale &&
      (waitingForBranch || directoryHead) &&
      !initialBranchRead.current
    ) {
      initialBranchRead.current = {
        scope: selectionScope,
        promise: directoryHead ?? loadCommits(projectId, branchFocus, 1),
        fromDirectory: Boolean(directoryHead),
        isCurrent: isStateHeadCurrent,
      };
    }
    const initialRead = initialBranchRead.current?.promise;
    let cancelled = false;
    const fixedSelection = Boolean(focusedCommitHash) || inspectedHead.hash !== undefined;
    const canApply = () => !cancelled && (fixedSelection || isStateHeadCurrent());
    const load = async () => {
      setSnapshot({ ...EMPTY_SNAPSHOT, scope: selectionScope });
      try {
        if (!selectedHead && !initialRead && branchesError) throw new Error(branchesError);
        const requestedBranch = branchFocus || 'main';
        let branchHeadHash: string | null | undefined = selectedHead;
        let commits: ApiCommit[] = [];
        let headCommit: ApiCommit | null = null;
        if (initialRead) {
          const [head] = await initialRead;
          headCommit = head ?? null;
          // A registered head that changed during the entry read takes precedence.
          if (selectedHead !== undefined && selectedHead !== (head?.hash ?? null)) {
            headCommit = selectedHead ? await loadCommit(selectedHead, projectId) : null;
            if (headCommit && headCommit.hash !== selectedHead)
              throw new Error('Branch HEAD response does not match the registered branch pointer.');
          }
          branchHeadHash = headCommit?.hash ?? null;
          commits = headCommit ? [headCommit] : [];
        } else if (branchHeadHash) {
          headCommit = await loadCommit(branchHeadHash, projectId);
          if (headCommit.hash !== branchHeadHash) {
            throw new Error('Branch HEAD response does not match the registered branch pointer.');
          }
          commits = [headCommit];
        } else if (branchHeadHash !== null) {
          // Compatibility fallback when branch metadata is unavailable, not an empty branch.
          commits = await loadCommits(projectId, requestedBranch, 100);
          headCommit = selectVisibleBranchHead(commits);
        }
        if (commits.some((commit) => commit.project_id !== projectId)) {
          throw new Error('Commit response does not match the selected project.');
        }
        // Origin branch is not reachability: merged ancestors retain their own branch.
        const byHash = new Map(commits.map((commit) => [commit.hash, commit]));
        const reachable = new Set<string>();
        const pending = commits
          .filter((commit) => commit.branch === requestedBranch || commit.hash === branchHeadHash)
          .map((commit) => commit.hash);
        while (pending.length) {
          const hash = pending.pop()!;
          if (reachable.has(hash)) continue;
          reachable.add(hash);
          pending.push(...(byHash.get(hash)?.parents ?? []));
        }
        if (commits.some((commit) => !reachable.has(commit.hash))) {
          throw new Error('Commit response does not match the selected project and branch.');
        }
        if (canApply()) {
          if (!headCommit && initialRead && initialRead !== directoryHead)
            initialBranchRead.current = null;
          if (!focusedCommitHash && inspectedHead.hash === undefined) {
            inspectedHead.hash = headCommit?.hash ?? null;
          }
          loadedSnapshotScope.current = `${scopePrefix}${headCommit?.hash ?? ''}`;
          setSnapshot({
            commits,
            headCommit,
            loading: false,
            primaryError: null,
            scope: selectionScope,
          });
        }
      } catch (error) {
        if (canApply()) {
          setSnapshot({
            ...EMPTY_SNAPSHOT,
            loading: false,
            primaryError: formatError(error, 'Committed state is unavailable.'),
            scope: selectionScope,
          });
        }
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [
    branchFocus,
    inspectedHead,
    awaitingStateHead,
    waitingForVerifiedHead,
    isStateHeadCurrent,
    directoryHead,
    directoryHeadStale,
    waitingForBranch,
    branchesError,
    selectionScope,
    snapshotTargetHead,
    focusedCommitHash,
    loadCommit,
    loadCommits,
    projectId,
    snapshotEnabled,
    snapshotRefreshVersion,
  ]);

  const headCommit = useMemo(() => {
    const commit = snapshot.headCommit;
    if (!commit || commit.address_number || commitAddress?.id !== commit.hash) return commit;
    return { ...commit, address_number: commitAddress.number };
  }, [snapshot.headCommit, commitAddress?.id, commitAddress?.number]);
  const inspectedBranch = focusedCommitHash && headCommit ? headCommit.branch : branchFocus;
  const reading = useStateReading(projectId, inspectedBranch, headCommit?.hash);
  const addressedField = searchParams.get('field') || undefined;
  function changeArtifactVisibility(open: boolean) {
    if (!headCommit) return;
    const params = new URLSearchParams(routeQueryRef.current);
    const locationHash = window.location.hash;
    if (open) {
      params.set('view', activeView);
      params.set('artifact', headCommit.hash);
      const href = `${pathname}?${params}${locationHash}`;
      window.history.pushState({ t3xStateArtifact: href }, '', href);
      return;
    }
    if (window.history.state?.t3xStateArtifact === `${pathname}?${params}${locationHash}`) {
      window.history.back();
      return;
    }
    params.delete('artifact');
    if (!addressedCommit) params.set('commit', headCommit.hash);
    replaceRoute(`${pathname}?${params}${locationHash}`, { scroll: false });
  }
  const context = loadedContext?.commit === headCommit ? loadedContext : null;
  const contextLoading = Boolean(headCommit) && (!context || context.loading);
  useEffect(() => {
    if (!headCommit) return;
    let cancelled = false;
    setLoadedContext({
      commit: headCommit,
      error: null,
      loading: true,
      operations: [],
      parentCommit: null,
    });
    const loadParent = async () => {
      const parentHash = headCommit.parents[0];
      if (!parentHash) return null;
      const parent =
        snapshot.commits.find((commit) => commit.hash === parentHash) ??
        (await loadCommit(parentHash, projectId));
      if (parent.project_id !== projectId || parent.hash !== parentHash) {
        throw new Error('Parent commit response does not match the selected project.');
      }
      return parent;
    };
    // Change evidence is useful, but neither request is required to read committed content.
    void Promise.allSettled([loadOperations(headCommit.hash, projectId), loadParent()]).then(
      ([operations, parent]) => {
        if (cancelled) return;
        setLoadedContext({
          commit: headCommit,
          error: joinWarnings(
            operations.status === 'rejected' ? 'YOps log unavailable.' : null,
            parent.status === 'rejected' ? 'Parent commit unavailable.' : null
          ),
          loading: false,
          operations: operations.status === 'fulfilled' ? operations.value.operations : [],
          parentCommit: parent.status === 'fulfilled' ? parent.value : null,
        });
      }
    );
    return () => {
      cancelled = true;
    };
  }, [headCommit, snapshot.commits, loadCommit, loadOperations, projectId]);
  const committedWorkspace = useMemo(
    () => findCommittedWorkspaceForCommit(projectWorkspaces.workspaces, headCommit),
    [headCommit, projectWorkspaces.workspaces]
  );
  const schemaCompositionWorkspace = useMemo(
    () =>
      findSchemaCompositionWorkspaceForCommit(
        projectWorkspaces.workspaces,
        headCommit,
        committedWorkspace
      ),
    [committedWorkspace, headCommit, projectWorkspaces.workspaces]
  );
  const workspaceOperations = useMemo(
    () => workspaceDraftOperationsToStateOperations(committedWorkspace?.yopsDraft.operations ?? []),
    [committedWorkspace]
  );
  const effectiveOperations = context?.operations.length ? context.operations : workspaceOperations;
  const workspaceGaps = useMemo(
    () => workspaceValidationGaps(committedWorkspace),
    [committedWorkspace]
  );
  const currentValidation =
    validation && validation.commitHash === headCommit?.hash ? validation : null;
  const validationGaps = currentValidation ? currentValidation.gaps : workspaceGaps;
  const pointRows = useMemo(
    () =>
      headCommit
        ? buildStoredStateRows(headCommit.content, {
            gaps: validationGaps,
            operations: effectiveOperations,
          })
        : [],
    [effectiveOperations, headCommit, validationGaps]
  );
  const overviewPaths = useMemo(
    () =>
      activeView === 'overview'
        ? pointRows.filter(isOverviewFolder).map((row) => row.path)
        : undefined,
    [activeView, pointRows]
  );
  const { times: modifiedTimes, readParent } = useStateFieldModifiedTimes(
    activeView === 'structure' || overviewPaths?.length ? headCommit : null,
    context?.parentCommit ?? null,
    overviewPaths
  );
  const yamlText = useMemo(
    () => (headCommit ? buildCanonicalStateYaml(headCommit.content) : ''),
    [headCommit]
  );
  const schemaName = currentValidation?.schemaName ?? inferSchemaName(headCommit);
  const readerKind = resolveStateReaderKind(schemaName);
  const prdRenderModel = useMemo(
    () =>
      headCommit && readerKind === 'prd'
        ? selectPrdRenderModel(headCommit.content, {
            gaps: validationGaps,
            operations: effectiveOperations,
          })
        : null,
    [effectiveOperations, headCommit, readerKind, validationGaps]
  );
  const prdSchemaRegistry = useSchemaArtifactRegistry(
    projectId,
    'prd',
    Boolean(prdRenderModel && schemaCompositionWorkspace?.schemaComposition)
  );
  const skillRenderModel = useMemo(
    () =>
      headCommit && readerKind === 'skill' ? selectSkillRenderModel(headCommit.content) : null,
    [headCommit, readerKind]
  );
  const promptRenderModel = useMemo(
    () =>
      headCommit && readerKind === 'prompt'
        ? selectPromptRenderModel(headCommit.content, {
            issues: currentValidation?.issues ?? validationGaps,
            operations: effectiveOperations,
            sources: headCommit.sources,
          })
        : null,
    [currentValidation?.issues, effectiveOperations, headCommit, readerKind, validationGaps]
  );
  const skillArtifact = useSkillArtifact(
    projectId,
    headCommit?.hash ?? null,
    readerKind === 'skill'
  );
  const isNativeCommit = headCommit?.provenance?.method === 'transition_v2';
  const committedSchema = useCommittedSchema(
    projectId,
    activeView === 'structure' || activeView === 'code' ? (headCommit?.hash ?? null) : null
  );
  const nativeReview = useCommitTransitionView(
    projectId,
    inspectedBranch,
    isNativeCommit ? (headCommit?.hash ?? null) : null
  );
  const nativeChecks =
    nativeReview.view?.mode === 'transition' ? nativeReview.view.checks.validation : null;
  const nativeValidationPassed =
    nativeChecks?.observation === 'observed' &&
    nativeChecks.outcomes.length > 0 &&
    nativeChecks.outcomes.every((outcome) => outcome === 'passed');
  const validationReady = isNativeCommit
    ? nativeValidationPassed
    : currentValidation?.status === 'verified';
  const validationGapCount = currentValidation?.gapCount ?? validationGaps.length;
  const validationIssueCount = currentValidation
    ? currentValidation.errorCount + currentValidation.gapCount
    : validationGaps.length;
  const committedDiffChanges = useMemo(
    () =>
      headCommit && context?.parentCommit
        ? buildStructuredStateDiff({
            baseline: context.parentCommit.content,
            head: headCommit.content,
            workspace: committedWorkspace,
          })
        : [],
    [committedWorkspace, headCommit, context?.parentCommit]
  );
  const stateWarning = joinWarnings(projectWorkspaces.error, validationError);
  // The dedicated back link owns the caller. Reopening History while a
  // numbered State is still loading must not nest the last return URL again.
  const stateQuery = new URLSearchParams(routeQuery);
  stateQuery.delete('returnTo');
  const currentStateReturnTo =
    headCommit && repositoryPath && headCommit.address_number
      ? stateVersionHref(repositoryPath, headCommit, activeView, addressedField)
      : buildReturnTo(pathname, stateQuery);
  const historyHref = getProjectIdHistoryPath(projectId, {
    repositoryPath,
    branch: inspectedBranch,
    returnTo: currentStateReturnTo,
  });
  const snapshotQuery = new URLSearchParams(routeQuery);
  snapshotQuery.set('view', lastSnapshotView);
  const snapshotHref = `${pathname}?${snapshotQuery.toString()}`;
  const historicalReturnHref = safeInternalReturnTo(searchParams.get('returnTo'), '');
  const schemaHref = repositoryBranchHref(
    repositoryPath ?? getProjectIdRepoPath(projectId),
    repositoryPath ? '/schemas' : '',
    inspectedBranch,
    new URLSearchParams(repositoryPath ? '' : 'tab=schemas')
  );
  const schemaFromState = headCommit
    ? commitSchemaHref(
        schemaHref,
        (repositoryPath && headCommit.address_number) || headCommit.hash,
        stateVersionHref(repositoryPath, headCommit, activeView, addressedField),
        addressedField
      )
    : schemaHref;
  const workspaceBase = repositoryPath ?? getProjectIdRepoPath(projectId);
  const workspaceEntry =
    headCommit && headCommit.project_id === projectId && activeView !== 'canvas'
      ? { commit: headCommit.hash, view: activeView, field: addressedField }
      : undefined;
  const workspaceHref = stateWorkspaceHref(
    workspaceBase,
    inspectedBranch,
    workspaceEntry && { ...workspaceEntry, intent: 'propose' }
  );
  const shareHref = workspaceEntry
    ? stateWorkspaceHref(workspaceBase, inspectedBranch, { ...workspaceEntry, intent: 'share' })
    : undefined;
  const latestBranchHeadHash = branchHeads[inspectedBranch] ?? null;
  const availableHeadHash =
    latestBranchHeadHash &&
    (headCommit || inspectedHead.hash === null) &&
    latestBranchHeadHash !== headCommit?.hash &&
    latestBranchHeadHash !== dismissedHeadHash
      ? latestBranchHeadHash
      : null;
  const handleCreateBranch = useCallback(
    async (name: string, fromBranch = inspectedBranch) => {
      const request = ++branchCreationScope.request;
      const isCurrent = () =>
        branchCreationScope.active &&
        activeBranchCreation.current === branchCreationScope &&
        branchCreationScope.request === request;
      if (!isCurrent()) return;
      if (focusedCommitHash) await createBranch(name, fromBranch, focusedCommitHash);
      else await createBranch(name, fromBranch);
      if (!isCurrent()) return;
      // Branch creation also persists the owner's inherited Workspace.
      await refreshWorkspaces();
      if (!isCurrent()) return;
      pushRoute(workspaceShellLocation(repositoryPath ?? getProjectIdRepoPath(projectId), name));
    },
    [
      branchCreationScope,
      inspectedBranch,
      createBranch,
      refreshWorkspaces,
      focusedCommitHash,
      projectId,
      pushRoute,
      repositoryPath,
    ]
  );
  const checkCurrentBranchForUpdates = useCallback(async () => {
    if (branchesLoading || checkingFreshness.current) return;
    checkingFreshness.current = true;
    setFreshnessChecking(true);
    try {
      await refresh();
    } finally {
      checkingFreshness.current = false;
      setLastCheckedAt(new Date());
      setFreshnessChecking(false);
    }
  }, [branchesLoading, refresh]);

  useEffect(() => {
    setDismissedHeadHash(null);
    setLastCheckedAt(null);
  }, [branchFocus]);

  useEffect(() => {
    const handleFocus = () => {
      void checkCurrentBranchForUpdates();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') void checkCurrentBranchForUpdates();
    };
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [checkCurrentBranchForUpdates]);

  const handleViewLatest = useCallback(() => {
    const latestHash = availableHeadHash ?? latestBranchHeadHash;
    if (!latestHash && !focusedCommitHash) return;
    inspectedHead.hash = latestHash ?? undefined;
    setDismissedHeadHash(null);
    if (focusedCommitHash) {
      const params = new URLSearchParams(routeQueryRef.current);
      params.delete('commit');
      params.delete('field');
      params.delete('artifact');
      params.set('view', activeView);
      replaceRoute(
        repositoryBranchHref(
          repositoryPath ?? getProjectIdRepoPath(projectId),
          '',
          inspectedBranch,
          params
        ),
        { scroll: false }
      );
    }
    setSnapshotRefreshVersion((version) => version + 1);
  }, [
    activeView,
    availableHeadHash,
    latestBranchHeadHash,
    inspectedHead,
    focusedCommitHash,
    repositoryPath,
    projectId,
    inspectedBranch,
    replaceRoute,
  ]);

  const validationPassed =
    validationReady &&
    !snapshot.loading &&
    !(isNativeCommit ? nativeReview.loading : validationLoading);
  const readinessLabel = snapshot.loading
    ? 'Loading State'
    : !headCommit
      ? 'No committed state'
      : isNativeCommit
        ? nativeReview.loading
          ? 'Loading validation'
          : nativeValidationPassed
            ? 'Native validation passed'
            : nativeChecks?.observation === 'observed'
              ? 'Native validation needs review'
              : nativeReview.error
                ? 'Validation evidence unavailable'
                : 'No native validation recorded'
        : validationLoading
          ? 'Loading validation'
          : validationReady && (focusedCommitHash || availableHeadHash)
            ? 'Validated at this commit'
            : stateReadinessLabel(validationReady);
  const lastCheckedLabel =
    freshnessChecking || branchesLoading
      ? 'Checking…'
      : lastCheckedAt || !branchesError
        ? 'Just now'
        : 'Not checked';
  const statePanel = activeView === 'overview' ? 'overview' : 'structure';
  const branchBlocksState = Boolean(branchesError && snapshot.primaryError === branchesError);
  const stateLoadError = branchBlocksState
    ? 'Retry the branch list above to load committed State.'
    : snapshot.primaryError;
  useEffect(() => {
    markNavigationTiming('state', 'shell');
    if (snapshotEnabled && !snapshot.loading && !snapshot.primaryError) {
      markNavigationTiming('state', 'data');
      const frame = requestAnimationFrame(() => markNavigationTiming('state', 'ready'));
      return () => cancelAnimationFrame(frame);
    }
  }, [snapshotEnabled, snapshot.loading, snapshot.primaryError]);
  const retryState = () => setSnapshotRefreshVersion((version) => version + 1);
  return (
    <section
      className="flex h-full min-h-0 flex-col overflow-hidden bg-[var(--surface-card)]"
      data-state-view={activeView}
      onClickCapture={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const link = event.target instanceof Element ? event.target.closest('a') : null;
        if (link && link.target !== '_blank') reading?.rememberReturn(link.href);
      }}
    >
      <div className="hidden min-h-10 shrink-0 flex-wrap items-center border-b border-[var(--stroke-divider)] bg-[var(--surface-card)] px-1">
        <StateModeTabs
          activeMode={activeView === 'canvas' ? 'canvas' : 'snapshot'}
          onModeChange={(mode) => {
            surface.select(mode);
            updateActiveView(mode === 'canvas' ? 'canvas' : lastSnapshotView, undefined, false);
          }}
        />
      </div>

      {detailsError ? (
        <Alert
          title="Repository details unavailable"
          tone="warning"
          layout="banner"
          actions={
            onRetryDetails ? (
              <Button size="sm" variant="outline" onClick={onRetryDetails}>
                Retry details
              </Button>
            ) : undefined
          }
        >
          {detailsError}
        </Alert>
      ) : null}
      {activeView === 'canvas' ? (
        <BranchLoadError error={branchesError} loading={branchesLoading} onRetry={refresh} />
      ) : null}
      <div className="grid min-h-0 flex-1 overflow-auto min-[1121px]:overflow-hidden">
        <Tabs
          activationMode="manual"
          className={cn(
            'flex min-h-0 min-w-0 flex-col gap-0 overflow-hidden',
            activeView === 'canvas' ? 'bg-[var(--surface-card)]' : frameStyles.palette
          )}
          role="main"
          value={statePanel}
          onValueChange={(value) =>
            updateActiveView(value === 'overview' ? 'overview' : 'structure')
          }
        >
          {activeView !== 'canvas' ? (
            <>
              <StatePageToolbar
                key={`${projectId}:${inspectedBranch}`}
                projectId={projectId}
                projectName={projectName}
                repositoryNamespace={repositoryNamespace}
                repositoryIcon={repositoryProfile?.icon}
                branch={inspectedBranch || 'main'}
                branchOptions={branchOptions}
                headCommit={headCommit}
                versionHref={
                  headCommit ? stateVersionHref(repositoryPath, headCommit, activeView) : undefined
                }
                headCommitHash={branchHeads[inspectedBranch] ?? null}
                sourceCommitHash={focusedCommitHash}
                returnHref={historicalReturnHref}
                onViewLatest={handleViewLatest}
                historyHref={historyHref}
                agentAccessHref={repositoryAgentAccessHref(
                  repositoryPath ?? getProjectIdRepoPath(projectId),
                  inspectedBranch
                )}
                historical={Boolean(focusedCommitHash)}
                onBranchChange={updateBranchFocus}
                onCreateBranch={handleCreateBranch}
                workspaceHref={workspaceHref}
                shareHref={shareHref}
                canProposeChanges={canEditRepository}
                canManageAgentAccess={canManageAgentAccess}
              />
              <StatePageFrame
                projectName={projectName}
                branch={inspectedBranch || 'main'}
                view={activeView}
                reading={reading}
              >
                {branchesError || availableHeadHash ? (
                  <div className={inspectionStyles.stateNotices}>
                    <BranchLoadError
                      error={branchesError}
                      loading={branchesLoading}
                      onRetry={refresh}
                    />
                    {availableHeadHash && !focusedCommitHash ? (
                      <StateUpdateBanner
                        branch={inspectedBranch}
                        hash={availableHeadHash}
                        onDismiss={() => setDismissedHeadHash(availableHeadHash)}
                        onViewLatest={handleViewLatest}
                      />
                    ) : null}
                  </div>
                ) : null}
                {activeView === 'structure' ? (
                  <div className="sr-only">
                    <span>
                      {inspectedBranch} · pinned {headCommit ? shortHash(headCommit.hash) : 'empty'}
                    </span>
                    <span>{lastCheckedLabel}</span>
                    <span>{schemaName}</span>
                    {Array.from(
                      new Set(pointRows.map((row) => row.sourceOp).filter((value) => value !== '-'))
                    ).map((label) => (
                      <span key={label}>{label}</span>
                    ))}
                  </div>
                ) : null}
                {activeView !== 'overview' &&
                (snapshot.primaryError || snapshot.loading || !headCommit) ? (
                  <section
                    aria-label="State version status"
                    className={`${inspectionStyles.surface} ${inspectionStyles.page}`}
                  >
                    {(snapshot.primaryError || snapshot.loading) && (
                      <StateStructureHeader
                        dataMode={activeView}
                        onDataModeChange={updateActiveView}
                      />
                    )}
                    {snapshot.primaryError ? (
                      <Alert
                        title="No committed state loaded"
                        tone="error"
                        actions={
                          branchBlocksState ? undefined : (
                            <Button size="sm" variant="outline" onClick={retryState}>
                              Retry State
                            </Button>
                          )
                        }
                      >
                        {stateLoadError}
                      </Alert>
                    ) : snapshot.loading ? (
                      <output className={inspectionStyles.pending}>Loading state</output>
                    ) : (
                      <StartRow icon={ListTree} title="No committed structure">
                        <button type="button" onClick={() => updateActiveView('overview')}>
                          <ArrowLeft aria-hidden="true" size={14} /> Overview
                        </button>
                      </StartRow>
                    )}
                  </section>
                ) : null}
                {activeView === 'overview' ? (
                  <StateOverviewView
                    embedded
                    hideHeader
                    navigation={null}
                    historyHref={historyHref}
                    historyReturnTo={currentStateReturnTo}
                    workspaceHref={workspaceHref}
                    branchWorkspace={
                      !headCommit && !projectWorkspaces.error && !projectWorkspaces.loading
                        ? projectWorkspaces.workspaces.find(
                            (row) =>
                              row.projectId === projectId &&
                              row.targetBranch === inspectedBranch &&
                              row.status !== 'committed'
                          )
                        : undefined
                    }
                    commits={snapshot.commits}
                    commit={headCommit}
                    projectId={projectId}
                    commitDigest={
                      snapshot.loading || snapshot.primaryError ? null : (headCommit?.hash ?? null)
                    }
                    stateLoading={snapshot.loading}
                    stateError={stateLoadError}
                    onRetryState={branchBlocksState ? undefined : retryState}
                    projectName={projectName}
                    projectDescription={projectDescription}
                    projectOwner={projectOwner}
                    repositoryNamespace={repositoryNamespace}
                    projectVisibility={projectVisibility}
                    repositoryProfile={repositoryProfile}
                    canEditRepository={canEditRepository}
                    onSaveRepositoryProfile={saveRepositoryProfile}
                    onSaveDescription={saveRepositoryDescription}
                    introductionSource={focusedCommitHash ? 'version' : 'repository'}
                    schemaName={schemaName}
                    schemaHref={schemaFromState}
                    modifiedTimes={modifiedTimes}
                    onViewStructure={(path) => {
                      if (reading && path) {
                        delete reading.state.tree;
                        delete reading.state.positions.structure;
                      }
                      updateActiveView('structure', path);
                    }}
                    runsHref={
                      headCommit?.project_id === projectId
                        ? checksHref(projectId, {
                            repositoryPath,
                            commit: headCommit.hash,
                            returnTo: stateVersionHref(repositoryPath, headCommit, 'overview'),
                          })
                        : undefined
                    }
                    validationLabel={readinessLabel}
                    validationPassed={validationPassed}
                    refName={inspectedBranch}
                    onAuthorRevision={(digest) => {
                      void refresh();
                      const params = new URLSearchParams(routeQueryRef.current);
                      params.set('commit', digest);
                      params.set('view', 'overview');
                      replaceRoute(
                        repositoryBranchHref(
                          repositoryPath ?? getProjectIdRepoPath(projectId),
                          '',
                          inspectedBranch,
                          params
                        ),
                        { scroll: false }
                      );
                    }}
                    reader={
                      skillRenderModel || prdRenderModel || promptRenderModel
                        ? (expanded, expand) => (
                            <>
                              {skillRenderModel ? (
                                <StateSkillReader
                                  artifact={skillArtifact.artifact}
                                  artifactError={skillArtifact.error?.message ?? null}
                                  artifactLoading={skillArtifact.loading}
                                  model={skillRenderModel}
                                  schemaName={schemaName}
                                  validationGapCount={validationGapCount}
                                  validationReady={validationReady}
                                  yamlText={yamlText}
                                />
                              ) : null}
                              {prdRenderModel ? (
                                <StatePrdReader
                                  compact={!expanded}
                                  onRequestExpand={expand}
                                  model={prdRenderModel}
                                  schemaArtifacts={prdSchemaRegistry.artifacts}
                                  schemaComposition={schemaCompositionWorkspace?.schemaComposition}
                                  schemaCompositionSource={
                                    schemaCompositionWorkspace === committedWorkspace
                                      ? 'committed'
                                      : 'workspace'
                                  }
                                  schemaName={schemaName}
                                  schemaRegistryHref={schemaHref}
                                  validationGapCount={validationGapCount}
                                  validationReady={validationReady}
                                  yamlText={yamlText}
                                />
                              ) : null}
                              {promptRenderModel ? (
                                <StatePromptReader
                                  model={promptRenderModel}
                                  schemaName={schemaName}
                                  validationGapCount={validationIssueCount}
                                  validationReady={validationReady}
                                  yamlText={yamlText}
                                />
                              ) : null}
                            </>
                          )
                        : undefined
                    }
                  />
                ) : null}
                {!snapshot.primaryError &&
                !snapshot.loading &&
                headCommit &&
                (activeView === 'structure' || activeView === 'code') ? (
                  <>
                    <div className={inspectionStyles.commitSummary}>
                      <GitCommit aria-hidden="true" />
                      <Link href={historyCommitHref(historyHref, headCommit)}>
                        {commitTitle(headCommit.message, headCommit.operation_count)}
                      </Link>
                      <span>{commitByline(headCommit)}</span>
                      {activeView === 'structure' ? (
                        <span
                          className={inspectionStyles.validation}
                          data-passed={validationPassed}
                        >
                          <span>{readinessLabel}</span>
                          {canEditRepository &&
                          !isNativeCommit &&
                          !validationReady &&
                          onRunValidation ? (
                            <button
                              disabled={validationLoading || validationRunning}
                              onClick={() => onRunValidation(headCommit.hash, schemaName)}
                              type="button"
                            >
                              {validationRunning ? 'Validating…' : 'Run validation'}
                            </button>
                          ) : null}
                        </span>
                      ) : null}
                      <time dateTime={headCommit.committed_at}>
                        {relativeTime(headCommit.committed_at)}
                      </time>
                    </div>
                    <StateStructureView
                      key={reading?.state.scope}
                      reading={reading}
                      addressedField={addressedField}
                      onAddressChange={(path) => {
                        const params = new URLSearchParams(routeQueryRef.current);
                        if (path) params.set('field', path);
                        else params.delete('field');
                        replaceRoute(`${pathname}?${params}${window.location.hash}`, {
                          scroll: false,
                        });
                      }}
                      artifactAction={
                        <StateArtifactDialog
                          key={`${projectId}:${headCommit.hash}`}
                          projectId={projectId}
                          projectName={projectName}
                          projectDescription={projectDescription}
                          schemaBindings={committedSchema.snapshot?.bindings}
                          commitDigest={headCommit.hash}
                          structureYaml={yamlText}
                          href={commitStructureHref(repositoryPath, headCommit, true)}
                          open={artifactCommit === headCommit.hash}
                          onOpenChange={changeArtifactVisibility}
                        />
                      }
                      committedSchema={committedSchema}
                      workspaceHref={workspaceHref}
                      schemaHref={schemaHref}
                      dataMode={activeView}
                      onDataModeChange={updateActiveView}
                      yamlText={yamlText}
                      branch={inspectedBranch || 'main'}
                      changeReason={headCommit.message?.trim() ?? ''}
                      diffChanges={committedDiffChanges}
                      contextLoading={contextLoading}
                      contextError={joinWarnings(stateWarning, context?.error)}
                      headCommit={headCommit}
                      parentCommit={context?.parentCommit ?? null}
                      modifiedLabel={relativeTime(headCommit.committed_at)}
                      modifiedTimes={modifiedTimes}
                      readParent={readParent}
                      rows={pointRows}
                      schemaName={schemaName}
                      validationIssues={currentValidation?.issues ?? validationGaps}
                      validationReady={validationReady}
                      readOnly
                    />
                  </>
                ) : null}
              </StatePageFrame>
            </>
          ) : (
            <StateCanvasView
              branch={inspectedBranch || 'main'}
              branchHeadHash={branchHeads[inspectedBranch] ?? null}
              focusedCommitHash={focusedCommitHash}
              projectId={projectId}
              projectName={projectName}
              snapshotLoading={branchesLoading}
              stateHref={snapshotHref}
            />
          )}
        </Tabs>
      </div>
    </section>
  );
}

function StateUpdateBanner({
  branch,
  hash,
  onDismiss,
  onViewLatest,
}: {
  branch: string;
  hash: string;
  onDismiss: () => void;
  onViewLatest: () => void;
}) {
  return (
    <output
      aria-live="polite"
      className="flex min-h-[38px] shrink-0 flex-wrap items-center gap-2 border-b border-[var(--accent-commit)]/15 bg-[var(--accent-commit)]/5 px-3 py-1.5 text-xs leading-5 text-[var(--accent-commit)]"
    >
      <GitCommit aria-hidden="true" className="size-3.5" />
      <span>
        <strong className="font-semibold text-[var(--text-primary)]">
          Newer commit available on {branch}
        </strong>
        {' · '}
        <span className="font-mono text-xs">{shortHash(hash)}</span>
        {' · just now'}
      </span>
      <div className="ml-auto flex items-center gap-1.5">
        <Button
          className="h-7 text-xs font-medium px-2"
          onClick={onDismiss}
          size="sm"
          variant="canvas-ghost"
        >
          Dismiss
        </Button>
        <Button
          className="h-7 text-xs font-medium px-2.5"
          onClick={onViewLatest}
          size="sm"
          variant="commit"
        >
          View latest
        </Button>
      </div>
    </output>
  );
}

function StateModeTabs({
  activeMode,
  onModeChange,
}: {
  activeMode: ProjectStateMode;
  onModeChange: (mode: ProjectStateMode) => void;
}) {
  const modes: Array<{
    id: ProjectStateMode;
    icon: typeof GitCommit;
    label: string;
    subtitle: string;
  }> = [
    {
      id: 'snapshot',
      icon: GitCommit,
      label: 'Snapshot',
      subtitle: 'one committed state',
    },
    {
      id: 'canvas',
      icon: Network,
      label: 'Canvas',
      subtitle: 'multi-commit evolution',
    },
  ];

  return (
    <SegmentedControl
      ariaLabel="State modes"
      itemClassName="min-w-[110px] text-xs"
      items={modes.map((mode) => ({
        dataIntroTarget: mode.id === 'snapshot' ? 'state-snapshot-mode' : undefined,
        icon: mode.icon,
        label: mode.label,
        value: mode.id,
      }))}
      onValueChange={onModeChange}
      value={activeMode}
    />
  );
}

function StateCanvasView({
  branch,
  branchHeadHash,
  focusedCommitHash,
  projectId,
  projectName,
  snapshotLoading,
  stateHref,
}: {
  branch: string;
  branchHeadHash: string | null;
  focusedCommitHash?: string;
  projectId: string;
  projectName: string;
  snapshotLoading: boolean;
  stateHref: string;
}) {
  const canvasProjectId = useCanvasStore((state) => state.projectId);
  const canvasLoading = useCanvasStore((state) => state.loading);
  const canvasError = useCanvasStore((state) => state.loadError);
  const { load: loadCanvas } = useCanvasNodeActions();

  if (canvasLoading || canvasProjectId !== projectId) {
    return (
      <section
        aria-label="Multi-commit state canvas"
        className="flex min-h-0 flex-1 items-center justify-center"
      >
        <LoadingSpinner message="Loading state evolution..." />
      </section>
    );
  }

  if (canvasError) {
    return (
      <section
        aria-label="Multi-commit state canvas"
        className="flex min-h-0 flex-1 items-center justify-center p-6"
      >
        <ErrorMessage error={canvasError} onRetry={() => void loadCanvas(projectId)} />
      </section>
    );
  }

  return (
    <section
      aria-label="Multi-commit state canvas"
      className="flex h-full min-h-0 flex-1 flex-col overflow-hidden"
    >
      {!snapshotLoading && !branchHeadHash ? (
        <output className="shrink-0 border-b border-[var(--status-warning)]/30 bg-[var(--status-warning-muted)] px-4 py-3 text-sm text-[var(--text-secondary)]">
          <strong className="text-[var(--text-primary)]">{branch} has no HEAD commit.</strong>{' '}
          Canvas shows the evolution of all branches; the visible commits belong to the branch
          labels on their cards and cannot serve as the {branch} PR base.
        </output>
      ) : null}
      <div className="min-h-0 flex-1">
        <CanvasWorkspace
          embedded
          focusedBranch={branch}
          focusedCommitHash={focusedCommitHash}
          projectName={projectName}
          stateHref={stateHref}
        />
      </div>
    </section>
  );
}

function StateStructureHeader({
  dataMode,
  onDataModeChange,
  children,
}: {
  dataMode: 'structure' | 'code';
  onDataModeChange?: (mode: 'structure' | 'code') => void;
  children?: ReactNode;
}) {
  return (
    <header className={inspectionStyles.dataHeader}>
      <h2>Structure</h2>
      {children}
      <fieldset aria-label="Structure format" className={inspectionStyles.dataModes}>
        {(['structure', 'code'] as const).map((mode) => (
          <button
            type="button"
            key={mode}
            aria-pressed={dataMode === mode}
            onClick={() => onDataModeChange?.(mode)}
          >
            {mode === 'structure' ? 'Tree' : 'Code'}
          </button>
        ))}
      </fieldset>
    </header>
  );
}

export function StateStructureView({
  artifactAction,
  addressedField,
  onAddressChange,
  reading,
  branch,
  changeReason,
  diffChanges,
  headCommit,
  parentCommit,
  modifiedLabel,
  modifiedTimes,
  readParent,
  onPathQueryChange: onHistoryQueryChange,
  pathQuery: historyQuery = '',
  rows,
  schemaName,
  validationIssues,
  validationReady,
  readOnly = false,
  inlineDiff = false,
  nodeHistoryEnabled = false,
  historyPresentation = false,
  historyToolbar,
  onHistoryReveal,
  dataMode = 'structure',
  onDataModeChange,
  yamlText,
  contextLoading = false,
  contextError,
  committedSchema,
  workspaceHref,
  schemaHref,
}: {
  artifactAction?: ReactNode;
  addressedField?: string;
  onAddressChange?: (field?: string) => void;
  reading?: StateReading;
  committedSchema?: CommittedSchemaState;
  workspaceHref?: string;
  schemaHref?: string;
  contextLoading?: boolean;
  contextError?: string | null;
  dataMode?: 'structure' | 'code';
  onDataModeChange?: (mode: 'structure' | 'code') => void;
  yamlText?: string;
  branch: string;
  changeReason: string;
  diffChanges: StructuredDiffChange[];
  headCommit: ApiCommit;
  parentCommit?: ApiCommit | null;
  modifiedLabel: string;
  modifiedTimes: ReadonlyMap<string, string>;
  readParent?: ReturnType<typeof useStateFieldModifiedTimes>['readParent'];
  onPathQueryChange?: (query: string) => void;
  pathQuery?: string;
  rows: StatePointRow[];
  schemaName: string;
  validationIssues: StateInspectorValidationIssue[];
  validationReady: boolean;
  readOnly?: boolean;
  inlineDiff?: boolean;
  nodeHistoryEnabled?: boolean;
  historyPresentation?: boolean;
  historyToolbar?: (visibleRowCount: number) => ReactNode;
  onHistoryReveal?: () => void;
}) {
  const initial = reading?.state.tree;
  const [treeQuery, setTreeQuery] = useState(initial?.query ?? '');
  const pathQuery = reading ? treeQuery : historyQuery;
  const onPathQueryChange = reading ? setTreeQuery : onHistoryQueryChange;
  const [expansionOverrides, setExpansionOverrides] = useState<Record<string, boolean>>(
    initial?.expanded ?? {}
  );
  const [selectedRowId, setSelectedRowId] = useState<string | null>(initial?.selected ?? null);
  const [nodeHistoryOpen, setNodeHistoryOpen] = useState(false);
  const [walkthroughStep, setWalkthroughStep] = useState<number | null>(null);
  const [walkthroughPlaying, setWalkthroughPlaying] = useState(false);
  const {
    value: detailsVisible,
    select: chooseDetails,
    show: setDetailsVisible,
  } = useViewPreference({
    key: 't3x.state.details',
    options: [false, true],
    defaultValue: false,
    initialValue: initial?.details,
  });
  const layoutRef = useRef<HTMLDivElement>(null);
  const historyTreeRef = useRef<HTMLDivElement>(null);
  const historyClearingSearch = useRef(false);
  const structureRows = useMemo(() => {
    const built = buildStateStructureRows(rows, diffChanges);
    return historyPresentation ? built : built.filter((row) => !row.removedFromParent);
  }, [diffChanges, rows, historyPresentation]);

  const lastAddress = useRef<string | undefined>(undefined);
  const revealOnEntry = useRef<string | undefined>(undefined);
  const [unavailableField, setUnavailableField] = useState(false);
  useLayoutEffect(() => {
    if (!addressedField) {
      lastAddress.current = undefined;
      setUnavailableField(false);
      return;
    }
    if (addressedField === lastAddress.current) return;
    lastAddress.current = addressedField;
    const byId = new Map(structureRows.map((row) => [row.id, row]));
    const target = byId.get(addressedField);
    if (!target || target.virtualGroup) {
      setUnavailableField(true);
      setDetailsVisible(false);
      setSelectedRowId(null);
      setTreeQuery('');
      return;
    }
    setUnavailableField(false);
    if (reading?.state.tree?.selected === target.id) return;
    const reveal: Record<string, boolean> = {};
    let row: StateStructureRow | undefined = target;
    while (row) {
      if (row.expandable) reveal[row.id] = true;
      row = row.parentPath ? byId.get(row.parentPath) : undefined;
    }
    setExpansionOverrides((current) => ({ ...current, ...reveal }));
    setTreeQuery('');
    revealOnEntry.current = target.id;
    setSelectedRowId(target.id);
    setDetailsVisible(true);
  }, [addressedField, reading, structureRows, setDetailsVisible]);
  // Scroll after the selected row is mounted. Recomputing modified dates must
  // neither cancel the first reveal nor move the reader a second time.
  useLayoutEffect(() => {
    if (
      !selectedRowId ||
      selectedRowId !== revealOnEntry.current ||
      addressedField !== selectedRowId
    )
      return;
    const initialFocus = document.activeElement;
    const frame = requestAnimationFrame(() => {
      const selected = layoutRef.current?.querySelector<HTMLElement>('tr[aria-selected=true]');
      if (!selected) return;
      revealOnEntry.current = undefined;
      // A reader may have focused a toolbar action or opened a popover before the frame ran.
      if (document.activeElement !== initialFocus && document.activeElement !== document.body)
        return;
      selected.scrollIntoView?.({ block: 'nearest' });
      selected.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [addressedField, selectedRowId]);
  useLayoutEffect(() => {
    if (!reading) return;
    reading.state.tree = {
      selected: selectedRowId,
      query: treeQuery,
      details: detailsVisible,
      expanded: expansionOverrides,
    };
    reading.save();
  }, [detailsVisible, expansionOverrides, reading, selectedRowId, treeQuery]);

  const expandedChanges = useMemo(() => {
    const expanded = new Set<string>();
    if (!inlineDiff) return expanded;
    const rowsByPath = new Map(structureRows.map((row) => [row.path, row]));
    for (const row of structureRows) {
      if (!row.diff) continue;
      let ancestor: StateStructureRow | undefined = row;
      while (ancestor) {
        expanded.add(ancestor.id);
        ancestor = ancestor.parentPath ? rowsByPath.get(ancestor.parentPath) : undefined;
      }
    }
    return expanded;
  }, [inlineDiff, structureRows]);
  const historyCards = useMemo(
    () =>
      structureRows
        .filter((row) => row.diff?.exact)
        .map((row) => ({
          id: row.id,
          path: row.path,
          name: row.key,
          sourceLabel: stateInspectorSourceLabel(row, headCommit),
          sourceHref: stateInspectorSourceHref(row, headCommit, branch),
          change: row.diff!,
        })),
    [branch, headCommit, structureRows]
  );
  const historyStepRows = useMemo(() => {
    if (!historyPresentation || walkthroughStep === null) return structureRows;
    return structureRows.filter((row) => {
      if (!row.diff || row.diff.kind === 'modified') return true;
      const changes = historyCards
        .map((card, index) => ({ card, index }))
        .filter(({ card }) => card.id === row.id || card.path.startsWith(`${row.path}/`));
      return changes.some(({ index }) =>
        row.diff?.kind === 'added' ? index < walkthroughStep : index >= walkthroughStep
      );
    });
  }, [historyCards, historyPresentation, structureRows, walkthroughStep]);
  const filteredRows = useMemo(
    () => filterStateStructureRows(historyStepRows, pathQuery),
    [pathQuery, historyStepRows]
  );
  const searching = pathQuery.trim().length > 0;
  const visibleRows = useMemo(
    () =>
      searching
        ? filteredRows
        : filterCollapsedStateRows(historyStepRows, (row) =>
            isStateStructureRowExpanded(row, expansionOverrides, expandedChanges.has(row.id))
          ),
    [expandedChanges, expansionOverrides, filteredRows, searching, historyStepRows]
  );
  const selectedRow = useMemo(
    () =>
      unavailableField
        ? null
        : ((selectedRowId ? visibleRows.find((row) => row.id === selectedRowId) : null) ??
          visibleRows.find((row) => row.diff?.exact) ??
          (historyPresentation ? visibleRows.find((row) => row.diff) : null) ??
          visibleRows.find((row) => !row.expandable) ??
          visibleRows[0] ??
          null),
    [historyPresentation, selectedRowId, visibleRows, unavailableField]
  );
  const changedRows = useMemo(() => visibleRows.filter((row) => row.diff), [visibleRows]);
  const selectedPositionLabel = useMemo(() => {
    if (!selectedRow) return null;
    const positionRows = selectedRow.diff ? changedRows : visibleRows;
    const selectedIndex = positionRows.findIndex((row) => row.id === selectedRow.id);
    if (selectedIndex < 0 || positionRows.length === 0) return null;
    return `${selectedIndex + 1} of ${positionRows.length}`;
  }, [changedRows, selectedRow, visibleRows]);

  const historyChildCounts = useMemo(() => {
    const counts = new Map<string, number>();
    if (historyPresentation)
      for (const row of historyStepRows) {
        if (row.parentPath) counts.set(row.parentPath, (counts.get(row.parentPath) ?? 0) + 1);
      }
    return counts;
  }, [historyPresentation, historyStepRows]);
  const showWalkthroughStep = useCallback(
    (step: number | null) => {
      setWalkthroughStep(step);
      if (step !== null) {
        const card = step > 0 ? historyCards[step - 1] : undefined;
        setSelectedRowId(card?.id ?? null);
        historyClearingSearch.current = Boolean(pathQuery.trim());
        onHistoryReveal?.();
        if (card)
          setExpansionOverrides((current) => {
            const next = { ...current };
            for (const row of structureRows) {
              if (row.expandable && card.path.startsWith(`${row.path}/`)) next[row.id] = true;
            }
            return next;
          });
      }
    },
    [historyCards, onHistoryReveal, structureRows, pathQuery]
  );
  const selectHistoryCard = (id: string) => {
    setSelectedRowId(id);
    onHistoryReveal?.();
    const card = historyCards.find((item) => item.id === id);
    if (card)
      setExpansionOverrides((current) => {
        const next = { ...current };
        for (const row of structureRows) {
          if (row.expandable && card.path.startsWith(`${row.path}/`)) next[row.id] = true;
        }
        return next;
      });
  };
  useEffect(() => {
    if (!historyPresentation || walkthroughStep === null) return;
    const viewport = historyTreeRef.current?.querySelector<HTMLElement>(
      '[data-slot="state-scroll-area-viewport"]'
    );
    const target =
      historyTreeRef.current?.querySelector<HTMLElement>('[data-selected="true"]') ??
      historyTreeRef.current?.querySelector<HTMLElement>('output');
    if (!viewport || !target) return;
    const bounds = viewport.getBoundingClientRect();
    const rowBounds = target.getBoundingClientRect();
    if (rowBounds.top < bounds.top || rowBounds.bottom > bounds.bottom) {
      viewport.scrollTo?.({
        top: viewport.scrollTop + rowBounds.top - bounds.top - 12,
        behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
          ? 'instant'
          : 'smooth',
      });
    }
  }, [historyPresentation, walkthroughStep, selectedRowId]);
  useEffect(() => {
    if (historyClearingSearch.current && !pathQuery.trim()) {
      historyClearingSearch.current = false;
      return;
    }
    setWalkthroughPlaying(false);
  }, [pathQuery]);

  const toggleRow = useCallback(
    (row: StateStructureRow) => {
      setExpansionOverrides((current) => ({
        ...current,
        [row.id]: !isStateStructureRowExpanded(row, current, expandedChanges.has(row.id)),
      }));
    },
    [expandedChanges]
  );

  if (!historyPresentation) {
    const fieldCount = rows.filter((row) => row.type !== 'object' && row.type !== 'array').length;
    const canInspect = dataMode === 'code' || Boolean(selectedRow);
    const showInspector = canInspect && detailsVisible;
    const showDetails = () => {
      setDetailsVisible(true);
      if (window.matchMedia?.('(max-width: 800px)').matches) {
        requestAnimationFrame(() => {
          const panel = layoutRef.current?.querySelector('aside');
          panel?.scrollIntoView?.({ block: 'start' });
          panel?.querySelector('button')?.focus({ preventScroll: true });
        });
      }
    };
    const closeDetails = () => {
      chooseDetails(false);
      layoutRef.current?.querySelector<HTMLElement>('tr[aria-selected=true]')?.focus();
    };
    const renderWorkspace = (content: ReactNode, details: ReactNode) => (
      <section
        aria-label="State structure"
        className={`${inspectionStyles.surface} ${inspectionStyles.page}`}
      >
        <StateStructureHeader dataMode={dataMode} onDataModeChange={onDataModeChange}>
          <div className={inspectionStyles.stats}>
            <span>
              {fieldCount} {fieldCount === 1 ? 'field' : 'fields'}
            </span>
            {contextLoading ? <output>Loading change details…</output> : null}
          </div>
          <div className={inspectionStyles.dataTools}>
            <label className={inspectionStyles.detailsControl}>
              <input
                type="checkbox"
                checked={showInspector}
                disabled={!canInspect}
                onChange={(event) => {
                  chooseDetails(event.target.checked);
                  if (event.target.checked) showDetails();
                }}
              />
              Details
            </label>
            {artifactAction}
          </div>
        </StateStructureHeader>
        {unavailableField ? (
          <output className={inspectionStyles.pending}>
            The requested field is unavailable in this version.
          </output>
        ) : null}
        {contextError ? (
          <div className="mb-3">
            <Alert title="Some State details are unavailable" tone="warning">
              {contextError}
            </Alert>
          </div>
        ) : null}
        {!rows.length ? (
          <StateEmptyContent
            key={`${headCommit.hash}:${dataMode}`}
            initiallyExpanded={dataMode === 'structure'}
            schema={committedSchema}
            workspaceHref={workspaceHref}
            schemaHref={schemaHref}
          />
        ) : null}
        <div
          ref={layoutRef}
          className={cn(inspectionStyles.cols2, !showInspector && inspectionStyles.single)}
        >
          {content}
          {showInspector ? details : null}
        </div>
      </section>
    );
    if (dataMode === 'code')
      return (
        <StateCodeView
          yamlText={yamlText ?? buildCanonicalStateYaml(headCommit.content)}
          branch={branch}
          rootKey={headCommit.content.trees?.[0]?.key ?? 'state'}
          commitHash={headCommit.hash}
          schemaName={schemaName}
          renderLayout={renderWorkspace}
          reading={reading}
          selectedPath={selectedRowId && !selectedRow?.virtualGroup ? selectedRow?.path : undefined}
          onReturnToField={() => onDataModeChange?.('structure')}
        />
      );
    return renderWorkspace(
      !rows.length ? (
        <section aria-label="State structure rows" className={inspectionStyles.emptyStored}>
          No stored fields in this version.
        </section>
      ) : (
        <StateFieldTable
          rows={visibleRows}
          getModifiedAt={(row) => (row.virtualGroup ? undefined : modifiedTimes.get(row.path))}
          query={pathQuery}
          onQueryChange={(query) => onPathQueryChange?.(query)}
          selectedRowId={selectedRow?.id}
          isExpanded={(row) =>
            searching ||
            isStateStructureRowExpanded(row, expansionOverrides, expandedChanges.has(row.id))
          }
          onSelectRow={(row) => {
            if (addressedField && row.path !== addressedField) {
              lastAddress.current =
                row.virtualGroup || row.type === 'unknown' ? undefined : row.path;
              onAddressChange?.(lastAddress.current);
            }
            setUnavailableField(false);
            setSelectedRowId(row.id);
            showDetails();
          }}
          onToggleRow={toggleRow}
          onExpandAll={() =>
            setExpansionOverrides(
              Object.fromEntries(
                structureRows.filter((row) => row.expandable).map((row) => [row.id, true])
              )
            )
          }
          onCollapseAll={() =>
            setExpansionOverrides(
              Object.fromEntries(
                structureRows.filter((row) => row.expandable).map((row) => [row.id, false])
              )
            )
          }
        />
      ),
      <StateFieldTracePanel
        branch={branch}
        readParent={readParent}
        reading={reading}
        modifiedAt={selectedRow ? modifiedTimes.get(selectedRow.path) : undefined}
        changeReason={changeReason}
        headCommit={headCommit}
        parentCommit={parentCommit}
        onClose={closeDetails}
        schemaHref={schemaHref}
        explicitSelection={Boolean(selectedRowId)}
        row={selectedRow}
        committedSchema={committedSchema}
      />
    );
  }

  return (
    <section
      aria-label="Structured state tree"
      className={
        historyPresentation
          ? historyStyles.surface
          : 'grid min-h-0 min-w-0 flex-1 grid-rows-[minmax(0,1fr)_minmax(260px,38vh)] overflow-hidden bg-[var(--surface-app)] min-[1180px]:grid-cols-[minmax(0,1fr)_340px] min-[1180px]:grid-rows-1'
      }
    >
      <div
        ref={historyTreeRef}
        className="flex min-h-0 min-w-0 flex-col"
        onWheel={() => setWalkthroughPlaying(false)}
        onTouchStart={() => setWalkthroughPlaying(false)}
      >
        {historyPresentation && historyToolbar?.(visibleRows.length)}
        <StateScrollArea
          horizontal={historyPresentation}
          className="min-h-0 min-w-0 flex-1 border-x border-t border-[var(--stroke-divider)] bg-[var(--surface-panel)]"
          label="State rows"
        >
          <table className="w-full min-w-0 table-fixed border-separate border-spacing-0 text-left">
            <colgroup>
              <col className={inlineDiff && !historyPresentation ? 'w-[27%]' : 'w-[29%]'} />
              <col className={inlineDiff && !historyPresentation ? 'w-[42%]' : 'w-[34%]'} />
              <col className={inlineDiff && !historyPresentation ? 'w-[22%]' : 'w-[28%]'} />
              <col className="w-[9%]" />
            </colgroup>
            <tbody>
              {visibleRows.length === 0 && (
                <tr>
                  <td colSpan={4} className="p-4 text-[13px] text-[var(--text-tertiary)]">
                    {searching ? 'No matching state nodes.' : 'No state nodes in this snapshot.'}
                  </td>
                </tr>
              )}
              {visibleRows.map((row) => (
                <StatePointTableRow
                  changeReason={changeReason}
                  expanded={
                    searching ||
                    isStateStructureRowExpanded(
                      row,
                      expansionOverrides,
                      expandedChanges.has(row.id)
                    )
                  }
                  inlineDiff={inlineDiff && !historyPresentation}
                  historyPresentation={historyPresentation}
                  walkthroughPending={
                    historyPresentation &&
                    walkthroughStep !== null &&
                    Boolean(row.diff) &&
                    historyCards.findIndex(
                      (card) => card.id === row.id || card.path.startsWith(`${row.path}/`)
                    ) >= walkthroughStep
                  }
                  walkthroughValue={
                    historyPresentation && row.expandable && !row.diff?.exact
                      ? `${historyChildCounts.get(row.path) ?? 0} field${historyChildCounts.get(row.path) === 1 ? '' : 's'}`
                      : historyPresentation && walkthroughStep !== null && row.diff?.exact
                        ? historyCards.findIndex((card) => card.id === row.id) < walkthroughStep
                          ? row.diff.kind === 'removed'
                            ? 'Removed'
                            : row.diff.afterValue
                          : row.diff.kind === 'added'
                            ? 'Not yet added'
                            : row.diff.beforeValue
                        : undefined
                  }
                  key={row.id}
                  modifiedLabel={modifiedLabel}
                  onSelect={() => {
                    setWalkthroughPlaying(false);
                    setSelectedRowId(row.id);
                  }}
                  onToggle={() => toggleRow(row)}
                  row={
                    historyPresentation && row.expandable
                      ? {
                          ...row,
                          childCount: historyChildCounts.get(row.path) ?? 0,
                          value:
                            row.value === '-'
                              ? `${historyChildCounts.get(row.path) ?? 0} field${historyChildCounts.get(row.path) === 1 ? '' : 's'}`
                              : row.value,
                        }
                      : row
                  }
                  selected={
                    historyPresentation ? selectedRowId === row.id : selectedRow?.id === row.id
                  }
                />
              ))}
            </tbody>
          </table>
          {historyPresentation &&
            walkthroughStep !== null &&
            (() => {
              const removed = historyCards.find(
                (card, index) =>
                  card.id === selectedRowId &&
                  card.change.kind === 'removed' &&
                  index < walkthroughStep
              );
              return removed ? (
                <output className={historyStyles.removalNotice}>
                  <span>
                    − {removed.name} · {removed.change.beforeValue}
                  </span>
                  <span>Removed from {removed.path.slice(0, removed.path.lastIndexOf('/'))}</span>
                </output>
              ) : null;
            })()}
        </StateScrollArea>
      </div>
      {historyPresentation && nodeHistoryOpen && nodeHistoryEnabled && selectedRow ? (
        <aside className={historyStyles.inspector}>
          <StateNodeHistoryPanel
            key={`${headCommit.hash}:${selectedRow.path}`}
            commit={headCommit}
            path={selectedRow.path}
            name={selectedRow.key}
            onBack={() => setNodeHistoryOpen(false)}
          />
        </aside>
      ) : historyPresentation ? (
        <HistoryChangeInspector
          cards={historyCards}
          selectedId={selectedRowId}
          onSelect={selectHistoryCard}
          step={walkthroughStep}
          playing={walkthroughPlaying}
          onStep={showWalkthroughStep}
          onPlayingChange={setWalkthroughPlaying}
          changeReason={changeReason}
          onViewNodeHistory={
            nodeHistoryEnabled && selectedRow && !selectedRow.virtualGroup
              ? () => {
                  setWalkthroughPlaying(false);
                  setNodeHistoryOpen(true);
                }
              : undefined
          }
        />
      ) : (
        <StateSelectedNodeInspector
          nodeHistoryEnabled={nodeHistoryEnabled}
          rows={structureRows}
          readOnly={readOnly}
          branch={branch}
          changeReason={changeReason}
          headCommit={headCommit}
          modifiedLabel={modifiedLabel}
          positionLabel={selectedPositionLabel}
          row={selectedRow}
          schemaName={schemaName}
          validationIssues={validationIssues}
          validationReady={validationReady}
        />
      )}
    </section>
  );
}

interface StateStructureRow extends StatePointRow {
  childCount?: number;
  collapseByDefault?: boolean;
  diff?: StateStructureDiffMeta;
  parentPath: string | null;
  removedFromParent?: boolean;
  virtualGroup?: boolean;
}

interface StateStructureDiffMeta {
  afterValue: string;
  beforeValue: string;
  count: number;
  evidence?: string;
  evidenceSource?: string;
  exact: boolean;
  kind: StructuredDiffKind;
  op: string;
  reason: string;
  summary: string;
}

type NormalizedStructuredDiffChange = StructuredDiffChange & { path: string };

function StateFieldTracePanel({
  branch,
  readParent,
  reading,
  modifiedAt,
  changeReason,
  headCommit,
  parentCommit,
  onClose,
  row,
  committedSchema,
  schemaHref,
  explicitSelection,
}: {
  schemaHref?: string;
  readParent?: ReturnType<typeof useStateFieldModifiedTimes>['readParent'];
  reading?: StateReading;
  modifiedAt?: string;
  explicitSelection: boolean;
  committedSchema?: CommittedSchemaState;
  branch: string;
  changeReason: string;
  headCommit: ApiCommit;
  parentCommit?: ApiCommit | null;
  onClose: () => void;
  row: StateStructureRow | null;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const history = useWorkspaceCommitChanges(headCommit.project_id, headCommit.hash);
  const currentFields = useMemo(
    () => indexStatePointValues(headCommit.content),
    [headCommit.content]
  );
  const previousFields = useMemo(
    () =>
      parentCommit && !parentCommit.contentUnavailable
        ? indexStatePointValues(parentCommit.content)
        : null,
    [parentCommit]
  );
  const panelRef = useRef<HTMLElement>(null);
  const fieldId = row?.id;
  const [trace, setTrace] = useState(reading?.state.fieldHistory);
  function setHistory(path?: string, revision?: string, scanned?: number, scroll?: number) {
    const next = path ? { path, revision, scanned, scroll } : undefined;
    setTrace(next);
    if (reading) {
      reading.state.fieldHistory = next;
      reading.save();
    }
  }
  useLayoutEffect(() => {
    if (fieldId && panelRef.current) panelRef.current.scrollTop = 0;
  }, [fieldId]);
  const currentField = row && !row.virtualGroup ? currentFields.get(row.path) : null;
  const header = (
    <header className={inspectionStyles.traceHeader}>
      <GitCommit aria-hidden="true" />
      <h2>Details</h2>
      <button aria-label="Hide details" onClick={onClose} type="button">
        <X />
      </button>
    </header>
  );
  if (!row || !currentField) {
    return (
      <aside ref={panelRef} aria-label="Field trace" className={inspectionStyles.trace}>
        {header}
        {!row ? (
          <p>Select a field to inspect it.</p>
        ) : row.virtualGroup ? (
          <p>
            {row.key} groups {row.childCount} fields for reading. Expand the group to inspect a
            stored value.
          </p>
        ) : (
          <p>Value unavailable for this path. Inspect the field tree in Code.</p>
        )}
      </aside>
    );
  }

  const repositoryPath = getCanonicalRepositoryPath(pathname);
  const versionReturn = stateVersionHref(repositoryPath, headCommit, 'structure', row.path);
  const returnTo =
    explicitSelection || headCommit.address_number || !searchParams.has('commit')
      ? versionReturn
      : buildReturnTo(pathname, searchParams);
  const path = row.path;
  const commitTarget = (revision: ApiCommit) =>
    historyCommitHref(
      getProjectIdHistoryPath(headCommit.project_id, {
        branch: revision.address_number && repositoryPath ? undefined : branch,
        repositoryPath,
        field: path,
        returnTo: versionReturn,
      }),
      revision
    );
  if (trace?.path === path) {
    return (
      <aside
        aria-label="Field trace"
        className={cn(inspectionStyles.trace, inspectionStyles.timeline)}
      >
        <StateNodeHistoryPanel
          key={path}
          path={path}
          name={row.key}
          commit={headCommit}
          onBack={() => setHistory()}
          field={{
            href: commitTarget,
            readParent,
            focus: trace.revision,
            scanned: trace.scanned,
            scroll: trace.scroll,
            remember: (hash, scanned, scroll) => setHistory(path, hash, scanned, scroll),
          }}
        />
      </aside>
    );
  }
  const contract = fieldAtBinding(committedSchema?.snapshot, row.path);
  const sourceLabel = stateInspectorSourceLabel(row, headCommit);
  const sourceHref = stateInspectorSourceHref(row, headCommit, branch);
  const previousField = previousFields?.get(row.path);
  const comparisonUnavailable =
    previousField === null || (!previousFields && headCommit.parents.length > 0);
  const archivedAction =
    history.data?.source === 'authoring'
      ? history.data.actions
          .filter(({ cards, before: actionBefore, after: actionAfter }) =>
            composeDraftChangeCards(cards, actionBefore, actionAfter).some((card) => {
              const path = normalizeStateStructurePath(
                authoringSemanticPath(card.path) ?? card.path
              );
              return (
                path === row.path ||
                path.startsWith(`${row.path}/`) ||
                ((card.before === undefined || card.after === undefined) &&
                  row.path.startsWith(`${path}/`)) ||
                ((path === 'content' || path === 'content/trees') && row.diff?.exact)
              );
            })
          )
          .sort((left, right) => right.action.sequence - left.action.sequence)[0]?.action
      : undefined;

  return (
    <aside ref={panelRef} aria-label="Field trace" className={inspectionStyles.trace}>
      {header}
      <StateFieldDetails
        key={JSON.stringify([headCommit.project_id, headCommit.hash, row.id])}
        name={row.key}
        path={row.path}
        revision={shortHash(headCommit.hash)}
        current={currentField.value}
        previous={previousField?.value}
        genesis={!headCommit.parents.length}
        comparisonUnavailable={comparisonUnavailable}
      />
      <div className={inspectionStyles.traceSupplement}>
        <button
          type="button"
          className={inspectionStyles.fieldHistory}
          onClick={() => setHistory(row.path)}
        >
          <History size={14} aria-hidden="true" />
          Field history
          <span>
            {modifiedAt ? (
              <time dateTime={modifiedAt} title={formatDate(modifiedAt)}>
                Last modified {relativeTime(modifiedAt)}
              </time>
            ) : (
              'Check history'
            )}
          </span>
          <ChevronRight size={14} aria-hidden="true" />
        </button>
        {history.loading ? <output>Loading archived actions…</output> : null}
        {archivedAction ? (
          <ComposeChangeReason
            reason={archivedAction.reason ?? changeReason}
            actor={archivedAction.actor.id}
            channel={archivedAction.channel}
            timestamp={archivedAction.publishedAt}
            action={archivedAction}
            contextLabel={`Committed action · A${archivedAction.sequence}. YOps describes the whole action.`}
          />
        ) : row.diff ? (
          <ComposeChangeReason
            heading="Commit details"
            reason={changeReason || 'No commit reason recorded.'}
            channelLabel={commitByline(headCommit)}
            timestamp={headCommit.committed_at}
          />
        ) : null}
        {!archivedAction && history.data?.source === 'commit_diff' ? (
          <p className={inspectionStyles.ctr}>
            Original action records were not archived for this Commit.
          </p>
        ) : null}
        {history.error ? <p role="alert">{history.error}</p> : null}
        {!archivedAction && history.data?.nextBeforeSequence ? (
          <button type="button" onClick={history.loadMore}>
            Load earlier actions
          </button>
        ) : null}
        <section className={inspectionStyles.sc}>
          <h3 className={inspectionStyles.l}>Schema</h3>
          {contract ? (
            <>
              <p className={inspectionStyles.ctr}>
                {typeof contract.definition.type === 'string' ? contract.definition.type : row.type}{' '}
                · {contract.required ? 'Required' : 'Optional'}
              </p>
              {typeof contract.definition.description === 'string' ? (
                <p className={inspectionStyles.ctr}>{contract.definition.description}</p>
              ) : null}
            </>
          ) : (
            <p className={inspectionStyles.ctr}>
              {committedSchema?.loading
                ? 'Loading Schema details…'
                : committedSchema?.error
                  ? 'Schema details unavailable. Stored values remain readable.'
                  : 'No field definition available for this version.'}
            </p>
          )}
          {schemaHref ? (
            <Link
              href={commitSchemaHref(
                schemaHref,
                (repositoryPath && headCommit.address_number) || headCommit.hash,
                versionReturn,
                row.path
              )}
              prefetch={false}
              className={inspectionStyles.lnk}
            >
              View Schema at {shortHash(headCommit.hash)} <ExternalLink aria-hidden="true" />
            </Link>
          ) : null}
        </section>
        {sourceHref || sourceLabel ? (
          <div className={inspectionStyles.hint}>
            <span>{row.diff?.evidenceSource ? 'Source' : 'Commit source'}</span>
            {sourceHref ? (
              <Link href={sourceHref}>{sourceLabel || 'Linked source'}</Link>
            ) : (
              <span>{sourceLabel}</span>
            )}
          </div>
        ) : null}
        <Link
          className={inspectionStyles.lnk}
          href={historyCommitHref(
            getProjectIdHistoryPath(headCommit.project_id, {
              branch: headCommit.address_number && repositoryPath ? undefined : branch,
              repositoryPath,
              returnTo,
            }),
            headCommit
          )}
        >
          View selected commit {shortHash(headCommit.hash)} <ExternalLink />
        </Link>
      </div>
    </aside>
  );
}

function StatePointTableRow({
  changeReason,
  expanded,
  modifiedLabel,
  onSelect,
  onToggle,
  row,
  selected,
  inlineDiff = false,
  historyPresentation = false,
  walkthroughValue,
  walkthroughPending = false,
}: {
  changeReason: string;
  expanded: boolean;
  modifiedLabel: string;
  onSelect: () => void;
  onToggle: () => void;
  row: StateStructureRow;
  selected: boolean;
  inlineDiff?: boolean;
  historyPresentation?: boolean;
  walkthroughValue?: string;
  walkthroughPending?: boolean;
}) {
  const expandableLabel = `${expanded ? 'Collapse' : 'Expand'} ${row.key}`;
  const changedInCommit = Boolean(row.diff);
  const showModifiedLabel =
    row.diff?.exact ||
    (changedInCommit && row.depth === 0) ||
    row.diff?.kind === 'added' ||
    row.diff?.kind === 'removed' ||
    (!changedInCommit && row.status !== 'unchanged' && row.status !== 'missing');
  const rowHeightClass = stateStructureRowHeightClass(row);

  return (
    <tr
      aria-selected={selected}
      data-parent={row.expandable ? 'true' : undefined}
      data-pending={walkthroughPending ? 'true' : undefined}
      data-diff-exact={row.diff?.exact ? 'true' : undefined}
      data-diff-kind={row.diff?.kind}
      data-selected={selected ? 'true' : undefined}
      className={cn(
        'group cursor-pointer text-[var(--text-primary)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)]/45',
        rowHeightClass,
        stateStructureRowToneClass(row),
        !changedInCommit && row.depth > 0 && row.expandable && 'bg-[var(--surface-app)]/55',
        !changedInCommit && row.status === 'missing' && 'bg-[var(--status-warning-muted)]/25',
        selected && !historyPresentation && '[&>td]:bg-[var(--panel)]'
      )}
      onClick={() => {
        onSelect();
        if (row.expandable && (!historyPresentation || !row.diff?.exact)) onToggle();
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        onSelect();
        if (row.expandable && (!historyPresentation || !row.diff?.exact)) onToggle();
      }}
      tabIndex={0}
    >
      <td className="sticky left-0 z-10 border-b border-[var(--stroke-divider)] bg-inherit py-0 pl-4 pr-5">
        <StateDiffGutter diff={walkthroughPending ? undefined : row.diff} />
        <span
          className={cn('flex min-w-0 items-center gap-1.5', rowHeightClass)}
          style={{ paddingLeft: row.depth * 16 }}
        >
          {row.expandable ? (
            <button
              aria-expanded={expanded}
              aria-label={expandableLabel}
              className="-m-1 inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-[var(--text-tertiary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]/40"
              onClick={(event) => {
                event.stopPropagation();
                onSelect();
                onToggle();
              }}
              type="button"
            >
              {expanded ? (
                <ChevronDown aria-hidden="true" className="size-3.5" />
              ) : (
                <ChevronRight aria-hidden="true" className="size-3.5" />
              )}
            </button>
          ) : (
            <span aria-hidden="true" className="size-5 shrink-0" />
          )}
          <span
            className={cn(
              'min-w-0 flex-1 truncate',
              stateStructureKeyTypographyClass(row),
              row.status === 'missing' && 'text-[var(--status-warning)]'
            )}
            title={row.path}
          >
            {row.key}
          </span>
          {row.expandable && row.childCount ? (
            <span className="ml-1 shrink-0 font-mono text-xs font-medium leading-4 tabular-nums text-[var(--text-tertiary)]">
              {row.childCount}
            </span>
          ) : null}
        </span>
      </td>
      <td className="border-b border-[var(--stroke-divider)] bg-inherit px-4 py-0">
        {walkthroughValue !== undefined ? (
          <span
            key={walkthroughValue}
            className={cn(
              historyStyles.previewValue,
              stateStructureValueTypographyClass(walkthroughValue)
            )}
            title={walkthroughValue}
          >
            {walkthroughValue}
          </span>
        ) : inlineDiff && row.diff?.exact ? (
          <StateInlineDiffValue diff={row.diff} compact={historyPresentation} />
        ) : (
          <StateValueCell row={row} />
        )}
      </td>
      <td className="border-b border-[var(--stroke-divider)] bg-inherit px-4 py-0">
        {!walkthroughPending &&
          (!historyPresentation || row.diff?.kind !== 'modified' || row.diff?.exact) && (
            <StateEffectCell
              changeReason={changeReason}
              row={
                historyPresentation && row.diff && !row.diff.exact && row.diff.kind !== 'modified'
                  ? {
                      ...row,
                      sourceOp: row.diff.kind === 'added' ? 'add' : 'remove',
                      diff: { ...row.diff, exact: true },
                    }
                  : row
              }
            />
          )}
      </td>
      <td className="relative whitespace-nowrap border-b border-[var(--stroke-divider)] bg-inherit py-0 pl-3 pr-8 text-right font-sans text-xs font-normal italic leading-4 tracking-[0.01em] tabular-nums text-[var(--text-tertiary)]">
        {showModifiedLabel && !walkthroughPending ? modifiedLabel : null}
      </td>
    </tr>
  );
}

function stateStructureKeyTypographyClass(row: StateStructureRow): string {
  const machineKey = stateStructureMachineKey(row.key);
  if (machineKey) {
    return cn(
      'font-mono text-[13px] leading-5 tracking-normal',
      row.diff?.kind === 'removed'
        ? 'font-medium text-[var(--diff-removed-text)]'
        : row.expandable
          ? 'font-medium text-[var(--text-primary)]'
          : 'font-medium text-[var(--text-secondary)]'
    );
  }
  if (row.expandable && row.depth === 0) {
    return 'font-sans text-[14px] font-semibold leading-5 tracking-normal text-[var(--text-primary)]';
  }
  if (row.expandable && row.depth === 1) {
    return 'font-sans text-[14px] font-semibold leading-5 tracking-normal text-[var(--text-primary)]';
  }
  if (row.expandable) {
    return 'font-sans text-[13px] font-semibold leading-5 tracking-normal text-[var(--text-primary)]';
  }
  if (row.diff?.kind === 'removed') {
    return 'font-sans text-[13px] font-medium leading-5 tracking-normal text-[var(--diff-removed-text)]';
  }
  return 'font-sans text-[13px] font-medium leading-5 tracking-normal text-[var(--text-secondary)]';
}

function stateStructureMachineKey(value: string): boolean {
  return value.includes('_') || value.includes('/') || /\d/.test(value);
}

function stateStructureRowHeightClass(row: StateStructureRow): string {
  if (row.expandable) return 'h-9';
  return 'h-[34px]';
}

function StateInlineDiffValue({
  diff,
  compact = false,
}: {
  diff: StateStructureDiffMeta;
  compact?: boolean;
}) {
  return (
    <div className={compact ? historyStyles.inlineValues : 'min-w-0 py-1 text-[13px] leading-5'}>
      {diff.kind !== 'added' && (
        // biome-ignore lint/a11y/useSemanticElements: This groups read-only diff text, not form controls for a fieldset.
        <div
          role="group"
          aria-label="Before value"
          className="flex items-start gap-2 text-[var(--diff-removed-text)]"
        >
          <span aria-hidden="true" className="w-3 shrink-0 font-mono">
            −
          </span>
          <span className="sr-only">Before: </span>
          <span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">
            {diff.beforeValue}
          </span>
        </div>
      )}
      {diff.kind !== 'removed' && (
        // biome-ignore lint/a11y/useSemanticElements: This groups read-only diff text, not form controls for a fieldset.
        <div
          role="group"
          aria-label="Result value"
          className="flex items-start gap-2 text-[var(--diff-added-text)]"
        >
          <span aria-hidden="true" className="w-3 shrink-0 font-mono">
            +
          </span>
          <span className="sr-only">Result: </span>
          <span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">
            {diff.afterValue}
          </span>
        </div>
      )}
    </div>
  );
}

function StateDiffGutter({ diff }: { diff?: StateStructureDiffMeta }) {
  if (!diff || (diff.kind === 'modified' && !diff.exact)) return null;
  return (
    <span
      aria-hidden="true"
      className={cn('absolute inset-y-0 left-0 w-[3px]', stateStructureDiffGutterClass(diff.kind))}
    />
  );
}

function StateDiffBadge({ diff, sourceOp }: { diff: StateStructureDiffMeta; sourceOp: string }) {
  return (
    <span
      className={cn(
        'inline-flex h-5 shrink-0 items-center gap-1 rounded-[5px] px-1.5 font-sans text-xs font-semibold leading-4 tracking-normal',
        stateStructureDiffBadgeClass(diff.kind)
      )}
      title={diff.summary}
    >
      <span aria-hidden="true" className="font-mono text-xs tracking-normal">
        {stateStructureDiffSymbol(diff.kind)}
      </span>
      <span>{stateStructureDiffOperationLabel(diff, sourceOp)}</span>
    </span>
  );
}

function StateDiffSummary({ diff }: { diff: StateStructureDiffMeta }) {
  return (
    <span
      className={cn(
        'inline-flex w-3 shrink-0 items-center justify-center font-mono text-xs font-semibold leading-4 tracking-normal',
        stateStructureDiffTextClass(diff.kind)
      )}
      title={diff.summary}
    >
      <span aria-hidden="true">{stateStructureDiffSymbol(diff.kind)}</span>
      <span className="sr-only">{stateStructureDiffOperationLabel(diff, '-')}</span>
    </span>
  );
}

function stateStructureRowToneClass(row: StateStructureRow): string {
  if (!row.diff) {
    return 'hover:bg-[var(--surface-hover)]';
  }

  if (row.diff?.kind === 'added') {
    return 'bg-[var(--diff-added-bg)] hover:bg-[var(--diff-added-bg)]';
  }
  if (row.diff?.kind === 'removed') {
    return 'bg-[var(--diff-removed-bg)] hover:bg-[var(--diff-removed-bg)]';
  }
  if (!row.diff.exact || row.expandable) {
    return 'hover:bg-[var(--surface-hover)]';
  }
  if (row.diff?.kind === 'modified') {
    return 'bg-[var(--diff-modified-bg)] hover:bg-[var(--diff-modified-bg)]';
  }
  return 'hover:bg-[var(--surface-hover)]';
}

function stateStructureDiffGutterClass(kind: StructuredDiffKind): string {
  if (kind === 'added') return 'bg-[var(--diff-added-accent)]';
  if (kind === 'removed') return 'bg-[var(--diff-removed-accent)]';
  return 'bg-[var(--diff-modified-accent)]';
}

function stateStructureDiffBadgeClass(kind: StructuredDiffKind): string {
  if (kind === 'added') {
    return 'bg-[var(--diff-added-word-bg)] text-[var(--diff-added-text)]';
  }
  if (kind === 'removed') {
    return 'bg-[var(--diff-removed-word-bg)] text-[var(--diff-removed-text)]';
  }
  return 'bg-[var(--diff-modified-word-bg)] text-[var(--diff-modified-text)]';
}

function stateStructureDiffTextClass(kind: StructuredDiffKind): string {
  if (kind === 'added') return 'text-[var(--diff-added-text)]';
  if (kind === 'removed') return 'text-[var(--diff-removed-text)]';
  return 'text-[var(--diff-modified-text)]';
}

function stateStructureDiffSymbol(kind: StructuredDiffKind): string {
  if (kind === 'added') return '+';
  if (kind === 'removed') return '\u2212';
  return '~';
}

function stateStructureDiffOperationLabel(diff: StateStructureDiffMeta, sourceOp: string): string {
  const operation = sourceOp === '-' ? diff.op : sourceOp;
  if (operation) return operation;
  if (diff.kind === 'added') return 'Added';
  if (diff.kind === 'removed') return 'Removed';
  return 'Modified';
}

function StateEffectCell({ changeReason, row }: { changeReason: string; row: StateStructureRow }) {
  if (row.diff) {
    const fullReason = row.diff.reason || row.diff.summary;
    const reason = row.diff.exact
      ? compactStateChangeReason(fullReason)
      : `${String(row.diff.count)} path${row.diff.count === 1 ? '' : 's'} changed`;
    return (
      <span className="flex min-w-0 items-center gap-[7px]">
        {row.diff.exact ? (
          <StateDiffBadge diff={row.diff} sourceOp={row.sourceOp} />
        ) : (
          <StateDiffSummary diff={row.diff} />
        )}
        <span
          className="block min-w-0 truncate font-sans text-xs font-normal leading-[18px] tracking-normal text-[var(--text-secondary)]"
          title={fullReason || reason}
        >
          {reason}
        </span>
      </span>
    );
  }

  if (row.status === 'missing' || row.status === 'unchanged') {
    return null;
  }

  const operationLabel = row.sourceOp === '-' ? row.statusLabel : row.sourceOp;
  const reason = row.statusLabel === operationLabel ? 'Operation applied' : row.statusLabel;

  return (
    <span className="flex min-w-0 items-center gap-[7px]">
      <span className="inline-flex h-5 shrink-0 items-center rounded-[5px] bg-[var(--surface-app)] px-1.5 font-sans text-xs font-semibold leading-4 tracking-normal text-[var(--text-secondary)]">
        {operationLabel}
      </span>
      <span
        className="block min-w-0 truncate font-sans text-xs font-normal leading-[18px] tracking-normal text-[var(--text-secondary)]"
        title={changeReason || reason}
      >
        {reason}
      </span>
    </span>
  );
}

function compactStateChangeReason(reason: string): string {
  const compact = reason.trim().replace(/^This commit\s+/i, '');
  if (!compact) return reason;
  return compact.charAt(0).toUpperCase() + compact.slice(1);
}

function StateSelectedNodeInspector({
  branch,
  changeReason,
  headCommit,
  modifiedLabel,
  positionLabel,
  row,
  rows,
  schemaName,
  validationIssues,
  validationReady,
  readOnly,
  nodeHistoryEnabled,
}: {
  branch: string;
  changeReason: string;
  headCommit: ApiCommit;
  modifiedLabel: string;
  positionLabel: string | null;
  row: StateStructureRow | null;
  rows: StateStructureRow[];
  schemaName: string;
  validationIssues: StateInspectorValidationIssue[];
  validationReady: boolean;
  readOnly: boolean;
  nodeHistoryEnabled: boolean;
}) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const authorLabel = commitByline(headCommit);
  const sourceLabel = stateInspectorSourceLabel(row, headCommit);
  const diffTone = stateInspectorDiffTone(row?.diff?.kind);
  const beforeValue = row ? stateInspectorBeforeValue(row) : '';
  const resultValue = row ? stateInspectorResultValue(row) : '';
  const whyText = row ? stateInspectorWhyText(row, changeReason) : '';
  const [editing, setEditing] = useState(false);
  const [draftResult, setDraftResult] = useState(resultValue);
  const [draftSource, setDraftSource] = useState(sourceLabel);
  const [draftWhy, setDraftWhy] = useState(whyText);

  useEffect(() => {
    setEditing(false);
    setDraftResult(resultValue);
    setDraftSource(sourceLabel);
    setDraftWhy(whyText);
  }, [resultValue, row?.id, sourceLabel, whyText]);

  return (
    <aside
      aria-label="State change provenance"
      className="min-h-0 min-w-0 overflow-hidden border-t border-[var(--stroke-divider)] bg-[var(--surface-card)] min-[1180px]:border-l min-[1180px]:border-t-0"
    >
      {historyOpen && nodeHistoryEnabled && row && !row.virtualGroup ? (
        <StateNodeHistoryPanel
          key={`${headCommit.hash}:${row.path}`}
          commit={headCommit}
          path={row.path}
          name={row.key}
          onBack={() => setHistoryOpen(false)}
        />
      ) : editing && !readOnly ? (
        <StateChangeEditPanel
          baseRevisionLabel={shortHash(headCommit.hash)}
          beforeValue={beforeValue}
          draftResult={draftResult}
          draftSource={draftSource}
          draftWhy={draftWhy}
          onCancel={() => {
            setDraftResult(resultValue);
            setDraftSource(sourceLabel);
            setDraftWhy(whyText);
            setEditing(false);
          }}
          onDraftResultChange={setDraftResult}
          onDraftSourceChange={setDraftSource}
          onDraftWhyChange={setDraftWhy}
          onSave={() => setEditing(false)}
          pathLabel={row ? stateInspectorPathLabel(row) : ''}
          row={row}
        />
      ) : (
        <StateChangeReviewPanel
          onViewNodeHistory={nodeHistoryEnabled ? () => setHistoryOpen(true) : undefined}
          readOnly={readOnly}
          authorLabel={authorLabel}
          beforeValue={beforeValue}
          branch={branch}
          diffTone={diffTone}
          headCommit={headCommit}
          modifiedLabel={modifiedLabel}
          onEdit={() => row && setEditing(true)}
          positionLabel={positionLabel}
          resultValue={resultValue}
          row={row}
          rows={rows}
          schemaName={schemaName}
          sourceLabel={sourceLabel}
          validationIssues={validationIssues}
          validationReady={validationReady}
          whyText={whyText}
        />
      )}
    </aside>
  );
}

function StateChangeReviewPanel({
  authorLabel,
  beforeValue,
  branch,
  diffTone,
  headCommit,
  modifiedLabel,
  onEdit,
  positionLabel,
  resultValue,
  row,
  rows,
  schemaName,
  sourceLabel,
  validationIssues,
  validationReady,
  whyText,
  readOnly,
  onViewNodeHistory,
}: {
  authorLabel: string;
  beforeValue: string;
  branch: string;
  diffTone: StateInspectorTone;
  headCommit: ApiCommit;
  modifiedLabel: string;
  onEdit: () => void;
  positionLabel: string | null;
  resultValue: string;
  row: StateStructureRow | null;
  rows: StateStructureRow[];
  schemaName: string;
  sourceLabel: string;
  validationIssues: StateInspectorValidationIssue[];
  validationReady: boolean;
  whyText: string;
  readOnly: boolean;
  onViewNodeHistory?: () => void;
}) {
  const [technicalOpen, setTechnicalOpen] = useState(false);
  const checks =
    row && !readOnly
      ? stateInspectorChecks(row, headCommit, schemaName, validationIssues, validationReady)
      : [];
  const failedChecks = checks.filter((check) => !check.passed);
  const passedCheckCount = checks.length - failedChecks.length;
  const checkSummary = readOnly
    ? 'Verification results not loaded'
    : failedChecks.length > 0
      ? `${passedCheckCount} passed · ${failedChecks.length} ${
          failedChecks.length === 1 ? 'needs review' : 'need review'
        }`
      : 'Replay matched · Schema valid';
  const technicalDetailsId = row
    ? `state-technical-details-${stateInspectorDomToken(row.id)}`
    : undefined;
  const sourceHref = row ? stateInspectorSourceHref(row, headCommit, branch) : null;

  useEffect(() => {
    setTechnicalOpen(false);
  }, [row?.id]);

  return (
    <form
      aria-label="State change provenance form"
      className="flex h-full min-h-0 min-w-0 flex-col"
      onSubmit={(event) => event.preventDefault()}
    >
      <StateScrollArea
        className="min-h-0 flex-1 bg-[var(--surface-card)]"
        label="State change provenance"
      >
        {row ? (
          <div className="min-w-0">
            <header className="min-w-0 border-b border-[var(--stroke-divider)] px-4 pb-8 pt-4">
              <span className="sr-only">
                {stateInspectorPathLabel(row)} · {positionLabel ?? '1 of 1'} · {authorLabel} ·{' '}
                {shortHash(headCommit.hash)} · {modifiedLabel}
              </span>
              <div className="flex min-w-0 items-center gap-2">
                <span className="text-xs font-semibold uppercase leading-4 text-[var(--text-tertiary)]">
                  {readOnly ? 'Selected node' : 'Selected change'}
                </span>
                <span
                  className={cn(
                    'text-xs font-semibold uppercase leading-4',
                    stateInspectorTextToneClass(diffTone)
                  )}
                >
                  {stateInspectorKindLabel(row)}
                </span>
              </div>
              <h2
                className="mt-3 truncate text-[18px] font-semibold leading-7 text-[var(--text-primary)]"
                title={row.path}
              >
                {row.key}
              </h2>
              {readOnly ? (
                <StateNodeDataCards row={row} rows={rows} />
              ) : (
                <StateInspectorInlineChange
                  beforeValue={beforeValue}
                  resultValue={resultValue}
                  tone={diffTone}
                />
              )}
            </header>

            <div className="relative px-4 pb-5 pt-9">
              <span
                aria-hidden="true"
                className="absolute bottom-8 left-8 top-10 w-px bg-[var(--stroke-divider)]"
              />
              <StateReviewTimelineItem icon={CircleHelp} title="Why">
                <p className="text-[13px] leading-5 text-[var(--text-primary)]">{whyText}</p>
              </StateReviewTimelineItem>

              <StateReviewTimelineItem icon={Link2} title="Source">
                {sourceHref ? (
                  <Link
                    className="block min-w-0 truncate font-mono text-[13px] font-semibold leading-5 text-[var(--accent-commit)] underline-offset-2 transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]/35"
                    href={sourceHref}
                    title={sourceLabel}
                  >
                    {sourceLabel}
                  </Link>
                ) : (
                  <span className="block min-w-0 truncate font-mono text-[13px] font-medium leading-5 text-[var(--text-tertiary)]">
                    {sourceLabel || 'No source material linked'}
                  </span>
                )}
                <p className="mt-3 font-mono text-xs leading-[18px] text-[var(--text-secondary)]">
                  {stateInspectorSourcePreview(row)}
                </p>
              </StateReviewTimelineItem>

              <StateReviewTimelineItem icon={ShieldCheck} title={readOnly ? 'Checks' : 'Verified'}>
                <div className="flex min-w-0 items-center gap-2 text-[13px] leading-5 text-[var(--text-primary)]">
                  <span
                    className={cn(
                      'size-1.5 shrink-0 rounded-full',
                      readOnly
                        ? 'bg-[var(--text-tertiary)]'
                        : failedChecks.length > 0
                          ? 'bg-[var(--status-error)]'
                          : 'bg-[var(--status-success)]'
                    )}
                  />
                  <span className="truncate">{checkSummary}</span>
                </div>
                {failedChecks.length > 0 ? (
                  <div className="mt-3 grid gap-2">
                    {failedChecks.map((check) => (
                      <div
                        className="border-l-2 border-[var(--status-error)] bg-[var(--status-error-muted)] py-1 pl-2.5"
                        key={check.id}
                      >
                        <p className="text-[13px] font-semibold leading-5 text-[var(--status-error)]">
                          {check.label}
                        </p>
                        <p className="mt-0.5 text-xs leading-[18px] text-[var(--text-secondary)]">
                          {check.detail}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : null}
              </StateReviewTimelineItem>
            </div>

            <div className="border-b border-[var(--stroke-divider)]">
              <div className="flex min-h-10 items-center justify-between px-4 text-[13px] leading-5">
                <span className="text-[var(--text-secondary)]">Technical details</span>
                <button
                  aria-controls={technicalDetailsId}
                  aria-expanded={technicalOpen}
                  className="rounded-[4px] px-1 font-medium text-[var(--accent-commit)] transition-colors hover:text-[var(--commit-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]/35"
                  onClick={() => setTechnicalOpen((open) => !open)}
                  type="button"
                >
                  {technicalOpen ? 'Hide' : 'View'}
                </button>
              </div>
              {technicalOpen ? (
                <StateTechnicalDetails
                  readOnly={readOnly}
                  headCommit={headCommit}
                  id={technicalDetailsId}
                  row={row}
                  schemaName={schemaName}
                  sourceLabel={sourceLabel}
                />
              ) : null}
            </div>
          </div>
        ) : (
          <div className="p-4">
            <p className="rounded-[6px] border border-dashed border-[var(--stroke-divider)] bg-[var(--surface-app)] px-3 py-4 text-[13px] leading-5 text-[var(--text-secondary)]">
              No state point selected.
            </p>
          </div>
        )}
      </StateScrollArea>
      {readOnly ? (
        <footer className="shrink-0 border-t border-[var(--stroke-divider)] px-4 py-3 text-xs text-[var(--text-tertiary)]">
          {onViewNodeHistory && (
            <button
              type="button"
              disabled={!row || row.virtualGroup}
              onClick={onViewNodeHistory}
              className="mb-2 inline-flex h-8 w-full items-center justify-center gap-2 rounded-[5px] bg-[var(--accent-commit)] px-3 text-[13px] font-medium text-[var(--on-accent)] hover:bg-[var(--commit-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] disabled:opacity-50"
            >
              <History aria-hidden="true" className="size-3.5" /> View node history
            </button>
          )}
          Historical snapshot · Read-only
        </footer>
      ) : (
        <footer className="grid shrink-0 grid-cols-[1fr_96px] gap-2 border-t border-[var(--stroke-divider)] bg-[var(--surface-card)] px-2 py-2">
          <button
            className="h-8 rounded-[5px] bg-[var(--accent-commit)] px-3 text-[13px] font-semibold leading-5 text-[var(--on-accent)] shadow-[var(--fx-shadow-sm)] transition-colors hover:bg-[var(--commit-hover)] disabled:cursor-not-allowed disabled:opacity-50"
            disabled={!row}
            onClick={onEdit}
            type="button"
          >
            Edit result
          </button>
          <button
            className="h-8 rounded-[5px] border border-[var(--stroke-default)] bg-[var(--surface-elevated)] px-3 text-[13px] font-semibold leading-5 text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-hover)]"
            type="button"
          >
            Comment
          </button>
        </footer>
      )}
    </form>
  );
}

function StateNodeDataCards({ row, rows }: { row: StateStructureRow; rows: StateStructureRow[] }) {
  const childCounts = new Map<string, number>();
  for (const item of rows) {
    if (item.parentPath && !item.removedFromParent) {
      childCounts.set(item.parentPath, (childCounts.get(item.parentPath) ?? 0) + 1);
    }
  }
  const fields = row.expandable
    ? rows.filter((item) => item.parentPath === row.id && !item.removedFromParent)
    : [row];
  const displayedFields = fields.length ? fields : [row];
  return (
    <section aria-label="Selected node data" className="mt-3 space-y-2">
      {displayedFields.map((field) => (
        <article
          key={field.id}
          aria-label={`Data ${field.path}`}
          className="min-w-0 rounded-[6px] border border-[var(--stroke-divider)] bg-[var(--surface-panel)] px-3 py-2.5"
        >
          <h3 className="break-words text-xs font-semibold text-[var(--text-secondary)]">
            {field.key}
          </h3>
          {row.expandable && field.parentPath !== row.id ? (
            <p className="mt-1 break-all font-mono text-[11px] text-[var(--text-tertiary)]">
              {field.path}
            </p>
          ) : null}
          <p
            className={cn(
              'mt-1.5 whitespace-pre-wrap break-words text-[13px] leading-5 text-[var(--text-primary)]',
              field.type !== 'string' && !field.expandable && 'font-mono',
              (field.value === 'empty' || field.expandable) && 'text-[var(--text-tertiary)]'
            )}
          >
            {field.expandable
              ? childCounts.get(field.id)
                ? `${childCounts.get(field.id)} ${field.type === 'array' ? 'item' : 'field'}${childCounts.get(field.id) === 1 ? '' : 's'}`
                : field.type === 'array'
                  ? 'Empty list'
                  : 'Empty object'
              : field.value}
          </p>
        </article>
      ))}
    </section>
  );
}

function StateChangeEditPanel({
  baseRevisionLabel,
  beforeValue,
  draftResult,
  draftSource,
  draftWhy,
  onCancel,
  onDraftResultChange,
  onDraftSourceChange,
  onDraftWhyChange,
  onSave,
  pathLabel,
  row,
}: {
  baseRevisionLabel: string;
  beforeValue: string;
  draftResult: string;
  draftSource: string;
  draftWhy: string;
  onCancel: () => void;
  onDraftResultChange: (value: string) => void;
  onDraftSourceChange: (value: string) => void;
  onDraftWhyChange: (value: string) => void;
  onSave: () => void;
  pathLabel: string;
  row: StateStructureRow | null;
}) {
  return (
    <form
      aria-label="State change provenance form"
      className="flex h-full min-h-0 min-w-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
    >
      <StateScrollArea className="min-h-0 flex-1 bg-[var(--surface-card)]" label="Edit result">
        <header className="flex min-h-[30px] items-center justify-between border-b border-[var(--stroke-divider)] px-3 py-2">
          <h2 className="text-sm font-semibold leading-5 text-[var(--text-primary)]">
            Edit result
          </h2>
          <button
            className="text-xs font-medium leading-4 text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
            onClick={onCancel}
            type="button"
          >
            Cancel
          </button>
        </header>
        {row ? (
          <div className="min-w-0 px-3 py-4">
            <p className="truncate font-mono text-xs leading-[18px] text-[var(--text-tertiary)]">
              {pathLabel}
            </p>
            <h3 className="mt-1 text-[16px] font-semibold leading-6 text-[var(--text-primary)]">
              Propose a new result
            </h3>
            <p className="mt-0.5 text-xs leading-[18px] text-[var(--text-tertiary)]">
              History is immutable. Saving adds a new attributed revision.
            </p>

            <div className="mt-4 grid gap-3">
              <StateEditField label="Before" meta="Recorded · locked">
                <output
                  aria-label="Before"
                  className="block min-h-9 rounded-[4px] bg-[var(--surface-app)] px-3 py-2 font-mono text-[13px] leading-5 text-[var(--text-primary)]"
                >
                  {beforeValue}
                </output>
              </StateEditField>

              <StateEditField label="Proposed result" meta="Required">
                <textarea
                  aria-label="Proposed result"
                  className="block min-h-[42px] w-full resize-none rounded-[5px] border border-[var(--accent-pending)] bg-[var(--surface-card)] px-3 py-2 font-mono text-[13px] leading-5 text-[var(--text-primary)] outline-none transition-[box-shadow,border-color] focus-visible:ring-2 focus-visible:ring-[var(--accent-pending)]/25"
                  onChange={(event) => onDraftResultChange(event.target.value)}
                  value={draftResult}
                />
              </StateEditField>

              <StateEditField label="Why is this result different?" meta="Required">
                <textarea
                  aria-label="Why is this result different?"
                  className="block min-h-[72px] w-full resize-none rounded-[5px] border border-[var(--stroke-default)] bg-[var(--surface-card)] px-3 py-2 text-[13px] leading-5 text-[var(--text-primary)] outline-none transition-[box-shadow,border-color] focus-visible:border-[var(--accent-pending)] focus-visible:ring-2 focus-visible:ring-[var(--accent-pending)]/20"
                  onChange={(event) => onDraftWhyChange(event.target.value)}
                  value={draftWhy}
                />
              </StateEditField>

              <StateEditField label="Source" meta="Linked">
                <input
                  aria-label="Source"
                  className="h-10 w-full rounded-[5px] border border-[var(--stroke-default)] bg-[var(--surface-card)] px-3 font-mono text-[13px] font-medium text-[var(--accent-commit)] outline-none transition-[box-shadow,border-color] focus-visible:border-[var(--accent-commit)] focus-visible:ring-2 focus-visible:ring-[var(--accent-commit)]/20"
                  onChange={(event) => onDraftSourceChange(event.target.value)}
                  value={draftSource}
                />
              </StateEditField>

              <p className="flex min-h-8 items-center gap-2 rounded-[5px] border border-[var(--accent-pending)]/35 bg-[var(--accent-pending-soft)] px-3 text-xs font-medium leading-[18px] text-[var(--accent-pending)]">
                <span className="size-1.5 shrink-0 rounded-full bg-[var(--accent-pending)]" />
                Schema checks run now; replay reruns after save.
              </p>

              <p className="text-xs leading-[18px] text-[var(--text-tertiary)]">
                Creates revision 2 from {baseRevisionLabel} · approval and merge remain at
                pull-request level.
              </p>
            </div>
          </div>
        ) : (
          <div className="p-4">
            <p className="rounded-[6px] border border-dashed border-[var(--stroke-divider)] bg-[var(--surface-app)] px-3 py-4 text-[12px] leading-5 text-[var(--text-secondary)]">
              No state point selected.
            </p>
          </div>
        )}
      </StateScrollArea>
      <footer className="grid shrink-0 grid-cols-[1fr_72px] gap-2 border-t border-[var(--stroke-divider)] bg-[var(--surface-card)] px-2 py-2">
        <button
          className="h-8 rounded-[5px] bg-[var(--accent-pending)] px-3 text-[13px] font-semibold leading-5 text-[var(--on-accent)] shadow-[var(--fx-shadow-sm)] transition-colors hover:bg-[color-mix(in_srgb,var(--accent-pending)_88%,black)]"
          type="submit"
        >
          Save revision
        </button>
        <button
          className="h-8 rounded-[5px] border border-[var(--stroke-default)] bg-[var(--surface-elevated)] px-3 text-[13px] font-semibold leading-5 text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-hover)]"
          onClick={onCancel}
          type="button"
        >
          Cancel
        </button>
      </footer>
    </form>
  );
}

function _StateInspectorBadge({ row }: { row: StateStructureRow }) {
  if (row.diff) {
    return (
      <span
        className={cn(
          'inline-flex h-6 max-w-full items-center gap-1.5 rounded-[5px] px-2 font-sans text-xs font-semibold leading-4',
          stateStructureDiffBadgeClass(row.diff.kind)
        )}
        title={row.diff.summary}
      >
        <span aria-hidden="true" className="font-[ui-monospace]">
          {stateStructureDiffSymbol(row.diff.kind)}
        </span>
        <span className="truncate">{stateInspectorCompactOperationLabel(row)}</span>
      </span>
    );
  }

  const warning = row.status === 'missing';
  return (
    <span
      className={cn(
        'inline-flex h-6 max-w-full items-center rounded-[5px] px-2 font-sans text-xs font-semibold leading-4',
        warning
          ? 'bg-[var(--status-warning-muted)] text-[var(--status-warning)]'
          : 'bg-[var(--surface-app)] text-[var(--text-secondary)]'
      )}
      title={row.statusLabel}
    >
      <span className="truncate">{row.statusLabel}</span>
    </span>
  );
}

type StateInspectorTone =
  | 'added'
  | 'branch'
  | 'commit'
  | 'modified'
  | 'neutral'
  | 'removed'
  | 'source'
  | 'success'
  | 'warning';

interface StateInspectorValidationIssue {
  code?: string;
  label?: string;
  message?: string;
  path?: string | null;
}

interface StateInspectorCheck {
  detail: string;
  id: string;
  label: string;
  passed: boolean;
}

function StateInspectorInlineChange({
  beforeValue,
  resultValue,
  tone,
}: {
  beforeValue: string;
  resultValue: string;
  tone: StateInspectorTone;
}) {
  return (
    <div className="mt-3 min-w-0" data-testid="state-value-change">
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5 px-2">
        <span className="text-[10px] font-semibold uppercase leading-3 text-[var(--text-tertiary)]">
          Before
        </span>
        <span aria-hidden="true" className="w-4" />
        <span className="text-[10px] font-semibold uppercase leading-3 text-[var(--text-tertiary)]">
          Result
        </span>
      </div>
      <div
        className="mt-1 grid h-9 min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5 overflow-hidden rounded-[8px] border border-[var(--stroke-default)] bg-[var(--panel)] px-2 py-1 shadow-[var(--fx-shadow-sm)]"
        data-testid="state-value-frame"
      >
        <StateInspectorInlineValueCard
          label="Before"
          value={beforeValue}
          valueClassName="text-[var(--diff-removed-text)]"
        />
        <span
          aria-hidden="true"
          className="flex h-7 items-center font-mono text-xs leading-5 text-[var(--text-tertiary)]"
        >
          -&gt;
        </span>
        <StateInspectorInlineValueCard
          label="Result"
          value={resultValue}
          valueClassName={stateInspectorResultTextToneClass(tone)}
        />
      </div>
    </div>
  );
}

function StateInspectorInlineValueCard({
  label,
  value,
  valueClassName,
}: {
  label: string;
  value: string;
  valueClassName: string;
}) {
  return (
    <Tooltip delayDuration={120}>
      <TooltipTrigger asChild>
        <button
          aria-label={`${label} full value: ${value}`}
          className="block h-7 w-full min-w-0 overflow-hidden rounded-[6px] px-1.5 text-left transition-[background-color,color] hover:bg-[var(--surface-elevated)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-commit)]/10"
          data-testid={`state-${label.toLowerCase()}-value`}
          title={value}
          type="button"
        >
          <span
            className={cn(
              'block max-w-full truncate font-mono text-[13px] font-semibold leading-7',
              valueClassName
            )}
          >
            {value}
          </span>
        </button>
      </TooltipTrigger>
      <TooltipContent
        align="start"
        className="!w-[380px] !max-w-[calc(100vw-32px)] !rounded-[10px] !border !border-[var(--stroke-default)] !bg-[var(--surface-elevated)] !p-0 !text-[var(--text-primary)] !shadow-[var(--fx-shadow-lg)] [&>svg]:!bg-[var(--surface-elevated)] [&>svg]:!fill-[var(--surface-elevated)]"
        side="bottom"
        sideOffset={8}
      >
        <div className="p-3">
          <span className="block font-sans text-[10px] font-semibold uppercase leading-3 text-[var(--text-tertiary)]">
            {label} full value
          </span>
          <pre
            className={cn(
              'mt-2 max-h-44 overflow-auto whitespace-pre-wrap break-words font-mono text-xs leading-[18px]',
              valueClassName
            )}
          >
            {value}
          </pre>
        </div>
      </TooltipContent>
    </Tooltip>
  );
}

function StateReviewTimelineItem({
  children,
  icon: Icon,
  title,
}: {
  children: ReactNode;
  icon: LucideIcon;
  title: string;
}) {
  return (
    <section className="relative grid grid-cols-[36px_minmax(0,1fr)] gap-5">
      <div className="relative z-10 flex justify-center pt-0.5">
        <span className="flex size-8 items-center justify-center rounded-[5px] border border-[color-mix(in_srgb,var(--accent-commit)_18%,var(--stroke-divider))] bg-[color-mix(in_srgb,var(--accent-commit)_10%,var(--surface-card))] text-[var(--accent-commit)]">
          <Icon aria-hidden="true" className="size-[15px] shrink-0" strokeWidth={2.2} />
        </span>
      </div>
      <div className="min-w-0 border-b border-[var(--stroke-divider)] pb-7 pt-2.5">
        <h3 className="mb-2.5 text-xs font-semibold uppercase leading-4 text-[var(--text-secondary)]">
          {title}
        </h3>
        {children}
      </div>
    </section>
  );
}

function StateTechnicalDetails({
  headCommit,
  id,
  row,
  schemaName,
  sourceLabel,
  readOnly = false,
}: {
  headCommit: ApiCommit;
  id?: string;
  row: StateStructureRow;
  schemaName: string;
  sourceLabel: string;
  readOnly?: boolean;
}) {
  const details = [
    { label: 'State path', value: stateInspectorPathLabel(row) },
    { label: 'Type', value: row.type },
    { label: 'Effect', value: stateInspectorOperationPreview(row) },
    {
      label: 'Replay',
      value: readOnly ? 'Not loaded for this revision' : stateInspectorReplayLabel(headCommit),
    },
    { label: 'Schema', value: schemaName },
    { label: 'Commit', value: shortHash(headCommit.hash) },
    { label: 'Source', value: sourceLabel || 'No source material linked' },
  ];

  return (
    <div className="bg-[var(--surface-app)] px-3 pb-3 pt-1.5" id={id}>
      <dl className="grid gap-1.5">
        {details.map((detail) => (
          <div
            className="grid min-h-6 grid-cols-[74px_minmax(0,1fr)] items-start gap-2"
            key={detail.label}
          >
            <dt className="pt-1 text-xs font-medium leading-4 text-[var(--text-tertiary)]">
              {detail.label}
            </dt>
            <dd
              className="min-w-0 truncate rounded-[4px] bg-[var(--surface-card)] px-2 py-1 font-mono text-xs leading-[18px] text-[var(--text-secondary)]"
              title={detail.value}
            >
              {detail.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function StateEditField({
  children,
  label,
  meta,
}: {
  children: ReactNode;
  label: string;
  meta: string;
}) {
  return (
    <div className="block min-w-0">
      <span className="mb-1.5 flex min-h-4 items-center justify-between gap-2 text-xs font-medium leading-4 text-[var(--text-tertiary)]">
        <span>{label}</span>
        <span className="font-medium normal-case tracking-[0] text-[var(--text-quaternary)]">
          {meta}
        </span>
      </span>
      {children}
    </div>
  );
}

function stateInspectorCurrentValue(row: StateStructureRow): string {
  if (row.value && row.value !== '-') return row.value;
  return `${row.type} node`;
}

function stateInspectorBeforeValue(row: StateStructureRow): string {
  if (!row.diff?.exact) return stateInspectorCurrentValue(row);
  if (row.diff.kind === 'added') return 'No parent value';
  return row.diff.beforeValue || 'No parent value';
}

function stateInspectorResultValue(row: StateStructureRow): string {
  if (!row.diff?.exact) return stateInspectorCurrentValue(row);
  if (row.diff.kind === 'removed') return 'No value recorded';
  return row.diff.afterValue || stateInspectorCurrentValue(row);
}

function stateInspectorReplayLabel(headCommit: ApiCommit): string {
  const parentHash = headCommit.parents[0];
  return parentHash
    ? `Base ${shortHash(parentHash)} -> HEAD ${shortHash(headCommit.hash)}`
    : `Genesis -> HEAD ${shortHash(headCommit.hash)}`;
}

function stateInspectorWhyText(row: StateStructureRow, changeReason: string): string {
  if (row.diff?.exact) return row.diff.reason || row.diff.summary;
  if (row.diff) return row.diff.summary;
  if (row.status === 'missing') return row.statusLabel;
  if (row.status !== 'unchanged') return changeReason || row.statusLabel;
  return 'No direct change recorded for this node.';
}

function stateInspectorSourceLabel(row: StateStructureRow | null, headCommit: ApiCommit): string {
  const changeSource = row?.diff?.evidenceSource?.trim();
  if (changeSource) return changeSource;

  const sources = headCommit.sources ?? [];
  return sources
    .map((source) => source.title?.trim() || source.id || source.type)
    .filter(Boolean)
    .slice(0, 2)
    .join(', ');
}

function stateInspectorSourceHref(
  row: StateStructureRow,
  headCommit: ApiCommit,
  branch: string
): string | null {
  const sources = headCommit.sources ?? [];
  const evidenceSource = row.diff?.evidenceSource?.trim();
  const conversationSource =
    sources.find(
      (source) =>
        source.type === 'conversation' &&
        (source.id === evidenceSource || source.title?.trim() === evidenceSource)
    ) ?? sources.find((source) => source.type === 'conversation');

  if (!conversationSource?.id) return null;

  return repositoryConversationSourceHref({
    branch,
    commitId: headCommit.hash,
    conversationId: conversationSource.id,
    projectId: headCommit.project_id,
  });
}

function stateInspectorChecks(
  row: StateStructureRow,
  headCommit: ApiCommit,
  schemaName: string,
  validationIssues: StateInspectorValidationIssue[],
  validationReady: boolean
): StateInspectorCheck[] {
  const schemaIssue = stateInspectorValidationIssueForRow(row, validationIssues);
  const replayPassed = Boolean(headCommit.hash);
  const schemaPassed = validationReady || (!schemaIssue && row.status !== 'missing');

  return [
    {
      detail: replayPassed
        ? stateInspectorReplayLabel(headCommit)
        : 'No HEAD commit is available for deterministic replay.',
      id: 'replay',
      label: replayPassed ? 'Replay matched' : 'Replay unavailable',
      passed: replayPassed,
    },
    {
      detail: schemaPassed
        ? `${schemaName} accepts this state path.`
        : stateInspectorSchemaIssueDetail(row, schemaIssue),
      id: 'schema',
      label: schemaPassed ? 'Schema valid' : 'Schema needs review',
      passed: schemaPassed,
    },
  ];
}

function stateInspectorValidationIssueForRow(
  row: StateStructureRow,
  validationIssues: StateInspectorValidationIssue[]
): StateInspectorValidationIssue | null {
  const rowPath = normalizeStateInspectorPath(row.path);
  if (!rowPath) return null;
  return (
    validationIssues.find((issue) => {
      const issuePath = normalizeStateInspectorPath(issue.path);
      if (!issuePath) return false;
      return (
        issuePath === rowPath ||
        issuePath.endsWith(`/${rowPath}`) ||
        rowPath.endsWith(`/${issuePath}`)
      );
    }) ?? null
  );
}

function stateInspectorSchemaIssueDetail(
  row: StateStructureRow,
  issue: StateInspectorValidationIssue | null
): string {
  if (!issue) return row.statusLabel || 'Schema did not accept this state path.';
  const label = issue.label?.trim() || issue.code?.trim() || 'Schema issue';
  const message = issue.message?.trim() || issue.path?.trim() || row.statusLabel;
  return `${label}: ${message}`;
}

function normalizeStateInspectorPath(path: string | null | undefined): string {
  return (path ?? '')
    .split(/[./]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .join('/');
}

function stateInspectorDomToken(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'row';
}

function stateInspectorDiffTone(kind: StructuredDiffKind | undefined): StateInspectorTone {
  if (kind === 'added') return 'added';
  if (kind === 'removed') return 'removed';
  if (kind === 'modified') return 'modified';
  return 'neutral';
}

function stateInspectorKindLabel(row: StateStructureRow): string {
  if (row.diff?.kind === 'added') return 'Added';
  if (row.diff?.kind === 'removed') return 'Removed';
  if (row.diff?.kind === 'modified') return 'Modified';
  if (row.status === 'missing') return 'Missing';
  return row.statusLabel;
}

function stateInspectorOperationPreview(row: StateStructureRow): string {
  if (row.diff) {
    return `${stateStructureDiffOperationLabel(row.diff, row.sourceOp)}: ${row.path}`;
  }
  if (row.sourceOp && row.sourceOp !== '-') return `${row.sourceOp}: ${row.path}`;
  return `state: ${row.path}`;
}

function stateInspectorSourcePreview(row: StateStructureRow): string {
  if (!row.diff?.exact) return stateInspectorOperationPreview(row);
  if (row.diff.kind === 'removed') return `remove ${row.key}`;
  if (row.diff.kind === 'added') return `${row.key} = ${row.diff.afterValue}`;
  return `${row.key} = ${row.diff.afterValue || stateInspectorCurrentValue(row)}`;
}

function stateInspectorCompactOperationLabel(row: StateStructureRow): string {
  const operation = row.diff
    ? stateStructureDiffOperationLabel(row.diff, row.sourceOp)
    : row.sourceOp;
  return operation.replace(/^\d+\s+/, '') || stateInspectorKindLabel(row);
}

function stateInspectorPathLabel(row: StateStructureRow): string {
  return row.path.split('/').filter(Boolean).join(' / ') || row.key;
}

function stateInspectorTextToneClass(tone: StateInspectorTone): string {
  if (tone === 'added') return 'text-[var(--diff-added-text)]';
  if (tone === 'removed') return 'text-[var(--diff-removed-text)]';
  if (tone === 'modified') return 'text-[var(--diff-modified-text)]';
  if (tone === 'source') return 'text-[var(--source)]';
  if (tone === 'branch') return 'text-[var(--accent-branch)]';
  if (tone === 'success') return 'text-[var(--status-success)]';
  if (tone === 'warning') return 'text-[var(--status-warning)]';
  return 'text-[var(--text-secondary)]';
}

function stateInspectorResultTextToneClass(tone: StateInspectorTone): string {
  if (tone === 'removed') return 'text-[var(--text-tertiary)]';
  if (tone === 'neutral') return 'text-[var(--text-primary)]';
  return 'text-[var(--diff-added-text)]';
}

function selectVisibleBranchHead(commits: ApiCommit[]): ApiCommit | null {
  if (commits.length === 0) return null;
  const parentHashes = new Set(commits.flatMap((commit) => commit.parents));
  const tips = commits.filter((commit) => !parentHashes.has(commit.hash));
  return [...(tips.length > 0 ? tips : commits)].sort(
    (a, b) =>
      Date.parse(b.committed_at) - Date.parse(a.committed_at) || b.hash.localeCompare(a.hash)
  )[0]!;
}

function mergeBranchNames(names: string[]): string[] {
  return Array.from(new Set(names.filter(Boolean))).sort((a, b) => {
    if (a === 'main') return -1;
    if (b === 'main') return 1;
    return a.localeCompare(b);
  });
}

function findCommittedWorkspaceForCommit(
  workspaces: WorkspaceCandidate[],
  commit: ApiCommit | null
): WorkspaceCandidate | null {
  if (!commit) return null;
  return (
    workspaces.find(
      (workspace) => workspace.status === 'committed' && workspace.lastCommitHash === commit.hash
    ) ?? null
  );
}

function findSchemaCompositionWorkspaceForCommit(
  workspaces: WorkspaceCandidate[],
  commit: ApiCommit | null,
  committedWorkspace: WorkspaceCandidate | null
): WorkspaceCandidate | null {
  if (!commit) return null;
  if (committedWorkspace?.schemaComposition) return committedWorkspace;

  return (
    workspaces
      .filter(
        (workspace) =>
          Boolean(workspace.schemaComposition) &&
          workspace.baseCommitHash === commit.hash &&
          workspace.targetBranch === commit.branch
      )
      .sort(
        (left, right) =>
          Date.parse(right.updatedAt) - Date.parse(left.updatedAt) ||
          right.id.localeCompare(left.id)
      )[0] ?? null
  );
}

function workspaceValidationGaps(workspace: WorkspaceCandidate | null): StateValidationGapLike[] {
  return workspace?.schemaReview.gaps.map((path) => ({ path })) ?? [];
}

function joinWarnings(...warnings: Array<string | null | undefined>): string | null {
  const message = warnings.filter(Boolean).join(' ');
  return message || null;
}

function buildStateStructureRows(
  rows: StatePointRow[],
  diffChanges: StructuredDiffChange[] = []
): StateStructureRow[] {
  const rootPaths = new Set(rows.filter((row) => row.depth === 0).map((row) => row.path));
  const mustRowsByParent = new Map<string, StatePointRow[]>();

  for (const row of rows) {
    const parentPath = parentStatePath(row.path);
    if (
      parentPath &&
      rootPaths.has(parentPath) &&
      row.depth === 1 &&
      row.type === 'boolean' &&
      isMustConditionKey(row.key)
    ) {
      const siblings = mustRowsByParent.get(parentPath) ?? [];
      siblings.push(row);
      mustRowsByParent.set(parentPath, siblings);
    }
  }

  const groupByChildId = new Map<string, StatePointRow[]>();
  for (const siblings of mustRowsByParent.values()) {
    if (siblings.length < 2) continue;
    for (const row of siblings) groupByChildId.set(row.id, siblings);
  }

  const structuredRows: StateStructureRow[] = [];
  for (const row of rows) {
    const mustSiblings = groupByChildId.get(row.id);
    if (!mustSiblings) {
      structuredRows.push({ ...row, parentPath: parentStatePath(row.path) });
      continue;
    }
    if (mustSiblings[0]?.id !== row.id) continue;

    const parentPath = parentStatePath(row.path);
    if (!parentPath) continue;
    const groupId = `${parentPath}/$must_conditions`;
    const groupStatus = aggregateStatePointStatus(mustSiblings);
    structuredRows.push({
      childCount: mustSiblings.length,
      collapseByDefault: true,
      depth: row.depth,
      expandable: true,
      id: groupId,
      issueCount: mustSiblings.reduce((total, child) => total + child.issueCount, 0),
      key: 'Must conditions',
      parentPath,
      path: groupId,
      sourceOp: aggregateStatePointSource(mustSiblings),
      status: groupStatus.status,
      statusLabel: groupStatus.label,
      type: `${String(mustSiblings.length)} × bool`,
      value: summarizeMustConditions(mustSiblings),
      virtualGroup: true,
    });
    structuredRows.push(
      ...mustSiblings.map((child) => ({
        ...child,
        depth: row.depth + 1,
        parentPath: groupId,
      }))
    );
  }

  const collapsedRows = collapseCollectionContainers(collapseDenseBooleanGroups(structuredRows));
  const rowsWithRemovedDiffs = insertRemovedDiffRows(collapsedRows, diffChanges);
  return annotateStateStructureRowsWithDiff(rowsWithRemovedDiffs, diffChanges);
}

function insertRemovedDiffRows(
  rows: StateStructureRow[],
  diffChanges: StructuredDiffChange[]
): StateStructureRow[] {
  const normalizedChanges = normalizeStructuredDiffChanges(diffChanges);
  const existingIds = new Set(rows.map((row) => row.id));
  const rowByPath = new Map(rows.map((row) => [row.path, row]));
  const removedRowsByParent = new Map<string | null, StateStructureRow[]>();

  normalizedChanges.forEach((change, index) => {
    if (change.kind !== 'removed' || rowByPath.has(change.path)) return;
    const parentPath = nearestExistingParentPath(change.path, rowByPath);
    const parentRow = parentPath ? rowByPath.get(parentPath) : undefined;
    const key = change.path.split('/').filter(Boolean).at(-1) ?? change.path;
    const removedRow: StateStructureRow = {
      depth: parentRow ? parentRow.depth + 1 : 0,
      expandable: false,
      id: `removed:${change.path}:${String(index)}`,
      issueCount: 0,
      key,
      parentPath,
      path: change.path,
      removedFromParent: true,
      sourceOp: change.op,
      status: 'changed',
      statusLabel: 'removed',
      type: 'removed',
      value: change.beforeValue,
      diff: stateStructureDiffMeta(change, true),
    };
    if (existingIds.has(removedRow.id)) return;
    existingIds.add(removedRow.id);
    const siblings = removedRowsByParent.get(parentPath) ?? [];
    siblings.push(removedRow);
    removedRowsByParent.set(parentPath, siblings);
  });

  if (removedRowsByParent.size === 0) return rows;

  const result: StateStructureRow[] = [];
  for (const row of rows) {
    result.push(row);
    const removedChildren = removedRowsByParent.get(row.path);
    if (removedChildren) result.push(...removedChildren);
  }

  const detachedRemovedRows = removedRowsByParent.get(null);
  if (detachedRemovedRows) result.push(...detachedRemovedRows);
  return result;
}

function annotateStateStructureRowsWithDiff(
  rows: StateStructureRow[],
  diffChanges: StructuredDiffChange[]
): StateStructureRow[] {
  const normalizedChanges = normalizeStructuredDiffChanges(diffChanges);
  if (normalizedChanges.length === 0) return rows;

  const exactChangeByPath = new Map<string, NormalizedStructuredDiffChange>();
  for (const change of normalizedChanges) {
    if (!exactChangeByPath.has(change.path)) exactChangeByPath.set(change.path, change);
  }

  return rows.map((row) => {
    const exactChange = row.diff
      ? null
      : (exactChangeByPath.get(row.path) ?? findArrayAppendDiffForRow(row, normalizedChanges));
    if (exactChange) return { ...row, diff: stateStructureDiffMeta(exactChange, true) };
    if (row.diff) return row;

    const childChanges = normalizedChanges.filter((change) =>
      change.path.startsWith(`${row.path}/`)
    );
    if (childChanges.length === 0) return row;
    return { ...row, diff: aggregateStateStructureDiffMeta(childChanges) };
  });
}

function normalizeStructuredDiffChanges(
  diffChanges: StructuredDiffChange[]
): NormalizedStructuredDiffChange[] {
  return diffChanges.map((change) => ({
    ...change,
    path: normalizeStateStructurePath(change.path),
  }));
}

function stateStructureDiffMeta(
  change: NormalizedStructuredDiffChange,
  exact: boolean
): StateStructureDiffMeta {
  return {
    afterValue: change.afterValue,
    beforeValue: change.beforeValue,
    count: 1,
    evidence: change.evidence,
    evidenceSource: change.evidenceSource,
    exact,
    kind: change.kind,
    op: change.op,
    reason: change.reason,
    summary: change.summary,
  };
}

function aggregateStateStructureDiffMeta(
  changes: NormalizedStructuredDiffChange[]
): StateStructureDiffMeta {
  const kind = aggregateStructuredDiffKind(changes);
  const evidenceSource = aggregateSingleValue(changes.map((change) => change.evidenceSource));
  return {
    afterValue: '',
    beforeValue: '',
    count: changes.length,
    evidence: aggregateSingleValue(changes.map((change) => change.evidence)),
    evidenceSource,
    exact: false,
    kind,
    op: '',
    reason: '',
    summary: `${String(changes.length)} changed path${changes.length === 1 ? '' : 's'}`,
  };
}

function aggregateStructuredDiffKind(
  changes: NormalizedStructuredDiffChange[]
): StructuredDiffKind {
  const kinds = new Set(changes.map((change) => change.kind));
  if (kinds.size === 1) return changes[0]?.kind ?? 'modified';
  return 'modified';
}

function findArrayAppendDiffForRow(
  row: StateStructureRow,
  changes: NormalizedStructuredDiffChange[]
): NormalizedStructuredDiffChange | undefined {
  return changes.find((change) => {
    if (change.kind !== 'added' || !change.path.endsWith('/-')) return false;
    const parentPath = change.path.slice(0, -2);
    return row.parentPath === parentPath && row.value === change.afterValue;
  });
}

function nearestExistingParentPath(
  path: string,
  rowByPath: Map<string, StateStructureRow>
): string | null {
  let parentPath = parentStatePath(path);
  while (parentPath) {
    if (rowByPath.has(parentPath)) return parentPath;
    parentPath = parentStatePath(parentPath);
  }
  return null;
}

function normalizeStateStructurePath(path: string): string {
  return path
    .trim()
    .replace(/^\/+/, '')
    .replace(/\.+/g, '/')
    .replace(/\/{2,}/g, '/')
    .replace(/\/$/, '');
}

function collapseCollectionContainers(rows: StateStructureRow[]): StateStructureRow[] {
  const childrenByParent = new Map<string, StateStructureRow[]>();
  for (const row of rows) {
    if (!row.parentPath) continue;
    const children = childrenByParent.get(row.parentPath) ?? [];
    children.push(row);
    childrenByParent.set(row.parentPath, children);
  }

  return rows.map((row) => {
    if (!row.expandable || row.type !== 'object' || row.depth < 2) return row;
    const children = childrenByParent.get(row.id) ?? [];
    return children.some((child) => child.type === 'array')
      ? { ...row, collapseByDefault: true }
      : row;
  });
}

function collapseDenseBooleanGroups(rows: StateStructureRow[]): StateStructureRow[] {
  const childrenByParent = new Map<string, StateStructureRow[]>();
  for (const row of rows) {
    if (!row.parentPath) continue;
    const children = childrenByParent.get(row.parentPath) ?? [];
    children.push(row);
    childrenByParent.set(row.parentPath, children);
  }

  return rows.map((row) => {
    if (!row.expandable || row.type !== 'object') return row;
    const children = childrenByParent.get(row.id) ?? [];
    const booleanChildren = children.filter((child) => child.type === 'boolean');
    const booleanHeavy = booleanChildren.length * 3 >= children.length * 2;
    if (booleanChildren.length < 4 || !booleanHeavy) return row;

    const groupStatus = aggregateStatePointStatus([row, ...children]);
    return {
      ...row,
      childCount: children.length,
      collapseByDefault: true,
      issueCount: children.reduce((total, child) => total + child.issueCount, row.issueCount),
      sourceOp: aggregateStatePointSource([row, ...children]),
      status: groupStatus.status,
      statusLabel: groupStatus.label,
      value: summarizeBooleanGroup(children, booleanChildren),
    };
  });
}

function summarizeBooleanGroup(
  children: StateStructureRow[],
  booleanChildren: StateStructureRow[]
): string {
  const enabledCount = booleanChildren.filter(
    (child) => child.value.trim().toLowerCase() === 'true'
  ).length;
  if (children.length === booleanChildren.length) {
    return enabledCount === booleanChildren.length
      ? `${String(booleanChildren.length)} rules · all enabled`
      : `${String(booleanChildren.length)} rules · ${String(enabledCount)} enabled`;
  }
  return `${String(children.length)} fields · ${String(enabledCount)}/${String(booleanChildren.length)} rules enabled`;
}

function parentStatePath(path: string): string | null {
  const separatorIndex = path.lastIndexOf('/');
  return separatorIndex < 0 ? null : path.slice(0, separatorIndex);
}

function isMustConditionKey(key: string): boolean {
  return (
    key.includes('_must_') ||
    key.startsWith('must_') ||
    key.startsWith('cases_not_resolvable_automatically_need_')
  );
}

function summarizeMustConditions(rows: StatePointRow[]): string {
  const labels = rows.map((row) => conciseMustConditionLabel(row.key));
  const visibleLabels = labels.slice(0, 5);
  const remaining = labels.length - visibleLabels.length;
  return `${visibleLabels.join(' · ')}${remaining > 0 ? ` · +${String(remaining)}` : ''}`;
}

function conciseMustConditionLabel(key: string): string {
  const prefixes = [
    'for_every_relevant_case_must_define_',
    'cases_not_resolvable_automatically_need_',
    'must_define_',
    'must_',
  ];
  const prefix = prefixes.find((candidate) => key.startsWith(candidate));
  const text = (prefix ? key.slice(prefix.length) : key).replaceAll('_', ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function aggregateStatePointStatus(rows: StatePointRow[]): {
  label: string;
  status: StatePointRow['status'];
} {
  const first = rows[0];
  if (!first) return { label: 'unchanged', status: 'unchanged' };
  if (rows.every((row) => row.status === first.status && row.statusLabel === first.statusLabel)) {
    return { label: first.statusLabel, status: first.status };
  }
  if (rows.some((row) => row.status === 'missing')) return { label: 'missing', status: 'missing' };
  const changedCount = rows.filter((row) => row.status !== 'unchanged').length;
  return { label: `${String(changedCount)} changes`, status: 'changed' };
}

function aggregateStatePointSource(rows: StatePointRow[]): string {
  const sources = Array.from(
    new Set(rows.map((row) => row.sourceOp).filter((value) => value !== '-'))
  );
  return sources.length === 1 ? sources[0]! : '-';
}

function aggregateSingleValue(values: Array<string | undefined>): string | undefined {
  const unique = Array.from(new Set(values.map((value) => value?.trim()).filter(Boolean)));
  return unique.length === 1 ? unique[0] : undefined;
}

function stateReadinessLabel(validationReady: boolean): string {
  return validationReady ? 'Validated at HEAD' : 'Validation pending';
}

export function inferSchemaName(commit: ApiCommit | null): string {
  const provenanceSchema = commit?.provenance?.schema_ref?.name;
  if (provenanceSchema) return provenanceSchema;

  const rootKeys = new Set(commit?.content.trees?.map((tree) => tree.key) ?? []);
  if (
    rootKeys.has('prompt') ||
    ['manifest', 'contract', 'variables', 'messages', 'runtime', 'output'].every((key) =>
      rootKeys.has(key)
    )
  ) {
    return 't3x/prompt';
  }
  if (
    rootKeys.has('skill') ||
    ['manifest', 'activation', 'contract', 'instructions'].every((key) => rootKeys.has(key))
  ) {
    return 't3x/skill';
  }
  return rootKeys.has('prd') ? 't3x/prd' : 't3x/state';
}

function formatError(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}
