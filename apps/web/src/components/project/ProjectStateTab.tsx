'use client';

import type { WorkspaceAuthoringView } from '@t3x-dev/api-client';
import {
  ArrowLeft,
  ChevronDown,
  Ellipsis,
  FileText,
  FolderOpen,
  GitCommit,
  ListTree,
} from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  type ComponentProps,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { toast } from 'sonner';
import { StateNodeHistoryPanel } from '@/components/history/StateNodeHistoryPanel';
import { T3XHome } from '@/components/layout/T3XMark';
import { AddFiles, type IncomingFiles } from '@/components/project/AddFiles';
import filesStyles from '@/components/project/AddFiles.module.css';
import { EditValue } from '@/components/project/EditValue';
import { EditSession, type OpenDraftProps } from '@/components/project/OpenDraft';
import { type PlaceAction, PlaceButtons, PlaceFile } from '@/components/project/PlaceFile';
import {
  RepositoryAddressContext,
  useRepositoryViewData,
} from '@/components/project/RepositoryRouteContext';
import { StateCodeView } from '@/components/project/StateCodeView';
import { StateDraft } from '@/components/project/StateDraft';
import { StateEditBar, type Unsaved } from '@/components/project/StateEditBar';
import { StateOverviewView } from '@/components/project/StateOverviewView';
import { StatePrdReader } from '@/components/project/StatePrdReader';
import { StatePromptReader } from '@/components/project/StatePromptReader';
import { StateSkillReader } from '@/components/project/StateSkillReader';
import { StateValueStory } from '@/components/project/StateValueStory';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs } from '@/components/ui/tabs';
import { getProjectWorkspaceStarterCandidate } from '@/data/workspaceCandidates';
import {
  buildStructuredStateDiff,
  type StructuredDiffChange,
  type StructuredDiffKind,
} from '@/domain/diff/structuredStateDiff';
import { commitActor, shortHash } from '@/domain/format/formatters';
import { valueText } from '@/domain/format/valueText';
import { commitActorIds } from '@/domain/history/historySearch';
import { lastingPlace, newIssueHref } from '@/domain/project/issues';
import {
  commitStructureHref,
  historyCommitHref,
  permanentFileHref,
  stateVersionHref,
} from '@/domain/project/objectLocation';
import { type PlannedEdit, planEdit, plannedEdit } from '@/domain/project/plannedEdit';
import {
  getCanonicalRepositoryPath,
  getProjectIdHistoryPath,
  getProjectIdRepoPath,
  repositoryAgentAccessHref,
  repositoryBranch,
  repositoryBranchHref,
} from '@/domain/project/repoPath';
import {
  buildStateDirectory,
  buildStateFiles,
  findStateFiles,
  flattenStateDirectory,
  indexStateParents,
  indexWrittenStatePaths,
  isConfigFileName,
  type StateFileMatch,
} from '@/domain/project/stateDirectory';
import {
  buildStoredStateRows,
  filterCollapsedStateRows,
  filterStateStructureRows,
  isStateStructureRowExpanded,
  stateValueType,
} from '@/domain/project/stateFieldTable';
import { stateAddress } from '@/domain/project/stateNodeHistory';
import {
  buildCanonicalStateYaml,
  indexStatePointValues,
  isBasicState,
  resolveStateReaderKind,
  type StateOperationEntry,
  type StatePointRow,
  type StateValidationGapLike,
  selectPrdRenderModel,
  selectPromptRenderModel,
  selectSkillRenderModel,
  stateYaml,
  workspaceDraftOperationsToStateOperations,
} from '@/domain/project/stateViewModel';
import { draftReviewHref, stateWorkspaceHref } from '@/domain/project/workspaceEntry';
import type { YSchemaValidationSummary } from '@/domain/project/yschemaValidation';
import { commitSchemaHref, fieldAtBinding } from '@/domain/schemas/schemaReading';
import { composeValuesEqual } from '@/domain/workspaces/composeObjectChanges';
import { draftMoves } from '@/domain/workspaces/draftMoves';
import {
  addedInDraft,
  type Drafted,
  followDraft,
  holdsFiles,
  indexDraft,
  isEditable,
  placeActions,
} from '@/domain/workspaces/draftNodes';
import { branchDraft, withoutOthersDrafts } from '@/domain/workspaces/navigation';
import { readProjectFiles } from '@/domain/workspaces/projectFiles';
import { hasAuthoring } from '@/domain/workspaces/selectors';
import { getWorkspaceYOpsRootKey } from '@/domain/workspaces/yopsPaths';
import { useActorName } from '@/hooks/accounts/useActorLabel';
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
import { useCompactViewport } from '@/hooks/shared/useChatCompactViewport';
import { useFileDrop } from '@/hooks/shared/useFileDrop';
import { useSessionUserId } from '@/hooks/shared/useSession';
import { useStateViewPreference } from '@/hooks/shared/useStateViewPreference';
import { useCommitTransitionView } from '@/hooks/workspaces/useCommitTransitionView';
import type { DraftSession } from '@/hooks/workspaces/useDraftSession';
import { useStateDraft } from '@/hooks/workspaces/useStateDraft';
import type { ApiCommit, Project } from '@/types/api';
import type { WorkspaceCandidate } from '@/types/workspaces';
import { cn } from '@/utils/cn';
import { buildReturnTo, safeInternalReturnTo } from '@/utils/navigationReturn';
import { markNavigationTiming } from '@/utils/navigationTiming';
import { BranchLoadError } from './BranchLoadError';
import { StartRow } from './RepositoryStart';
import { StateArtifactDialog } from './StateArtifactDialog';
import { StateBranchLine } from './StateBranchLine';
import { StateEmptyContent } from './StateEmptyContent';
import { StateFieldDetails } from './StateFieldDetails';
import { StateFieldSearch, StateFieldTable } from './StateFieldTable';
import inspectionStyles from './StateInspection.module.css';
import lineStyles from './StateLine.module.css';
import { StateOriginalLine } from './StateOriginalLine';
import { StatePageFrame } from './StatePageFrame';
import frameStyles from './StatePageFrame.module.css';
import { StatePageToolbar } from './StatePageToolbar';

export type ProjectStateView = 'overview' | 'structure' | 'code';
type BranchFocus = string;

interface ProjectStateTabProps {
  commitAddress?: { id: string; number: string };
  repositoryPath?: string;
  repositoryProfile?: import('@t3x-dev/api-client').RepositoryProfile;
  canEditRepository?: boolean;
  canManageAgentAccess?: boolean;
  startedFrom?: Project['started_from'];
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

const EMPTY_BRANCH_HEADS: Readonly<Record<string, string | null>> = {};
function parseStateView(value: string | null, fallback: ProjectStateView): ProjectStateView {
  if (value === 'render') return 'overview';
  if (value === 'points' || value === 'data') return 'structure';
  return value === 'overview' || value === 'structure' || value === 'code' ? value : fallback;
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
  startedFrom,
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
  const openingView = searchParams.has('field') ? 'structure' : preferredView;
  const routeView = parseStateView(searchParams.get('view'), initialView ?? openingView);
  const [activeView, setActiveView] = useState<ProjectStateView>(routeView);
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
  const userId = useSessionUserId();
  const {
    branchHeads = EMPTY_BRANCH_HEADS,
    branchInfo,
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
  }, [routeView]);

  const updateActiveView = useCallback(
    (view: ProjectStateView, field?: string) => {
      ++branchCreationScope.request;
      // A directory link must mount Structure with its field, before the
      // default selection can briefly show a different value.
      if (!field) setActiveView(view);
      const params = new URLSearchParams(routeQueryRef.current);
      params.set('view', view);
      if (field) params.set('field', field);
      if (view === 'overview') params.delete('field');
      if (field === undefined) remember(view);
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
    (focus: BranchFocus, keepField = false) => {
      ++branchCreationScope.request;
      const params = new URLSearchParams(routeQueryRef.current);
      params.delete('commit');
      if (!keepField) params.delete('field');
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
        ? [
            ...new Set([
              // Content without files is one file, which also changes when a section goes away.
              ...pointRows.filter((row) => row.depth === 0).map((row) => row.path),
              ...flattenStateDirectory(
                buildStateDirectory(pointRows, headCommit?.content.schemaRoot)
              ).map((entry) => entry.row.path),
            ]),
          ]
        : undefined,
    [activeView, pointRows, headCommit?.content.schemaRoot]
  );
  const {
    times: modifiedTimes,
    commits: changedBy,
    parents: changedFrom,
    readParent,
  } = useStateFieldModifiedTimes(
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
  // A new branch starts at a commit that was decided on another branch.
  const nativeReview = useCommitTransitionView(
    projectId,
    headCommit?.branch || inspectedBranch,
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
    headCommit && headCommit.project_id === projectId
      ? { commit: headCommit.hash, view: activeView, field: addressedField }
      : undefined;
  const workspaceHref = stateWorkspaceHref(
    workspaceBase,
    inspectedBranch,
    workspaceEntry && { ...workspaceEntry, intent: 'propose' }
  );
  const addFiles =
    canEditRepository &&
    inspectedBranch &&
    !snapshot.loading &&
    !snapshot.primaryError &&
    !projectWorkspaces.error &&
    !projectWorkspaces.loading
      ? {
          projectId,
          branch: inspectedBranch,
          head: branchHeads[inspectedBranch] ?? headCommit?.hash ?? null,
          workspaces: projectWorkspaces.workspaces,
          draftHref: stateWorkspaceHref(workspaceBase, inspectedBranch),
          onReadme: repositoryProfile?.readme.trim()
            ? undefined
            : (readme: string) => saveRepositoryProfile({ readme }),
          onAdded: () => void refreshWorkspaces(),
        }
      : undefined;
  const [incoming, setIncoming] = useState<IncomingFiles | null>(null);
  // The draft stays the one that was opened, also while the page loads again.
  const [mode, setMode] = useState<{
    branch: string;
    draft: NonNullable<typeof addFiles>;
    /** Only files brought it here, so it ends when they are not added. */
    forFiles?: boolean;
    /** An older commit whose content the draft starts with. */
    restore?: PlannedEdit['restore'];
    /** Begins with the list of what the schema asks for. */
    fill?: boolean;
  } | null>(null);
  const editMode = mode?.branch === inspectedBranch && !focusedCommitHash ? mode : null;
  const [session, setSession] = useState<DraftSession | null>(null);
  const [unsaved, setUnsaved] = useState<Unsaved>(null);
  const [place, setPlace] = useState<{ path: string; action?: PlaceAction } | null>(null);
  const endEditing = useCallback(() => setPlace(null), []);
  const leaveEditMode = useCallback(() => {
    setMode(null);
    setPlace(null);
    void refreshWorkspaces();
  }, [refreshWorkspaces]);
  const editDraft = editMode?.draft;
  const editing = useMemo<StateEditing | null>(
    () =>
      place && editDraft && editDraft.head === headCommit?.hash
        ? { ...place, draft: editDraft }
        : null,
    [place, editDraft, headCommit?.hash]
  );
  const draftRevision = editMode ? session?.view?.workspaceRevision : undefined;
  useEffect(() => {
    if (draftRevision !== undefined) void refreshWorkspaces();
  }, [draftRevision, refreshWorkspaces]);
  // Someone else's commit is on the page now, so the draft has to follow it.
  const newHead =
    editMode && addFiles && !unsaved && addFiles.head === (headCommit?.hash ?? null)
      ? addFiles.head !== editMode.draft.head
      : false;
  useEffect(() => {
    if (!newHead || !addFiles) return;
    setPlace(null);
    setMode({ branch: inspectedBranch, draft: addFiles });
  }, [newHead, addFiles, inspectedBranch]);
  const openInStructure = (path?: string) => {
    if (reading && path) {
      delete reading.state.tree;
      delete reading.state.positions.structure;
    }
    updateActiveView('structure', path);
  };
  const startEditMode =
    addFiles && (() => setMode(editMode ?? { branch: inspectedBranch, draft: addFiles }));
  // A branch made from Edit mode, and going back to a commit, open in Edit mode as soon as the page
  // has its draft.
  useEffect(() => {
    const next = plannedEdit(projectId, inspectedBranch);
    if (!next || !addFiles?.head) return;
    planEdit(undefined);
    // On a new branch the person goes on with the value they had open.
    if (next.restore) setPlace(null);
    setMode({ branch: inspectedBranch, draft: addFiles, restore: next.restore });
  }, [projectId, inspectedBranch, addFiles]);
  const edit =
    editMode || startEditMode
      ? (path: string, action?: PlaceAction) => {
          startEditMode?.();
          setPlace({ path, action });
        }
      : undefined;
  const filesDraft = addFiles ?? editMode?.draft;
  const takeFiles =
    filesDraft &&
    ((next: IncomingFiles | null) => {
      if (!next) return;
      setMode(editMode ?? { branch: inspectedBranch, draft: filesDraft, forFiles: true });
      setIncoming(next);
    });
  const drop = useFileDrop(focusedCommitHash || !takeFiles ? undefined : takeFiles);
  const starter = getProjectWorkspaceStarterCandidate(projectId, [], inspectedBranch, null, userId);
  const ownDraft =
    canEditRepository && !focusedCommitHash && !projectWorkspaces.error
      ? branchDraft(withoutOthersDrafts(projectWorkspaces.workspaces, starter.id), starter, null)
          .open
      : undefined;
  const savedDraft = useStateDraft(
    activeView === 'structure' && ownDraft && hasAuthoring(ownDraft) ? ownDraft : undefined
  );
  const openDraft = editMode ? session : null;
  const draftView = openDraft?.view ?? savedDraft;
  const draftBindings = (openDraft?.view ? openDraft.workspace : ownDraft)?.schemaBindings;
  const draftNodes = useMemo(
    () =>
      // A draft behind the branch also differs where nobody changed anything.
      draftView && draftView.hasChanges !== false && !draftView.synchronization?.required
        ? readStateDraft(draftView, getWorkspaceYOpsRootKey(draftBindings ?? []))
        : undefined,
    [draftView, draftBindings]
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
      // The new branch holds the same content, so the chosen value stays open.
      updateBranchFocus(name, true);
      return true;
    },
    [
      branchCreationScope,
      inspectedBranch,
      createBranch,
      refreshWorkspaces,
      focusedCommitHash,
      updateBranchFocus,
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

  // Content that fits its schema needs no line. Only a problem or a missing check gets one.
  // The basic rules of State are not a schema that someone could still check.
  const readinessLabel =
    snapshot.loading || !headCommit
      ? undefined
      : isNativeCommit
        ? nativeReview.loading || nativeValidationPassed
          ? undefined
          : nativeChecks?.observation === 'observed'
            ? 'Something does not fit the schema'
            : nativeReview.error
              ? 'We could not check this version'
              : isBasicState(schemaName)
                ? undefined
                : 'Not checked yet'
        : validationLoading || validationReady
          ? undefined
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
    if (!snapshot.loading && !snapshot.primaryError) {
      markNavigationTiming('state', 'data');
      const frame = requestAnimationFrame(() => markNavigationTiming('state', 'ready'));
      return () => cancelAnimationFrame(frame);
    }
  }, [snapshot.loading, snapshot.primaryError]);
  const retryState = () => setSnapshotRefreshVersion((version) => version + 1);
  const showSaved = useCallback(
    (commit: string) => {
      reading?.continueAt(commit);
      inspectedHead.hash = commit;
      setDismissedHeadHash(null);
      setSnapshotRefreshVersion((version) => version + 1);
      leaveEditMode();
      toast.success(`Saved as one commit on ${inspectedBranch}`, {
        icon: <T3XHome size={18} />,
        action: {
          label: 'See the change',
          onClick: () =>
            pushRoute(
              getProjectIdHistoryPath(projectId, {
                repositoryPath,
                branch: inspectedBranch,
                commit,
              })
            ),
        },
      });
    },
    [inspectedBranch, inspectedHead, leaveEditMode, projectId, pushRoute, reading, repositoryPath]
  );
  const branchLine =
    canEditRepository && !focusedCommitHash && !editMode && headCommit ? (
      startedFrom?.kind === 'project' ? (
        <StateOriginalLine
          projectId={projectId}
          branch={inspectedBranch}
          head={headCommit.hash}
          repositoryPath={repositoryPath ?? getProjectIdRepoPath(projectId)}
        />
      ) : (
        <StateBranchLine
          projectId={projectId}
          branch={inspectedBranch}
          head={headCommit.hash}
          repositoryPath={repositoryPath ?? getProjectIdRepoPath(projectId)}
        />
      )
    ) : undefined;
  const checkLine = readinessLabel ? (
    <section aria-label="Check of this version" className={lineStyles.line} data-tone="warning">
      <p>{readinessLabel}</p>
      {canEditRepository && !isNativeCommit && !validationReady && onRunValidation && headCommit ? (
        <Button
          size="sm"
          variant="canvas-outline"
          disabled={validationLoading || validationRunning}
          onClick={() => onRunValidation(headCommit.hash, schemaName)}
        >
          {validationRunning ? 'Validating…' : 'Run validation'}
        </Button>
      ) : null}
    </section>
  ) : undefined;
  const page = (
    <section
      className={`flex h-full min-h-0 flex-col overflow-hidden bg-[var(--surface-card)] ${filesStyles.target}`}
      data-state-view={activeView}
      data-over={drop.over === undefined ? undefined : true}
      {...drop.target}
      onClickCapture={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const link = event.target instanceof Element ? event.target.closest('a') : null;
        if (link && link.target !== '_blank') reading?.rememberReturn(link.href);
      }}
    >
      {detailsError ? (
        <Alert
          title="Project details did not load"
          tone="warning"
          layout="banner"
          actions={
            onRetryDetails ? (
              <Button size="sm" variant="outline" onClick={onRetryDetails}>
                Try again
              </Button>
            ) : undefined
          }
        >
          {detailsError}
        </Alert>
      ) : null}
      <div className="grid min-h-0 flex-1 overflow-auto min-[1121px]:overflow-hidden">
        <Tabs
          activationMode="manual"
          className={cn('flex min-h-0 min-w-0 flex-col gap-0 overflow-hidden', frameStyles.palette)}
          role="main"
          value={statePanel}
          onValueChange={(value) =>
            updateActiveView(value === 'overview' ? 'overview' : 'structure')
          }
        >
          <StatePageToolbar
            key={`${projectId}:${inspectedBranch}`}
            projectId={projectId}
            projectName={projectName}
            repositoryPath={repositoryPath}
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
            editing={!!editMode}
            onEdit={
              !focusedCommitHash && startEditMode && headCommit
                ? () => {
                    startEditMode();
                    if (activeView !== 'structure') updateActiveView('structure');
                  }
                : undefined
            }
            onBranchChange={(focus) => updateBranchFocus(focus)}
            onCreateBranch={handleCreateBranch}
            workspaceHref={workspaceHref}
            shareHref={shareHref}
            canProposeChanges={canEditRepository}
            canManageAgentAccess={canManageAgentAccess}
          />
          <StatePageFrame view={activeView} reading={reading}>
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
                  <StateStructureHeader dataMode={activeView} onDataModeChange={updateActiveView} />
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
                onFiles={takeFiles}
                onEditFile={
                  edit &&
                  ((path) => {
                    edit(path);
                    openInStructure(path);
                  })
                }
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
                lead={
                  <>
                    {hasAuthoring(ownDraft) && ownDraft && (
                      <StateDraft
                        key={ownDraft.id}
                        workspace={ownDraft}
                        reviewHref={draftReviewHref(workspaceBase, inspectedBranch)}
                      />
                    )}
                    {branchLine}
                    {checkLine}
                  </>
                }
                startedFrom={startedFrom}
                schemaName={schemaName}
                schemaHref={schemaFromState}
                changedBy={changedBy}
                parents={changedFrom}
                onViewStructure={openInStructure}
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
                {branchLine}
                {checkLine}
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
                  diffChanges={committedDiffChanges}
                  contextLoading={contextLoading}
                  contextError={joinWarnings(stateWarning, context?.error)}
                  headCommit={headCommit}
                  modifiedTimes={modifiedTimes}
                  modifiedBy={changedBy}
                  projectName={projectName}
                  readParent={readParent}
                  rows={pointRows}
                  schemaName={schemaName}
                  draftNodes={draftNodes}
                  editing={editing}
                  editMode={!!editMode}
                  settled={!!session?.view && session.settled}
                  onUnsaved={setUnsaved}
                  onEdit={focusedCommitHash ? undefined : edit}
                  onFill={
                    addFiles && !focusedCommitHash && !editMode
                      ? () => setMode({ branch: inspectedBranch, draft: addFiles, fill: true })
                      : undefined
                  }
                  onEdited={endEditing}
                  canRaise={!focusedCommitHash}
                  reviewHref={draftReviewHref(workspaceBase, inspectedBranch)}
                />
              </>
            ) : null}
          </StatePageFrame>
        </Tabs>
      </div>
      {drop.over === undefined ? null : (
        <output className={filesStyles.hint}>
          {drop.over ? `Drop into ${drop.over}` : 'Drop to add to your draft'}
        </output>
      )}
      {editMode ? (
        <StateEditBar
          key={editMode.draft.head}
          draft={editMode.draft}
          branches={branches}
          needsPullRequest={branchInfo?.[inspectedBranch]?.needsPullRequest}
          restore={editMode.restore}
          fill={editMode.fill}
          onNewBranch={async (name) => {
            planEdit({ projectId, branch: name, from: inspectedBranch });
            try {
              if (!(await handleCreateBranch(name))) planEdit(undefined);
            } catch (error) {
              planEdit(undefined);
              throw error;
            }
          }}
          unsaved={unsaved}
          reviewHref={draftReviewHref(workspaceBase, inspectedBranch)}
          onSession={setSession}
          onLeave={leaveEditMode}
          onSaved={showSaved}
        />
      ) : null}
      {filesDraft && incoming ? (
        <AddFiles
          {...filesDraft}
          incoming={incoming}
          onAdded={() => setMode((current) => current && { ...current, forFiles: false })}
          onClose={() => {
            setIncoming(null);
            setMode((current) => (current?.forFiles ? null : current));
          }}
        />
      ) : null}
    </section>
  );
  return <EditSession.Provider value={editMode ? session : undefined}>{page}</EditSession.Provider>;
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
      className="flex min-h-[38px] shrink-0 flex-wrap items-center gap-2 border-b border-[var(--accent-commit)]/15 bg-[var(--accent-commit)]/5 px-3 py-2 text-xs leading-5 text-[var(--accent-commit)]"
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
      <div className="ml-auto flex items-center gap-2">
        <Button
          className="h-7 text-xs font-medium px-2"
          onClick={onDismiss}
          size="sm"
          variant="canvas-ghost"
        >
          Dismiss
        </Button>
        <Button className="h-7 text-xs font-medium px-2" onClick={onViewLatest} size="sm">
          View latest
        </Button>
      </div>
    </output>
  );
}

function StateStructureHeader({
  dataMode,
  onDataModeChange,
  title = 'Structure',
  actions,
  children,
}: {
  dataMode: 'structure' | 'code';
  onDataModeChange?: (mode: 'structure' | 'code') => void;
  /** The file on show, or the way to choose one. */
  title?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  const code = dataMode === 'code';
  return (
    <header className={inspectionStyles.dataHeader}>
      <h2>{title}</h2>
      {children}
      <div className={inspectionStyles.dataTools}>
        <Button
          size="sm"
          variant={code ? 'default' : 'outline'}
          aria-pressed={code}
          onClick={() => onDataModeChange?.(code ? 'structure' : 'code')}
        >
          Code
        </Button>
        {actions}
      </div>
    </header>
  );
}

/** The file on show. Pressing its name lists the others. */
function StateFileChooser({
  files,
  file,
  only,
  onChoose,
}: {
  files: StateFileMatch[];
  file?: StatePointRow;
  /** The name of content that is one file. */
  only: string;
  onChoose: (id: string | null) => void;
}) {
  if (files.length < 2)
    return (
      <span className={inspectionStyles.fileName}>
        <FileText aria-hidden="true" /> {file?.key ?? only}
      </span>
    );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className={inspectionStyles.fileName} aria-label="Choose a file">
          {file ? <FileText aria-hidden="true" /> : <FolderOpen aria-hidden="true" />}
          {file?.key ?? 'All files'}
          <ChevronDown aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className={inspectionStyles.fileMenu}>
        <DropdownMenuRadioGroup value={file?.id ?? ''} onValueChange={(id) => onChoose(id || null)}>
          <DropdownMenuRadioItem value="">All files</DropdownMenuRadioItem>
          {files.map(({ row, filePath }) => (
            <DropdownMenuRadioItem key={row.id} value={row.id}>
              {filePath}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function StateStructureView({
  artifactAction,
  addressedField,
  onAddressChange,
  reading,
  branch,
  diffChanges,
  headCommit,
  modifiedTimes,
  modifiedBy,
  projectName,
  readParent,
  rows,
  schemaName,
  dataMode = 'structure',
  onDataModeChange,
  yamlText,
  contextLoading = false,
  contextError,
  committedSchema,
  workspaceHref,
  schemaHref,
  draftNodes,
  editing,
  editMode,
  settled,
  onUnsaved,
  onEdit,
  onFill,
  onEdited,
  canRaise,
  reviewHref,
}: {
  /** This person can raise an issue about a value. */
  canRaise: boolean;
  /** Everything can be changed until the person saves or leaves. */
  editMode: boolean;
  /** The list shows everything that the draft holds. */
  settled: boolean;
  onUnsaved: (unsaved: Unsaved) => void;
  reviewHref: string;
  /** What this person's draft holds, by the address of each row. */
  draftNodes?: ReturnType<typeof readStateDraft>;
  editing: StateEditing | null;
  onEdit?: (path: string, action?: PlaceAction) => void;
  /** Opens Edit mode with the list of what the schema asks for. */
  onFill?: () => void;
  onEdited: () => void;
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
  diffChanges: StructuredDiffChange[];
  headCommit: ApiCommit;
  modifiedTimes: ReadonlyMap<string, string>;
  modifiedBy?: ReadonlyMap<string, ApiCommit>;
  projectName: string;
  readParent: ReturnType<typeof useStateFieldModifiedTimes>['readParent'];
  rows: StatePointRow[];
  schemaName: string;
}) {
  const initial = reading?.state.tree;
  const [treeQuery, setTreeQuery] = useState(initial?.query ?? '');
  const [expansionOverrides, setExpansionOverrides] = useState<Record<string, boolean>>(
    initial?.expanded ?? {}
  );
  const [selectedRowId, setSelectedRowId] = useState<string | null>(initial?.selected ?? null);
  // Undefined until the person chose: the page then opens the file that changed last.
  const [chosenFile, setChosenFile] = useState(initial?.file);
  const narrow = useCompactViewport('(max-width: 800px)');
  const layoutRef = useRef<HTMLDivElement>(null);
  const committedValues = useMemo(
    () => indexStatePointValues(headCommit.content),
    [headCommit.content]
  );
  const structureRows = useMemo(
    () => withDraftedRows(buildStateStructureRows(rows, diffChanges), committedValues, draftNodes),
    [committedValues, diffChanges, draftNodes, rows]
  );

  const files = useMemo(
    () =>
      findStateFiles(buildStateDirectory(rows, headCommit.content.schemaRoot), '').filter(
        ({ row }) => isConfigFileName(row.key)
      ),
    [rows, headCommit.content.schemaRoot]
  );
  const fileOf = useCallback(
    (path: string) =>
      files.find(({ row }) => path === row.path || path.startsWith(`${row.path}/`))?.row,
    [files]
  );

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
    // Saving a move keeps the address of the page, so follow the entry to its new place.
    const target =
      byId.get(addressedField) ??
      byId.get(followDraft(headCommit.moves ?? [], addressedField).address) ??
      // A link from a change names the place as it is written, such as `bookings.yaml`.
      byId.get(stateAddress(addressedField));
    if (!target || target.virtualGroup) {
      setUnavailableField(true);
      setSelectedRowId(null);
      setTreeQuery('');
      return;
    }
    setUnavailableField(false);
    if (target.id !== addressedField) {
      lastAddress.current = target.id;
      onAddressChange?.(target.id);
    }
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
    setChosenFile(fileOf(target.path)?.id ?? null);
  }, [addressedField, fileOf, headCommit.moves, onAddressChange, reading, structureRows]);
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
      const selected = layoutRef.current?.querySelector<HTMLElement>(
        '[role=treeitem][aria-selected=true]'
      );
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
      file: chosenFile,
      expanded: expansionOverrides,
    };
    reading.save();
  }, [chosenFile, expansionOverrides, reading, selectedRowId, treeQuery]);

  const searching = treeQuery.trim().length > 0;
  // The newest value of the version, or of one file.
  const lastChanged = useCallback(
    (file?: StatePointRow) => {
      const values = structureRows.filter(
        (row) => !row.expandable && !row.added && (!file || row.path.startsWith(`${file.path}/`))
      );
      const time = (row: StateStructureRow) => Date.parse(modifiedTimes.get(row.path) ?? '') || 0;
      const newest = Math.max(0, ...values.map(time));
      return newest
        ? values.find((row) => time(row) === newest)
        : values.find((row) => row.diff?.exact);
    },
    [modifiedTimes, structureRows]
  );
  const newestRow = useMemo(() => lastChanged(), [lastChanged]);
  const file = useMemo(() => {
    if (chosenFile === null) return undefined;
    const chosen = files.find(({ row }) => row.id === chosenFile)?.row;
    return chosen ?? (newestRow && fileOf(newestRow.path)) ?? files[0]?.row;
  }, [chosenFile, fileOf, files, newestRow]);
  const visibleRows = useMemo(() => {
    if (searching) return filterStateStructureRows(structureRows, treeQuery);
    const within = (path: string) => path === file?.path || !!file?.path.startsWith(`${path}/`);
    const shown = filterCollapsedStateRows(
      structureRows,
      (row) => within(row.path) || isStateStructureRowExpanded(row, expansionOverrides)
    );
    if (!file) return shown;
    // The file itself is a row only while editing, where it can be moved or renamed.
    return shown
      .filter((row) => (editMode && row.id === file.id) || row.path.startsWith(`${file.path}/`))
      .map((row) => ({ ...row, depth: row.depth - file.depth - (editMode ? 0 : 1) }));
  }, [editMode, expansionOverrides, file, searching, structureRows, treeQuery]);
  // The value that changed last is known once the version before this one is read.
  const dated = modifiedTimes.size > 0 || !headCommit.parents.length || !!contextError;
  const selectedRow = useMemo(() => {
    if (unavailableField) return null;
    const chosen = selectedRowId ? visibleRows.find((row) => row.id === selectedRowId) : null;
    // On a phone the story opens under a value, so none is open before a tap.
    if (chosen || narrow || !dated) return chosen ?? null;
    const last = lastChanged(file);
    return (
      visibleRows.find((row) => row.id === last?.id) ??
      visibleRows.find((row) => !row.expandable) ??
      visibleRows[0] ??
      null
    );
  }, [file, lastChanged, narrow, selectedRowId, dated, visibleRows, unavailableField]);

  const inDraft = (path: string) => followDraft(draftNodes?.moves ?? [], path);
  const drafted = (row: StateStructureRow): Drafted | undefined => {
    if (row.added) return { after: row.added.value, added: true };
    const committed = committedValues.get(row.path);
    if (!draftNodes || !committed || row.virtualGroup) return undefined;
    const { address, movedTo } = inDraft(row.path);
    const node = draftNodes.nodes.get(address);
    // The draft has no address for the root that holds everything.
    if (node === null || (!node && !draftNodes.base.has(row.path))) return undefined;
    return movedTo === undefined &&
      composeValuesEqual(committed.value as never, node?.value as never)
      ? undefined
      : {
          before: committed.value,
          after: node?.value,
          moved:
            movedTo === undefined
              ? undefined
              : { from: draftNodes.base.get(row.path)?.keys.join('/') ?? row.key, to: movedTo },
        };
  };
  const inPlace = (path: string) => {
    const row = structureRows.find((row) => row.path === path);
    return row && drafted(row)?.moved;
  };
  const selectedDraft = selectedRow ? drafted(selectedRow) : undefined;
  // Values the person went on from. Each stays open, unseen, until its last change is in the draft.
  const [leaving, setLeaving] = useState<StateEditing[]>([]);
  useEffect(() => {
    if (!editMode) setLeaving([]);
  }, [editMode]);
  const goingOn = !!editing && !editing.action && editing.path !== selectedRow?.path;
  const canChange =
    onEdit && (!editing || (editMode && goingOn)) && selectedRow && !selectedRow.virtualGroup;
  const selectedValue =
    selectedRow && (selectedRow.added ?? committedValues.get(selectedRow.path))?.value;
  const places = useMemo(() => {
    if (!selectedRow || selectedRow.virtualGroup) return [];
    const byId = new Map(structureRows.map((row) => [row.id, row]));
    const names: string[] = [];
    let inList = false;
    for (let row: StateStructureRow | undefined = selectedRow; row; ) {
      names.unshift(row.key);
      row = row.parentPath ? byId.get(row.parentPath) : undefined;
      inList ||= row?.type === 'array';
    }
    const roots = rows.filter((row) => row.depth === 0);
    return placeActions(selectedRow, selectedValue, {
      names,
      inList,
      onlyRoot: roots.length === 1,
      filesOnly: roots.some((row) =>
        holdsFiles({ [row.key]: committedValues.get(row.path)?.value })
      ),
    });
  }, [committedValues, rows, selectedRow, selectedValue, structureRows]);
  const editable =
    !!canChange &&
    !(selectedDraft && selectedDraft.after === undefined) &&
    isEditable(selectedRow, selectedValue);
  // In Edit mode the value a person picks is ready to change.
  // The next value opens at once, so nothing typed is lost while the last one is on its way.
  const pick =
    editMode && (settled || goingOn || leaving.length > 0) && editable && selectedRowId
      ? selectedRow.path
      : undefined;
  useEffect(() => {
    if (pick === undefined) return;
    setLeaving((current) =>
      [...current, ...(editing && !editing.action ? [editing] : [])].filter(
        (left, at, all) =>
          left.path !== pick && all.findIndex(({ path }) => path === left.path) === at
      )
    );
    onEdit?.(pick);
  }, [pick]);
  // The value on show is the one a person means to change.
  const shownId = narrow ? undefined : selectedRow?.id;
  useEffect(() => {
    if (editMode && shownId !== undefined) setSelectedRowId((current) => current ?? shownId);
  }, [editMode, shownId]);
  const placeSelected = (action: PlaceAction) => {
    if (!selectedRow) return;
    // What is added shows below this row.
    if (action === 'add')
      setExpansionOverrides((current) => ({ ...current, [selectedRow.id]: true }));
    onEdit?.(selectedRow.path, action);
  };
  const typed = useRef(new Map<string, Unsaved>());
  const report = useCallback(
    (path: string, unsaved: Unsaved) => {
      typed.current.set(path, unsaved);
      const all = [...typed.current.values()];
      onUnsaved(all.includes('open') ? 'open' : all.includes('saving') ? 'saving' : null);
    },
    [onUnsaved]
  );
  const shownPath = selectedRow?.path;
  const stay = useCallback(
    (path: string) => {
      // One problem at a time. The next one shows when the person goes on from this one.
      if (shownPath && shownPath !== path && typed.current.get(shownPath) === 'open') return;
      setTreeQuery('');
      setSelectedRowId(path);
      setChosenFile(fileOf(path)?.id ?? null);
    },
    [fileOf, shownPath]
  );
  const editingPath = editing?.path;
  const doneEditing = useCallback(
    (path: string) => {
      setLeaving((current) => current.filter((left) => left.path !== path));
      if (path === editingPath) onEdited();
    },
    [editingPath, onEdited]
  );
  const open = [...leaving, ...(editing && !editing.action ? [editing] : [])]
    .filter((one, at, all) => all.findIndex(({ path }) => path === one.path) === at)
    .sort((one, other) => (one.path < other.path ? -1 : 1));

  // Nothing was confirmed, so going to another row leaves everything as it is.
  const left = !!editing?.action && !!selectedRow && selectedRow.path !== editing.path;
  useEffect(() => {
    if (left) onEdited();
  }, [left, onEdited]);

  const toggleRow = useCallback((row: StateStructureRow) => {
    setExpansionOverrides((current) => ({
      ...current,
      [row.id]: !isStateStructureRowExpanded(row, current),
    }));
  }, []);

  const actorName = useActorName(
    [...(modifiedBy?.values() ?? [])].flatMap(commitActorIds),
    headCommit.project_id
  );
  // An edit keeps its place while it saves, so it stays below the list.
  const inline = narrow && !editMode && dataMode === 'structure';
  const choosing = !dated && !selectedRow && !unavailableField && !narrow && rows.length > 0;
  const showInspector = dataMode === 'code' || choosing || (!!selectedRow && !inline);
  const showDetails = () => {
    if (narrow && !inline)
      requestAnimationFrame(() =>
        layoutRef.current?.querySelector('aside')?.scrollIntoView?.({ block: 'start' })
      );
  };
  const chooseFile = (id: string | null) => {
    setChosenFile(id);
    setSelectedRowId(null);
    setUnavailableField(false);
    setTreeQuery('');
    if (addressedField) onAddressChange?.(undefined);
  };
  const expandAll = (expanded: boolean) =>
    setExpansionOverrides(
      Object.fromEntries(
        structureRows.filter((row) => row.expandable).map((row) => [row.id, expanded])
      )
    );
  const renderWorkspace = (content: ReactNode, details: ReactNode) => (
    <section
      aria-label="State structure"
      className={`${inspectionStyles.surface} ${inspectionStyles.page}`}
    >
      <StateStructureHeader
        dataMode={dataMode}
        onDataModeChange={onDataModeChange}
        title={
          <StateFileChooser
            files={files}
            file={file}
            only={
              buildStateFiles(rows, projectName, headCommit.content.schemaRoot)[0]?.name ??
              'Structure'
            }
            onChoose={chooseFile}
          />
        }
        actions={
          <>
            {dataMode === 'structure' && rows.length ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="icon-sm" variant="ghost" aria-label="More for this list">
                    <Ellipsis aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => expandAll(true)}>Expand all</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => expandAll(false)}>
                    Collapse all
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </>
        }
      >
        {dataMode === 'structure' && rows.length ? (
          <StateFieldSearch query={treeQuery} onQueryChange={setTreeQuery} />
        ) : null}
        {contextLoading ? <output className="sr-only">Loading change details…</output> : null}
        {artifactAction}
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
          onFill={onFill}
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
  const fileValue = file && committedValues.get(file.path);
  if (dataMode === 'code')
    return (
      <StateCodeView
        yamlText={
          file && fileValue
            ? stateYaml(fileValue.value)
            : (yamlText ?? buildCanonicalStateYaml(headCommit.content))
        }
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
  const details = choosing ? (
    // Keeps the place of the story while its value is found.
    <aside className={inspectionStyles.trace}>
      <Skeleton className="m-4 h-24" />
    </aside>
  ) : (
    <StateFieldTracePanel
      branch={branch}
      canRaise={canRaise}
      readParent={readParent}
      reading={reading}
      headCommit={headCommit}
      schemaHref={schemaHref}
      explicitSelection={Boolean(selectedRowId)}
      row={selectedRow}
      committedSchema={committedSchema}
      drafted={selectedDraft}
      reviewHref={reviewHref}
      onPlace={editMode && canChange && places.length ? placeSelected : undefined}
      places={places}
      editing={
        // One element, so these keys never meet the key of what is shown beside them.
        <>
          {editing?.action && editing.path === selectedRow?.path ? (
            <PlaceFile
              key={`${editing.path} ${editing.action}`}
              draft={editing.draft}
              action={editing.action}
              address={inDraft(editing.path).address}
              name={selectedRow.key}
              committed={draftNodes?.base.get(editing.path) ?? undefined}
              onUnsaved={onUnsaved}
              onDone={onEdited}
            />
          ) : null}
          {open.map(({ path, draft }) => {
            const row = structureRows.find((row) => row.path === path);
            return (
              <OpenValue
                key={path}
                path={path}
                draft={draft}
                address={inDraft(path).address}
                name={row ? rowName(row) : path}
                committed={committedValues.get(path)?.value}
                moved={inPlace(path)}
                leaving={selectedRow?.path !== path}
                onStay={stay}
                onDone={doneEditing}
                onUnsaved={report}
                tools={(blocked) => (
                  <PlaceButtons
                    places={places}
                    disabled={blocked || leaving.length > 0}
                    onPlace={placeSelected}
                  />
                )}
              />
            );
          })}
        </>
      }
      edited={editing?.path === selectedRow?.path}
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
        getWho={(row) => {
          const commit = row.virtualGroup ? undefined : modifiedBy?.get(row.path);
          return commit && commitActor(commit, actorName);
        }}
        query={treeQuery}
        onQueryChange={setTreeQuery}
        details={inline ? details : undefined}
        selectedRowId={selectedRow?.id}
        isExpanded={(row) =>
          searching || row.id === file?.id || isStateStructureRowExpanded(row, expansionOverrides)
        }
        onSelectRow={(row) => {
          if (addressedField && row.path !== addressedField) {
            lastAddress.current =
              row.virtualGroup || row.added || row.type === 'unknown' ? undefined : row.path;
            onAddressChange?.(lastAddress.current);
          }
          setUnavailableField(false);
          setSelectedRowId(inline && row.id === selectedRow?.id ? null : row.id);
          showDetails();
        }}
        onToggleRow={toggleRow}
        drafted={(row) => {
          const draft = drafted(row);
          // The values below say what changed inside.
          const inside = row.expandable && draft?.after !== undefined && !draft.moved;
          return inside ? undefined : draft;
        }}
      />
    ),
    details
  );
}

/** One open value, which says which one it is when it reports back. */
function OpenValue({
  path,
  onStay,
  onDone,
  onUnsaved,
  ...props
}: Omit<ComponentProps<typeof EditValue>, 'onStay' | 'onDone' | 'onUnsaved'> & {
  path: string;
  onStay: (path: string) => void;
  onDone: (path: string) => void;
  onUnsaved: (path: string, unsaved: Unsaved) => void;
}) {
  return (
    <EditValue
      {...props}
      onStay={useCallback(() => onStay(path), [onStay, path])}
      onDone={useCallback(() => onDone(path), [onDone, path])}
      onUnsaved={useCallback((unsaved: Unsaved) => onUnsaved(path, unsaved), [onUnsaved, path])}
    />
  );
}

interface StateEditing {
  /** The address of the row in State. */
  path: string;
  /** Left out while its value is edited. */
  action?: PlaceAction;
  draft: OpenDraftProps;
}

/** What this person's draft holds, and the committed content it started from. */
const readStateDraft = (
  view: Pick<WorkspaceAuthoringView, 'base' | 'current' | 'moves'>,
  rootKey: string
) => ({
  nodes: indexDraft(readProjectFiles(view.current, rootKey)),
  base: indexDraft(readProjectFiles(view.base, rootKey)),
  /** Everything in it, where State shows one name that holds the project. */
  whole: readProjectFiles(view.current, rootKey).document,
  moves: draftMoves(view, rootKey),
});

interface StateStructureRow extends StatePointRow {
  childCount?: number;
  collapseByDefault?: boolean;
  diff?: StateStructureDiffMeta;
  parentPath: string | null;
  virtualGroup?: boolean;
  /** Only this person's draft has it. */
  added?: { value: unknown };
  /** Path as written, with file names intact. `path` stays the normalized address. */
  writtenPath?: string;
}

/** What the side card calls a row. An item of a list has only its place. */
const rowName = (row: StatePointRow) => (row.item === undefined ? row.key : `Item ${row.item}`);

interface StateStructureDiffMeta {
  afterValue: string;
  beforeValue: string;
  evidenceSource?: string;
  exact: boolean;
  kind: StructuredDiffKind;
}

function StateFieldTracePanel({
  branch,
  canRaise,
  readParent,
  reading,
  headCommit,
  row,
  committedSchema,
  schemaHref,
  explicitSelection,
  drafted,
  reviewHref,
  onPlace,
  places,
  editing,
  edited,
}: {
  canRaise: boolean;
  reviewHref: string;
  drafted?: Drafted;
  onPlace?: (action: PlaceAction) => void;
  places: readonly PlaceAction[];
  /** Stays mounted while it saves, also when another row is selected. */
  editing: ReactNode;
  /** Whether it is the selected row that is being edited. */
  edited: boolean;
  schemaHref?: string;
  readParent: ReturnType<typeof useStateFieldModifiedTimes>['readParent'];
  reading?: StateReading;
  explicitSelection: boolean;
  committedSchema?: CommittedSchemaState;
  branch: string;
  headCommit: ApiCommit;
  row: StateStructureRow | null;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const currentFields = useMemo(
    () => indexStatePointValues(headCommit.content),
    [headCommit.content]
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
  const currentField = row && !row.virtualGroup ? (row.added ?? currentFields.get(row.path)) : null;
  if (!row || !currentField) {
    return (
      <aside ref={panelRef} aria-label="Field trace" className={inspectionStyles.trace}>
        {editing}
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
  const commitTarget = (revision: ApiCommit, at = path) =>
    historyCommitHref(
      getProjectIdHistoryPath(headCommit.project_id, {
        branch: revision.address_number && repositoryPath ? undefined : branch,
        repositoryPath,
        field: at,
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
        {null}
        {editing}
        <StateNodeHistoryPanel
          key={path}
          path={path}
          writtenPath={row.writtenPath}
          name={rowName(row)}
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
  const story = row.added ? null : (
    <section
      aria-label={`Where ${rowName(row)} comes from`}
      className={inspectionStyles.traceSupplement}
    >
      <StateValueStory
        key={row.path}
        head={headCommit}
        path={row.path}
        repositoryPath={repositoryPath}
        readParent={readParent}
        returnTo={returnTo}
        drafted={drafted}
        rule={
          committedSchema && !committedSchema.loading
            ? {
                field: fieldAtBinding(committedSchema.snapshot, row.writtenPath ?? row.path),
                href:
                  schemaHref &&
                  commitSchemaHref(
                    schemaHref,
                    (repositoryPath && headCommit.address_number) || headCommit.hash,
                    versionReturn,
                    row.writtenPath ?? row.path
                  ),
              }
            : undefined
        }
        onHistory={() => setHistory(row.path)}
        raiseHref={
          canRaise && repositoryPath
            ? newIssueHref(repositoryPath, {
                path: lastingPlace(headCommit.content, row.writtenPath ?? row.path),
                branch,
              })
            : undefined
        }
      />
    </section>
  );
  return (
    <aside ref={panelRef} aria-label="Field trace" className={inspectionStyles.trace}>
      {editing}
      {edited ? (
        <div className={inspectionStyles.fieldDetails}>{story}</div>
      ) : (
        <StateFieldDetails
          key={JSON.stringify([headCommit.project_id, headCommit.hash, row.id])}
          name={rowName(row)}
          path={row.writtenPath ?? row.path}
          permanentHref={
            !row.added && repositoryPath && headCommit.address_number
              ? permanentFileHref(
                  repositoryPath,
                  headCommit.address_number,
                  row.writtenPath ?? row.path
                )
              : undefined
          }
          current={currentField.value}
          drafted={drafted}
          reviewHref={reviewHref}
          onPlace={onPlace}
          places={places}
        >
          {story}
        </StateFieldDetails>
      )}
    </aside>
  );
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

/** The same rows, with what only this person's draft adds below each of them. */
function withDraftedRows(
  rows: StateStructureRow[],
  committed: ReturnType<typeof indexStatePointValues>,
  draft: ReturnType<typeof readStateDraft> | undefined
): StateStructureRow[] {
  if (!draft) return rows;
  const added = new Map<string, StateStructureRow[]>();
  for (const row of rows) {
    if (row.type !== 'object' || row.virtualGroup) continue;
    const { address } = followDraft(draft.moves, row.path);
    const node = draft.nodes.get(address);
    // The draft has no address for the root that holds everything.
    const value = node ? node.value : node === undefined && row.depth === 0 ? draft.whole : null;
    const found = addedInDraft(committed.get(row.path)?.value, value, address, draft.moves);
    if (!found.length) continue;
    added.set(
      row.id,
      found.map(({ key, address: path, value }) => ({
        id: path,
        path,
        key,
        depth: row.depth + 1,
        parentPath: row.id,
        expandable: false,
        issueCount: 0,
        sourceOp: '',
        status: 'created',
        statusLabel: 'Added in your draft',
        type: stateValueType(value),
        value: valueText(value),
        added: { value },
        writtenPath: `${row.writtenPath ?? row.path}/${key}`,
      }))
    );
  }
  if (!added.size) return rows;
  // New rows come after everything that is already inside.
  const open: StateStructureRow[] = [];
  const shown: StateStructureRow[] = [];
  const close = (depth: number) => {
    while (open.length && open.at(-1)!.depth >= depth)
      shown.push(...(added.get(open.pop()!.id) ?? []));
  };
  for (const row of rows) {
    close(row.depth);
    shown.push(added.has(row.id) ? { ...row, expandable: true } : row);
    open.push(row);
  }
  close(0);
  return shown;
}

function buildStateStructureRows(
  rows: StatePointRow[],
  diffChanges: StructuredDiffChange[] = []
): StateStructureRow[] {
  const rootPaths = new Set(rows.filter((row) => row.depth === 0).map((row) => row.path));
  const parents = indexStateParents(rows);
  const writtenPaths = indexWrittenStatePaths(rows);
  const files = flattenStateDirectory(buildStateDirectory(rows)).filter(
    (entry) => entry.kind === 'file'
  );
  // With several files, open Structure as a file list. An addressed field still opens its file.
  const closedFiles = new Set(files.length > 1 ? files.map((entry) => entry.row.id) : []);
  const mustRowsByParent = new Map<string, StatePointRow[]>();

  for (const row of rows) {
    const parentPath = parents.get(row.id) ?? null;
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
      structuredRows.push({
        ...row,
        parentPath: parents.get(row.id) ?? null,
        writtenPath: writtenPaths.get(row.id),
        ...(closedFiles.has(row.id) ? { collapseByDefault: true } : {}),
      });
      continue;
    }
    if (mustSiblings[0]?.id !== row.id) continue;

    const parentPath = parents.get(row.id) ?? null;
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
  return annotateStateStructureRowsWithDiff(collapsedRows, diffChanges);
}

function annotateStateStructureRowsWithDiff(
  rows: StateStructureRow[],
  diffChanges: StructuredDiffChange[]
): StateStructureRow[] {
  if (!diffChanges.length) return rows;
  const normalizedChanges = diffChanges.map((change) => ({
    ...change,
    path: stateAddress(change.path),
  }));
  const exactChangeByPath = new Map<string, StructuredDiffChange>();
  for (const change of normalizedChanges) {
    if (!exactChangeByPath.has(change.path)) exactChangeByPath.set(change.path, change);
  }

  return rows.map((row) => {
    const exactChange =
      exactChangeByPath.get(row.path) ?? findArrayAppendDiffForRow(row, normalizedChanges);
    if (exactChange) {
      const { afterValue, beforeValue, evidenceSource, kind } = exactChange;
      return { ...row, diff: { afterValue, beforeValue, evidenceSource, exact: true, kind } };
    }

    const childChanges = normalizedChanges.filter((change) =>
      change.path.startsWith(`${row.path}/`)
    );
    if (childChanges.length === 0) return row;
    return { ...row, diff: aggregateStateStructureDiffMeta(childChanges) };
  });
}

function aggregateStateStructureDiffMeta(changes: StructuredDiffChange[]): StateStructureDiffMeta {
  const kind = aggregateStructuredDiffKind(changes);
  const evidenceSource = aggregateSingleValue(changes.map((change) => change.evidenceSource));
  return {
    afterValue: '',
    beforeValue: '',
    evidenceSource,
    exact: false,
    kind,
  };
}

function aggregateStructuredDiffKind(changes: StructuredDiffChange[]): StructuredDiffKind {
  const kinds = new Set(changes.map((change) => change.kind));
  if (kinds.size === 1) return changes[0]?.kind ?? 'modified';
  return 'modified';
}

function findArrayAppendDiffForRow(
  row: StateStructureRow,
  changes: StructuredDiffChange[]
): StructuredDiffChange | undefined {
  return changes.find((change) => {
    if (change.kind !== 'added' || !change.path.endsWith('/-')) return false;
    const parentPath = change.path.slice(0, -2);
    return row.parentPath === parentPath && row.value === change.afterValue;
  });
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
