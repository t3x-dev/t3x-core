'use client';

import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  CircleAlert,
  CircleDashed,
  GitBranch,
  GitPullRequest,
  GitPullRequestArrow,
  RotateCw,
  Search,
  SearchX,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { readFailure } from '@/components/layout/ApiStatus';
import { ItemList, ItemRow, PageTitle, StatusLabel } from '@/components/page/PageLayout';
import { ReviewSections } from '@/components/reviews/ReviewSections';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import { changeHeadline } from '@/domain/changes/changePresentation';
import { formatUserFacingError } from '@/domain/format/errors';
import { shortHash } from '@/domain/format/formatters';
import type { ItemStatus } from '@/domain/format/itemStatus';
import { getBranchNameError, normalizeBranchName } from '@/domain/project/branchName';
import { describePullRequestCheck, isEmptyPullRequestCheck } from '@/domain/project/checks';
import { communityLocation } from '@/domain/project/community';
import type { PullRequestActivity } from '@/domain/project/pullRequestActivity';
import { pullRequestChanges } from '@/domain/project/pullRequestChanges';
import type { MergeChoiceDecision } from '@/domain/project/pullRequestMergeReview';
import {
  getProjectIdHistoryPath,
  getProjectIdRepoPath,
  pullRequestsHref,
} from '@/domain/project/repoPath';
import { REVIEW_STATES } from '@/domain/project/reviews';
import { prReportHref } from '@/domain/project/runNavigation';
import { useActorName } from '@/hooks/accounts/useActorLabel';
import { PR_LIST_FRESH_MS, pullRequestListKey } from '@/hooks/projects/usePrefetchPullRequestList';
import { useProjectOriginal, useSendToOriginal } from '@/hooks/projects/useProjectOriginal';
import type {
  ApiProjectPullRequest,
  ApiProjectPullRequestActivity,
  ApiProjectPullRequestCompareCandidate,
  ApiProjectPullRequestDetail,
} from '@/hooks/projects/useProjectPullRequestsApi';
import { useProjectPullRequestsApi } from '@/hooks/projects/useProjectPullRequestsApi';
import { usePullRequestChangePreview } from '@/hooks/projects/usePullRequestChangePreview';
import { usePullRequestReading } from '@/hooks/projects/usePullRequestReading';
import { useNavigationReadyTiming } from '@/hooks/shared/useNavigationReadyTiming';
import { invalidateQueries, useQuery } from '@/hooks/shared/useQuery';
import { useSessionReadEpoch, useSessionUserId } from '@/hooks/shared/useSession';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import { cn } from '@/utils/cn';
import { DeleteBranch } from './DeleteBranch';
import { FirstPullRequest } from './FirstPullRequest';
import createStyles from './ProjectReviewsCreate.module.css';
import detailStyles from './ProjectReviewsDetail.module.css';
import listStyles from './ProjectReviewsList.module.css';
import { PullRequestActivityPanel } from './PullRequestActivityPanel';
import { PullRequestByline } from './PullRequestByline';
import { PullRequestChangePreview, previewChanges } from './PullRequestChangePreview';
import { type PullRequestCheck, PullRequestChecksPanel } from './PullRequestChecksPanel';
import { PullRequestClose, PullRequestReopen } from './PullRequestClose';
import type { CommentActions } from './PullRequestComments';
import { PullRequestFinishActions } from './PullRequestFinishActions';
import {
  type MergeDecisionSaveState,
  type MergeResolutionProgress,
  type MergeReviewLoadState,
  PullRequestMergeReviewPanel,
  type PullRequestMergeReviewPanelProps,
} from './PullRequestMergeReviewPanel';
import { PullRequestOverview } from './PullRequestOverview';
import { PullRequestTitle } from './PullRequestTitle';

type PullRequestStatus = 'draft' | 'open' | 'checking' | 'ready' | 'blocked' | 'merged' | 'closed';
type PullRequestListMode = 'open' | 'merged' | 'closed';
type PullRequestView = 'list' | 'create' | 'detail';
type PullRequestDetailTab = (typeof PR_DETAIL_TABS)[number];
type PullRequestCompareStatus = ApiProjectPullRequestCompareCandidate['status'];
const PR_LIST_MODES = ['open', 'merged', 'closed'] as const;
const PR_DETAIL_TABS = ['overview', 'structured-diff', 'checks', 'activity'] as const;

interface ProjectPullRequest {
  id: string;
  number: number;
  title: string;
  description: string;
  sourceBranch: string;
  targetBranch: string;
  sourceCommitId: string;
  targetBaseCommitId: string;
  mergeDraftId?: string;
  checkedDecisionRevision?: number;
  mergeCommitId?: string;
  status: PullRequestStatus;
  readinessCurrent?: boolean;
  needsAnotherReviewer?: boolean;
  currentHeads?: ApiProjectPullRequestDetail['current_heads'];
  comments?: ApiProjectPullRequestDetail['comments'];
  checkStates?: ApiProjectPullRequest['check_states'];
  requiredAction?: { kind: 'schema_migration'; branch: string } | null;
  author: string;
  authorKind?: 'human' | 'agent' | 'service';
  steward?: string;
  reviewOwner?: string;
  workspace?: string;
  releaseLane?: string;
  linkedWork?: string;
  updatedAt: string;
  updatedAtIso?: string;
  checks?: PullRequestCheck[];
  /** Every recorded check, also one that is not listed. A merge confirms exactly these. */
  checkIds?: string[];
  activity?: PullRequestActivity[];
  diffSummary?: PullRequestDiffSummary;
}

function decisionsCanUnblock(pr: ProjectPullRequest) {
  return (
    pr.status === 'blocked' &&
    Boolean(pr.checks?.length) &&
    pr.checks?.every(
      (check) =>
        check.kind === 'conflict_resolution' || ['passed', 'warning'].includes(check.status)
    )
  );
}

interface PullRequestDiffSummary {
  changedNodes: number;
  yopsOperations: number;
  outputImpacts: number;
  sourceRefs: number;
}

interface PullRequestCompareCandidate {
  id: string;
  branch: string;
  baseBranch: string;
  title: string;
  description: string;
  headCommitId: string;
  baseCommitId: string | null;
  mergeBaseCommitId?: string | null;
  sourceNumber?: string;
  targetNumber?: string;
  ancestorNumber?: string;
  updatedAt: string;
  aheadBy: number | null;
  behindBy: number | null;
  yopsChanges: number | null;
  changedNodes: number | null;
  outputImpacts: number | null;
  sourceRefs: number | null;
  schema: string;
  status: PullRequestCompareStatus;
  statusLabel: string;
  openPullRequestNumber: number | null;
}

const DETAIL_TABS: Array<{ id: PullRequestDetailTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'structured-diff', label: 'Changes' },
  { id: 'checks', label: 'Checks' },
  { id: 'activity', label: 'Activity' },
];

function toProjectPullRequest(api: ApiProjectPullRequest): ProjectPullRequest {
  return {
    author: api.author_id,
    authorKind: api.author_kind,
    checkStates: api.check_states,
    description: api.description,
    id: api.id,
    linkedWork: api.linked_work ?? undefined,
    mergeCommitId: api.merge_commit_id ?? undefined,
    mergeDraftId: api.merge_draft_id ?? undefined,
    number: api.number,
    releaseLane: api.release_lane_id ?? undefined,
    reviewOwner: api.review_owner_id ?? undefined,
    sourceBranch: api.source_branch,
    sourceCommitId: api.source_commit_id,
    status: api.status,
    readinessCurrent: api.readiness_current,
    needsAnotherReviewer: api.needs_another_reviewer,
    steward: api.steward_id ?? undefined,
    targetBaseCommitId: api.target_base_commit_id,
    targetBranch: api.target_branch,
    title: api.title,
    updatedAt: new Date(api.updated_at).toLocaleString(),
    updatedAtIso: api.updated_at,
    workspace: api.workspace_id ?? undefined,
  };
}

const ACTIVITY_LABELS: Record<ApiProjectPullRequestActivity['type'], string> = {
  created: 'Opened',
  title_updated: 'Title updated',
  description_updated: 'Description updated',
  status_changed: 'Status changed',
  checks_reran: 'Checked',
  commented: 'Commented',
  comment_answered: 'Comment answered',
  copy_sent: 'Changes sent from a copy',
  comment_resolved: 'Comment resolved',
  comment_reopened: 'Comment unresolved',
  base_updated: 'Reviewed versions updated',
  merged: 'Merged',
  closed: 'Closed',
  reopened: 'Reopened',
};

function toProjectPullRequestDetail(api: ApiProjectPullRequestDetail): ProjectPullRequest {
  const checked = [...api.activity]
    .reverse()
    .find((event) => event.type === 'checks_reran')?.details;
  // A saved choice can change while both branch heads stay the same.
  const checkedDecisionRevision =
    api.merge_draft_id &&
    checked?.merge_draft_id === api.merge_draft_id &&
    checked.source_commit_id === api.source_commit_id &&
    checked.target_commit_id === api.target_base_commit_id &&
    typeof checked.decision_revision === 'number'
      ? checked.decision_revision
      : undefined;
  return {
    ...toProjectPullRequest(api),
    comments: api.comments,
    checkedDecisionRevision,
    requiredAction: api.required_action,
    currentHeads: api.current_heads,
    activity: api.activity.map((item) => ({
      actor: item.actor_id,
      kind: item.type,
      createdAtIso: item.created_at,
      ...(item.details ? { audit: item.details } : {}),
      detail: item.message,
      id: item.id,
      label: ACTIVITY_LABELS[item.type] ?? item.type,
    })),
    checkIds: api.checks.map((check) => check.id),
    checks: api.checks
      .filter((check) => check.status !== 'passed' || !isEmptyPullRequestCheck(check.message ?? ''))
      .map((check) => ({
        kind: check.kind,
        completedAt: check.completed_at,
        detail: describePullRequestCheck(check.message ?? 'No additional details.'),
        id: check.id,
        label: check.title,
        status: check.status,
      })),
    diffSummary: {
      changedNodes: api.diff_summary.changed_nodes,
      outputImpacts: api.diff_summary.output_impacts,
      sourceRefs: api.diff_summary.source_refs,
      yopsOperations: api.diff_summary.yops_operations,
    },
  };
}

function toCompareCandidate(
  api: ApiProjectPullRequestCompareCandidate
): PullRequestCompareCandidate {
  return {
    aheadBy: api.ahead_by,
    baseBranch: api.base_branch,
    baseCommitId: api.base_commit_id,
    mergeBaseCommitId: api.merge_base_commit_id ?? null,
    sourceNumber: api.head_commit_number,
    targetNumber: api.base_commit_number,
    ancestorNumber: api.merge_base_commit_number,
    behindBy: api.behind_by,
    branch: api.branch,
    changedNodes: api.changed_nodes,
    description: api.description,
    headCommitId: api.head_commit_id,
    id: api.id,
    openPullRequestNumber: api.open_pull_request_number,
    outputImpacts: api.output_impacts,
    schema: api.schema,
    sourceRefs: api.source_refs,
    status: api.status,
    statusLabel: api.status_label,
    title: api.title,
    updatedAt: new Date(api.updated_at).toLocaleString(),
    yopsChanges: api.yops_changes,
  };
}

type CommandProblem = { message: string; denied?: boolean };
function commandProblem(error: unknown, action: 'close' | 'merge'): CommandProblem {
  const message = error instanceof Error ? error.message : `Unable to ${action} this pull request.`;
  if (
    error &&
    typeof error === 'object' &&
    'code' in error &&
    ['FORBIDDEN', 'TRANSITION_SCOPE_DENIED', 'TRANSITION_PROJECT_SCOPE_DENIED'].includes(
      String(error.code)
    )
  ) {
    return {
      denied: true,
      message:
        message +
        ` Ask someone with ${action === 'merge' ? 'merge access on the target branch' : 'project edit access'} to finish, or refresh after permissions change.`,
    };
  }
  return { message };
}

function resultCommitHref(pr: ProjectPullRequest, projectId: string, repositoryPath?: string) {
  if (pr.status !== 'merged' || !pr.mergeCommitId) return undefined;
  return getProjectIdHistoryPath(projectId, {
    repositoryPath,
    branch: pr.targetBranch,
    commit: pr.mergeCommitId,
    returnTo: pullRequestsHref(
      projectId,
      repositoryPath || getProjectIdRepoPath(projectId),
      pr.number,
      'overview'
    ),
  });
}

export function ProjectReviewsTab({
  projectId,
  canEdit = true,
  repositoryPath,
  initialPullRequestNumber,
  startNew = false,
  startFrom,
  startIntoOriginal = false,
  reviewSource,
  initialDetailTab,
  initialCheckId,
  onDetailTabChange,
  onPullRequestNumberChange,
}: {
  projectId: string;
  canEdit?: boolean;
  repositoryPath?: string;
  initialPullRequestNumber?: number;
  /** Open the form for a new pull request instead of the list. */
  startNew?: boolean;
  /** The branch that the new pull request brings in. */
  startFrom?: string;
  /** Send the changes of this copy to the project it came from. */
  startIntoOriginal?: boolean;
  reviewSource?: string | null;
  initialDetailTab?: string;
  initialCheckId?: string;
  onDetailTabChange?: (tab: PullRequestDetailTab) => void;
  onPullRequestNumberChange?: (number?: number) => void;
}) {
  const {
    closePullRequest: closeProjectPullRequest,
    commentOn,
    resolveComment,
    createPullRequest: createProjectPullRequest,
    editPullRequest: editProjectPullRequest,
    fetchCompareCandidates,
    fetchMergeReview,
    fetchPullRequest: fetchProjectPullRequest,
    fetchPullRequests,
    mergePullRequest: mergeProjectPullRequest,
    reopenPullRequest: reopenProjectPullRequest,
    rerunReadiness: rerunProjectPullRequestReadiness,
    saveMergeDecision,
  } = useProjectPullRequestsApi();
  const [pullRequests, setPullRequests] = useState<ProjectPullRequest[]>([]);
  const [openRowId, setOpenRowId] = useState<string>();
  const listId = useId();
  const searchInput = useRef<HTMLInputElement>(null);
  const [baseBranches, setBaseBranches] = useState<string[]>([]);
  const [compareCandidates, setCompareCandidates] = useState<PullRequestCompareCandidate[]>([]);
  const scope = { projectId };
  const {
    value: mode,
    select: selectMode,
    show: showMode,
  } = useViewPreference({
    key: 't3x.pr-list',
    scope,
    options: PR_LIST_MODES,
    defaultValue: 'open',
  });
  const status = useViewPreference({
    key: 't3x.pr-status',
    scope,
    options: ['all', 'draft', 'open', 'checking', 'ready', 'blocked'],
    defaultValue: 'all',
  });
  const statusFilter = mode === 'open' ? status.value : 'all';
  const [view, setView] = useState<PullRequestView>(
    initialPullRequestNumber ? 'detail' : startNew && canEdit ? 'create' : 'list'
  );
  const [selectedId, setSelectedId] = useState('');
  // The former merge tab now lives in Changes.
  const requestedTab =
    initialDetailTab === 'merge'
      ? 'structured-diff'
      : PR_DETAIL_TABS.find((tab) => tab === initialDetailTab);
  const {
    value: preferredDetailTab,
    select: rememberDetailTab,
    hasPreference: hasPreferredDetailTab,
  } = useViewPreference({
    key: 't3x.pr-detail',
    scope,
    options: PR_DETAIL_TABS,
    defaultValue: 'structured-diff',
  });
  const [detailTab, setDetailTab] = useState<PullRequestDetailTab>(requestedTab ?? 'overview');
  useEffect(() => {
    if (requestedTab) setDetailTab(requestedTab);
  }, [requestedTab]);
  useEffect(() => {
    if (!requestedTab && hasPreferredDetailTab) setDetailTab(preferredDetailTab);
  }, [requestedTab, preferredDetailTab, hasPreferredDetailTab]);
  const [query, setQuery] = useState('');
  const [listQuery, setListQuery] = useState('');
  const searchTerm = query.trim();
  useEffect(() => {
    if (searchTerm === listQuery) return;
    const timer = window.setTimeout(() => setListQuery(searchTerm), 250);
    return () => window.clearTimeout(timer);
  }, [listQuery, searchTerm]);
  const userId = useSessionUserId();
  const readEpoch = useSessionReadEpoch();
  const listPrefix = `project-pull-request-pages:${projectId}`;
  const listScope = JSON.stringify([userId, projectId, mode, statusFilter, listQuery]);
  const [path, setPath] = useState<{ scope: string; cursors: number[] }>();
  const cursors = path?.scope === listScope ? path.cursors : [];
  const [listVersion, setListVersion] = useState(0);
  const everLoaded = useRef(false);
  const listRead = useQuery({
    enabled: view === 'list',
    queryKey: pullRequestListKey(
      projectId,
      mode,
      statusFilter,
      listQuery,
      cursors.at(-1),
      listVersion
    ),
    staleTime: PR_LIST_FRESH_MS,
    queryFn: (signal) =>
      fetchPullRequests(projectId, {
        limit: 20,
        before: cursors.at(-1),
        status: mode === 'open' ? 'active' : 'merged',
        state: mode === 'open' ? (statusFilter === 'all' ? undefined : statusFilter) : mode,
        query: listQuery || undefined,
        signal,
      }),
  });
  const listLoading = listRead.isLoading || searchTerm !== listQuery;
  const listError = listRead.error?.message;
  const displayScope = JSON.stringify([
    userId,
    readEpoch,
    projectId,
    mode,
    statusFilter,
    listVersion,
  ]);
  const [previousPage, setPreviousPage] = useState<{
    scope: string;
    data: NonNullable<typeof listRead.data>;
  }>();
  useEffect(() => {
    if (listRead.data && !listRead.isLoading && !listRead.error) {
      setPreviousPage({ scope: displayScope, data: listRead.data });
    }
  }, [displayScope, listRead.data, listRead.error, listRead.isLoading]);
  const displayPage =
    listRead.data ??
    (listLoading && !listError && previousPage?.scope === displayScope ? previousPage.data : null);
  const page = listRead.data?.page;
  useNavigationReadyTiming(
    'reviews',
    Boolean(view === 'list' && !listLoading && !listError && listRead.data)
  );

  function invalidateList() {
    invalidateQueries(listPrefix);
    setListVersion((version) => version + 1);
    setPath(undefined);
  }
  const [justMerged, setJustMerged] = useState<string>();
  const [detailGeneration, refreshComparison] = useState(0);
  const [closeError, setCloseError] = useState<CommandProblem | null>(null);
  const [closingId, setClosingId] = useState<string | null>(null);
  const [mergeError, setMergeError] = useState<CommandProblem | null>(null);
  const [mergingId, setMergingId] = useState<string | null>(null);
  const [readinessError, setReadinessError] = useState<string | null>(null);
  const [rerunningId, setRerunningId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [comparisonStale, setComparisonStale] = useState(false);
  const editedCreateFields = useRef({ title: false, description: false });
  const [compareRefreshKey, setCompareRefreshKey] = useState(0);
  const [detailLoadingId, setDetailLoadingId] = useState<string | null>(null);
  /** A late answer must not end the loading of the pull request that was opened after it. */
  const finishDetail = (id: string) =>
    setDetailLoadingId((current) => (current === id ? null : current));
  const [detailError, setDetailError] = useState<string | null>(null);
  const [createForm, setCreateForm] = useState({
    title: '',
    description: '',
    sourceBranch: '',
    targetBranch: 'main',
  });
  const [apiError, setApiError] = useState<string | null>(null);
  const [intoOriginal, setIntoOriginal] = useState(startIntoOriginal || !startFrom);
  const original = useProjectOriginal(projectId, { enabled: canEdit && view === 'create' });
  const originalName = original.data?.name;
  const [conflictDecision, setConflictDecision] = useState<MergeChoiceDecision | null>(null);
  const [conflictProgress, setConflictProgress] = useState<MergeResolutionProgress | null>(null);
  const [resolutionError, setResolutionError] = useState<string | null>(null);
  const handleResolutionChange = useCallback(
    (decision: MergeChoiceDecision | null, progress: MergeResolutionProgress) => {
      setConflictDecision(decision);
      setConflictProgress(progress);
    },
    []
  );
  const openedDeepLink = useRef<string | null>(null);

  useEffect(() => {
    const key = initialPullRequestNumber ? `${projectId}:${initialPullRequestNumber}` : null;
    if (openedDeepLink.current === key) return;
    openedDeepLink.current = key;
    if (!key || !initialPullRequestNumber) {
      setView('list');
      setDetailError(null);
      return;
    }
    let cancelled = false;
    setDetailError(null);
    setSelectedId('');
    setView('detail');
    setDetailLoadingId(key);
    fetchProjectPullRequest(projectId, initialPullRequestNumber)
      .then((detail) => {
        if (cancelled) return;
        const mapped = toProjectPullRequestDetail(detail);
        setPullRequests((items) => [
          mapped,
          ...items.filter((item) => item.number !== mapped.number),
        ]);
        setSelectedId(mapped.id);
      })
      .catch((err) => {
        if (!cancelled)
          setDetailError(
            err instanceof Error ? err.message : 'Could not load pull request details.'
          );
      })
      .finally(() => {
        if (!cancelled) setDetailLoadingId(null);
      });
    return () => {
      cancelled = true;
      if (openedDeepLink.current === key) openedDeepLink.current = null;
    };
  }, [fetchProjectPullRequest, initialPullRequestNumber, projectId]);

  useEffect(() => {
    const data = listRead.data;
    if (!data) return;
    everLoaded.current = true;
    setPullRequests((current) => {
      const listed = data.pull_requests.map((item) => {
        const previous = current.find((entry) => entry.number === item.number);
        return previous?.checks &&
          previous.id === item.id &&
          previous.status === item.status &&
          previous.sourceCommitId === item.source_commit_id &&
          previous.targetBaseCommitId === item.target_base_commit_id &&
          previous.readinessCurrent === item.readiness_current &&
          previous.updatedAtIso === item.updated_at
          ? previous
          : toProjectPullRequest(item);
      });
      const selected = current.find((entry) => entry.id === selectedId && entry.checks);
      return selected && !listed.some((entry) => entry.id === selected.id)
        ? [selected, ...listed]
        : listed;
    });
  }, [listRead.data, selectedId]);

  useEffect(() => {
    if (view !== 'create') return;

    let cancelled = false;
    setApiError(null);
    setCompareCandidates([]);
    setCompareError(null);
    setCompareLoading(true);
    fetchCompareCandidates(projectId, createForm.targetBranch)
      .then((data) => {
        if (cancelled) return;
        setComparisonStale(false);
        setBaseBranches(data.base_branches);
        if (!data.base_branches.includes(createForm.targetBranch)) {
          const nextBaseBranch = data.base_branches[0];
          setCompareCandidates([]);
          if (nextBaseBranch) {
            setCreateForm((form) => ({
              ...form,
              sourceBranch: '',
              targetBranch: nextBaseBranch,
            }));
          }
          return;
        }
        const mappedCandidates = data.compare_branches.map(toCompareCandidate);
        setCompareCandidates(mappedCandidates);
      })
      .catch((err) => {
        if (!cancelled) {
          setCompareError(
            err instanceof Error ? err.message : 'Could not load comparable branches'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setCompareLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [compareRefreshKey, createForm.targetBranch, fetchCompareCandidates, projectId, view]);

  useEffect(() => {
    const refreshForProject = (payload: unknown) => {
      if (!payload || typeof payload !== 'object') return;
      if (!('projectId' in payload) || payload.projectId !== projectId) return;
      setCompareRefreshKey((key) => key + 1);
    };
    const handleWindowCommit = (event: Event) => {
      refreshForProject((event as CustomEvent<unknown>).detail);
    };
    const handleWindowFocus = (event: FocusEvent) => {
      if (event.target !== window) return;
      setCompareRefreshKey((key) => key + 1);
    };

    window.addEventListener('t3x:commit-created', handleWindowCommit);
    window.addEventListener('focus', handleWindowFocus);

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel('t3x-commits');
      channel.onmessage = (event: MessageEvent<unknown>) => refreshForProject(event.data);
    }

    return () => {
      window.removeEventListener('t3x:commit-created', handleWindowCommit);
      window.removeEventListener('focus', handleWindowFocus);
      channel?.close();
    };
  }, [projectId]);

  const openPullRequests = pullRequests.filter((item) =>
    ['draft', 'open', 'checking', 'ready', 'blocked'].includes(item.status)
  );
  const closedPullRequests = pullRequests.filter((item) => item.status === 'closed');
  const mergedPullRequests = pullRequests.filter((item) => item.status === 'merged');
  const selectedPullRequest = pullRequests.find((item) => item.id === selectedId);

  const visiblePullRequests = useMemo(() => {
    if (displayPage?.page) {
      return displayPage.pull_requests.map(toProjectPullRequest);
    }
    const source =
      mode === 'open'
        ? openPullRequests
        : mode === 'merged'
          ? mergedPullRequests
          : closedPullRequests;
    const normalized = query.toLowerCase().trim();
    return source.filter((item) => {
      if (mode === 'open' && statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!normalized) return true;
      if (/^#\d+$/.test(normalized)) return item.number === Number(normalized.slice(1));
      if (normalized === String(item.number)) return true;
      return [
        item.title,
        item.description,
        item.sourceBranch,
        item.targetBranch,
        item.author,
        item.reviewOwner,
        item.steward,
        item.workspace,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(normalized);
    });
  }, [
    closedPullRequests,
    displayPage,
    mergedPullRequests,
    mode,
    openPullRequests,
    pullRequests,
    query,
    statusFilter,
  ]);
  const actorName = useActorName(
    visiblePullRequests.map((pr) => pr.author),
    projectId
  );

  const counts = page?.state_counts ?? {
    open: openPullRequests.length,
    merged: mergedPullRequests.length,
    closed: closedPullRequests.length,
  };
  const listCount = counts[mode];
  const hasAnyPullRequests = counts.open + counts.merged + counts.closed > 0;
  const hasListFilters = Boolean(query.trim()) || (mode === 'open' && statusFilter !== 'all');
  const listUnavailable = listLoading || Boolean(listError);
  const filterUnavailable = Boolean(!everLoaded.current && listUnavailable);
  const changeListMode = (nextMode: PullRequestListMode) => {
    selectMode(nextMode);
    status.show();
  };
  const clearListFilters = () => {
    setQuery('');
    status.select('all');
    searchInput.current?.focus();
  };

  const visibleCompareCandidates = useMemo(
    () =>
      compareCandidates.filter(
        (candidate) =>
          candidate.baseBranch === createForm.targetBranch &&
          candidate.branch !== createForm.targetBranch
      ),
    [compareCandidates, createForm.targetBranch]
  );
  const availableCompareCandidates = useMemo(
    () =>
      visibleCompareCandidates.filter(
        (candidate) => candidate.status === 'ready' && (candidate.aheadBy ?? 0) > 0
      ),
    [visibleCompareCandidates]
  );
  const selectedCompareCandidate =
    visibleCompareCandidates.find(
      (candidate) =>
        candidate.branch === createForm.sourceBranch &&
        candidate.baseBranch === createForm.targetBranch
    ) ??
    (createForm.sourceBranch
      ? undefined
      : visibleCompareCandidates.find((candidate) => candidate.branch === startFrom)) ??
    availableCompareCandidates[0] ??
    visibleCompareCandidates[0] ??
    null;
  const canCreatePullRequest = Boolean(
    !compareLoading &&
      !compareError &&
      !comparisonStale &&
      selectedCompareCandidate?.status === 'ready' &&
      Boolean(selectedCompareCandidate.baseCommitId) &&
      (selectedCompareCandidate.aheadBy ?? 0) > 0 &&
      selectedCompareCandidate.branch === createForm.sourceBranch &&
      selectedCompareCandidate.baseBranch === createForm.targetBranch
  );

  useEffect(() => {
    if (view !== 'create') return;
    if (!selectedCompareCandidate || selectedCompareCandidate.branch === createForm.sourceBranch) {
      return;
    }

    setCreateForm((form) => ({
      ...form,
      description: editedCreateFields.current.description
        ? form.description
        : selectedCompareCandidate.description,
      sourceBranch: selectedCompareCandidate.branch,
      targetBranch: selectedCompareCandidate.baseBranch,
      title: editedCreateFields.current.title ? form.title : selectedCompareCandidate.title,
    }));
  }, [createForm.sourceBranch, selectedCompareCandidate, view]);

  const openPullRequest = (pullRequest: ProjectPullRequest, refresh = false) => {
    setJustMerged(undefined);
    setCloseError(null);
    setMergeError(null);
    setReadinessError(null);
    setDetailError(null);
    setConflictDecision(null);
    setConflictProgress(null);
    setResolutionError(null);
    // Conflicts are decided in Changes, so a blocked pull request opens there.
    if (!refresh)
      setDetailTab(
        hasPreferredDetailTab || pullRequest.status === 'blocked' ? preferredDetailTab : 'overview'
      );

    if (!refresh && onPullRequestNumberChange) {
      // The route loads the full record. A list row cannot authorize detail actions.
      onPullRequestNumberChange(pullRequest.number);
      return;
    }
    setSelectedId(pullRequest.id);
    setView('detail');

    setDetailLoadingId(pullRequest.id);
    fetchProjectPullRequest(projectId, pullRequest.number)
      .then((detail) => {
        const mapped = toProjectPullRequestDetail(detail);
        setPullRequests((items) => items.map((item) => (item.id === mapped.id ? mapped : item)));
        if (refresh) refreshComparison((epoch) => epoch + 1);
      })
      .catch((err) => {
        setDetailError(err instanceof Error ? err.message : 'Could not load pull request details.');
      })
      .finally(() => finishDetail(pullRequest.id));
  };

  const openExistingPullRequest = (number: number) => {
    const existing = pullRequests.find((item) => item.number === number);
    if (existing) {
      openPullRequest(existing);
      return;
    }
    if (onPullRequestNumberChange) {
      onPullRequestNumberChange(number);
      return;
    }

    setSelectedId('');
    setCloseError(null);
    setMergeError(null);
    setReadinessError(null);
    setConflictDecision(null);
    setConflictProgress(null);
    setResolutionError(null);
    setDetailError(null);
    setDetailLoadingId(`pr-${number}`);
    setDetailTab(preferredDetailTab);
    setView('detail');
    fetchProjectPullRequest(projectId, number)
      .then((detail) => {
        const mapped = toProjectPullRequestDetail(detail);
        setPullRequests((items) => [mapped, ...items.filter((item) => item.number !== number)]);
        setSelectedId(mapped.id);
      })
      .catch((err) => {
        setDetailError(err instanceof Error ? err.message : 'Could not load pull request details.');
      })
      .finally(() => finishDetail(`pr-${number}`));
  };

  const markCompareCandidateOpened = (
    sourceBranch: string,
    targetBranch: string,
    number: number
  ) => {
    setCompareCandidates((items) =>
      items.map((candidate) =>
        candidate.branch === sourceBranch && candidate.baseBranch === targetBranch
          ? {
              ...candidate,
              openPullRequestNumber: number,
              status: 'already_open',
              statusLabel: `PR #${number} already open`,
            }
          : candidate
      )
    );
  };

  const createPullRequest = () => {
    if (!canCreatePullRequest || creating || !selectedCompareCandidate?.baseCommitId) return;

    setCreating(true);
    setApiError(null);
    createProjectPullRequest(projectId, {
      description: createForm.description,
      expected_source_commit_id: selectedCompareCandidate.headCommitId,
      expected_target_commit_id: selectedCompareCandidate.baseCommitId,
      source_branch: selectedCompareCandidate.branch,
      target_branch: selectedCompareCandidate.baseBranch,
      title: createForm.title.trim() || 'Untitled pull request',
    })
      .then((created) => {
        editedCreateFields.current = { title: false, description: false };
        const mapped = toProjectPullRequestDetail(created);
        setPullRequests((items) => [mapped, ...items]);
        invalidateList();
        markCompareCandidateOpened(mapped.sourceBranch, mapped.targetBranch, mapped.number);
        showMode('open');
        openPullRequest(mapped);
      })
      .catch((err) => {
        if (
          err instanceof Error &&
          'code' in err &&
          (err.code === 'PULL_REQUEST_BRANCH_HEAD_CHANGED' ||
            err.code === 'PULL_REQUEST_ALREADY_EXISTS')
        ) {
          setComparisonStale(true);
        }
        setApiError(err instanceof Error ? err.message : 'Could not create pull request');
      })
      .finally(() => {
        setCreating(false);
      });
  };

  /** The page stays, and now says who finished it, when and in which commit. */
  const showFinishedPullRequest = (finished: ProjectPullRequest) => {
    invalidateList();
    setPullRequests((items) =>
      items.map((item) =>
        item.id === finished.id || item.number === finished.number ? finished : item
      )
    );
    setJustMerged(finished.status === 'merged' ? finished.id : undefined);
    setDetailTab('overview');
    setCloseError(null);
    setMergeError(null);
    setReadinessError(null);
  };

  const canMergePullRequest = (pullRequest: ProjectPullRequest) =>
    pullRequest.readinessCurrent !== false &&
    !pullRequest.requiredAction &&
    (conflictProgress?.unresolved ?? 0) === 0 &&
    (pullRequest.status === 'ready' ||
      (pullRequest.status === 'blocked' &&
        conflictDecision !== null &&
        decisionsCanUnblock(pullRequest)));

  const mergePullRequest = (pullRequest: ProjectPullRequest, revision?: number) => {
    if (
      !canEdit ||
      !canMergePullRequest(pullRequest) ||
      mergingId ||
      closingId ||
      !pullRequest.mergeDraftId ||
      revision === undefined
    )
      return;

    setMergingId(pullRequest.id);
    setMergeError(null);

    mergeProjectPullRequest(projectId, {
      expected_review: {
        draft_id: pullRequest.mergeDraftId!,
        decision_revision: revision!,
        check_ids: pullRequest.checkIds ?? [],
      },
      expected_source_commit_id: pullRequest.sourceCommitId,
      expected_target_commit_id: pullRequest.targetBaseCommitId,
      number: pullRequest.number,
      ...(conflictDecision ? { decisions: conflictDecision } : {}),
    })
      .then((merged) => {
        showFinishedPullRequest(toProjectPullRequestDetail(merged));
      })
      .catch((err) => {
        setMergeError(commandProblem(err, 'merge'));
      })
      .finally(() => {
        setMergingId(null);
      });
  };

  const closePullRequest = (pullRequest: ProjectPullRequest) => {
    if (!canEdit || ['merged', 'closed'].includes(pullRequest.status) || closingId || mergingId)
      return;

    setClosingId(pullRequest.id);
    setCloseError(null);

    closeProjectPullRequest(projectId, { number: pullRequest.number })
      .then((closed) => {
        showFinishedPullRequest(toProjectPullRequest(closed));
      })
      .catch((err) => {
        setCloseError(commandProblem(err, 'close'));
      })
      .finally(() => {
        setClosingId(null);
      });
  };

  const showUpdated = (updated: ApiProjectPullRequestDetail) => {
    const mapped = toProjectPullRequestDetail(updated);
    invalidateList();
    setPullRequests((items) => items.map((item) => (item.id === mapped.id ? mapped : item)));
  };

  /** A comment changes nothing else, so the review beside it stays as it is, with its open rows. */
  const showComments = (updated: ApiProjectPullRequestDetail, id: string) => {
    const { comments, activity } = toProjectPullRequestDetail(updated);
    setPullRequests((items) =>
      items.map((item) => (item.id === id ? { ...item, comments, activity } : item))
    );
  };

  const editPullRequest = async (
    { number }: ProjectPullRequest,
    words: { title: string; description: string }
  ) => showUpdated(await editProjectPullRequest(projectId, { number, ...words }));

  const reopenPullRequest = async ({ number }: ProjectPullRequest) => {
    showUpdated(await reopenProjectPullRequest(projectId, { number }));
    setConflictDecision(null);
    setConflictProgress(null);
    showMode('open');
  };

  const rerunReadiness = (pullRequest: ProjectPullRequest) => {
    if (
      !canEdit ||
      !['draft', 'open', 'ready', 'blocked'].includes(pullRequest.status) ||
      rerunningId
    )
      return;
    setMergeError(null);
    setCloseError(null);

    setRerunningId(pullRequest.id);
    setReadinessError(null);

    rerunProjectPullRequestReadiness(projectId, { number: pullRequest.number })
      .then((updated) => {
        const mapped = toProjectPullRequestDetail(updated);
        invalidateList();
        setPullRequests((items) => items.map((item) => (item.id === mapped.id ? mapped : item)));
        setConflictDecision(null);
        setConflictProgress(null);
      })
      .catch((err) => {
        setReadinessError(
          err instanceof Error ? err.message : 'Could not rerun pull request readiness.'
        );
      })
      .finally(() => {
        setRerunningId(null);
      });
  };

  const firstPullRequest = (
    <div className={listStyles.listFrame}>
      <FirstPullRequest
        key={JSON.stringify([userId, readEpoch, projectId, compareRefreshKey])}
        projectId={projectId}
        base={repositoryPath ?? getProjectIdRepoPath(projectId)}
        canEdit={canEdit}
        preferredBase={createForm.targetBranch}
        onCompare={(targetBranch) => {
          setApiError(null);
          setCreateForm((form) => ({ ...form, targetBranch }));
          setView('create');
        }}
      />
    </div>
  );

  const onlyOneBranch = baseBranches.length === 1 && !compareCandidates.length;
  // A copy can also send its changes to the project it came from.
  if (
    view === 'create' &&
    originalName &&
    original.data &&
    (intoOriginal || (onlyOneBranch && !compareLoading && !compareError))
  ) {
    return (
      <PullRequestIntoOriginal
        projectId={projectId}
        repositoryPath={repositoryPath}
        originalName={originalName}
        mainHasChanges={original.data.changes > 0}
        startFrom={startFrom}
        ownBranches={baseBranches.filter((branch) => branch !== 'main')}
        onBack={() => setView('list')}
        onChooseOwn={() => setIntoOriginal(false)}
      />
    );
  }
  if (view === 'create' && original.isLoading && (startIntoOriginal || onlyOneBranch)) {
    return <output className={listStyles.page}>Comparing with the original…</output>;
  }
  // With one branch there is nothing to compare, so the form would only be a dead end.
  if (view === 'create' && !compareLoading && !compareError && onlyOneBranch) {
    return (
      <section className={listStyles.listPage}>
        <PageTitle title="New pull request" />
        {firstPullRequest}
      </section>
    );
  }

  if (view === 'create') {
    return (
      <PullRequestCreateView
        comparisonStale={comparisonStale}
        projectId={projectId}
        repositoryPath={repositoryPath}
        baseBranches={baseBranches}
        canCreate={canCreatePullRequest}
        candidates={visibleCompareCandidates}
        compareError={compareError}
        compareLoading={compareLoading}
        creating={creating}
        error={apiError}
        form={createForm}
        onBack={() => setView('list')}
        onChange={(next) => {
          if (next.title !== createForm.title) editedCreateFields.current.title = true;
          if (next.description !== createForm.description) {
            editedCreateFields.current.description = true;
          }
          setCreateForm(next);
        }}
        onSelectCandidate={(candidate) => {
          setCreateForm((form) => ({
            description: editedCreateFields.current.description
              ? form.description
              : candidate.description,
            sourceBranch: candidate.branch,
            targetBranch: candidate.baseBranch,
            title: editedCreateFields.current.title ? form.title : candidate.title,
          }));
        }}
        onSuggestTitle={(title) => {
          if (!editedCreateFields.current.title) setCreateForm((form) => ({ ...form, title }));
        }}
        onOpenExisting={openExistingPullRequest}
        onCreate={createPullRequest}
        onRefresh={() => setCompareRefreshKey((key) => key + 1)}
        selectedCandidate={selectedCompareCandidate}
      />
    );
  }

  if (view === 'detail' && !selectedPullRequest && detailLoadingId) {
    return <output className={listStyles.page}>Loading pull request…</output>;
  }

  if (view === 'detail' && !selectedPullRequest && detailError) {
    return (
      <section className={listStyles.page}>
        <p role="alert">{detailError}</p>
        <button
          onClick={() => {
            onPullRequestNumberChange?.(undefined);
            setView('list');
          }}
          type="button"
        >
          Back to pull requests
        </button>
      </section>
    );
  }

  if (view === 'detail' && selectedPullRequest) {
    return (
      <PullRequestDetailView
        initialCheckId={
          initialPullRequestNumber === selectedPullRequest.number ? initialCheckId : undefined
        }
        communityHref={
          reviewSource ===
          communityLocation(
            projectId,
            repositoryPath ?? getProjectIdRepoPath(projectId),
            'pr-' + selectedPullRequest.number
          )
            ? reviewSource
            : undefined
        }
        justMerged={justMerged === selectedPullRequest.id}
        reportHref={prReportHref(
          repositoryPath ?? getProjectIdRepoPath(projectId),
          selectedPullRequest.number,
          selectedPullRequest.id,
          reviewSource
        )}
        key={selectedPullRequest.id + '-' + detailGeneration}
        canEdit={canEdit}
        onRefresh={() => openPullRequest(selectedPullRequest, true)}
        verifyVersions={async () => {
          const fresh = await fetchProjectPullRequest(projectId, selectedPullRequest.number);
          const ids = new Set(selectedPullRequest.checkIds);
          if (
            fresh.id !== selectedPullRequest.id ||
            fresh.status !== selectedPullRequest.status ||
            fresh.source_commit_id !== selectedPullRequest.sourceCommitId ||
            fresh.target_base_commit_id !== selectedPullRequest.targetBaseCommitId ||
            fresh.merge_draft_id !== selectedPullRequest.mergeDraftId ||
            fresh.readiness_current === false ||
            fresh.checks.length !== ids.size ||
            fresh.checks.some((check) => !ids.has(check.id))
          ) {
            throw new Error(
              'The PR, branch versions or checks changed. Review the latest version before merging.'
            );
          }
        }}
        closeError={closeError}
        closing={closingId === selectedPullRequest.id}
        conflictProgress={conflictProgress}
        conflictResolved={conflictDecision !== null}
        detailError={detailError}
        detailLoading={detailLoadingId === selectedPullRequest.id}
        detailTab={detailTab}
        mergeError={mergeError}
        onVerifyError={(message) => setMergeError({ message })}
        fetchMergeReview={fetchMergeReview}
        merging={mergingId === selectedPullRequest.id}
        onResolutionChange={handleResolutionChange}
        onBack={() => {
          onPullRequestNumberChange?.(undefined);
          setView('list');
        }}
        onClose={() => closePullRequest(selectedPullRequest)}
        onEdit={(words) => editPullRequest(selectedPullRequest, words)}
        onReopen={() => reopenPullRequest(selectedPullRequest)}
        comments={{
          send: async (body, changeId) =>
            showComments(
              await commentOn(projectId, selectedPullRequest.number, body, changeId),
              selectedPullRequest.id
            ),
          resolve: async (commentId, resolved) =>
            showComments(
              await resolveComment(projectId, selectedPullRequest.number, commentId, resolved),
              selectedPullRequest.id
            ),
        }}
        onChangeTab={(tab) => {
          rememberDetailTab(tab);
          setDetailTab(tab);
          onDetailTabChange?.(tab);
        }}
        onMerge={(revision) => mergePullRequest(selectedPullRequest, revision)}
        onRerun={() => rerunReadiness(selectedPullRequest)}
        projectId={projectId}
        pullRequest={selectedPullRequest}
        repositoryPath={repositoryPath}
        readinessError={readinessError}
        resolutionError={resolutionError}
        rerunning={rerunningId === selectedPullRequest.id}
        saveMergeDecision={saveMergeDecision}
      />
    );
  }

  function renderChecks(pullRequest: ProjectPullRequest) {
    const summary = describeCheckStates(pullRequest);
    return (
      <Link
        className={listStyles.checkLink}
        aria-label={`Checks for PR #${pullRequest.number}`}
        aria-description={summary}
        title={
          pullRequest.checkStates
            ?.filter((check) => check.status !== 'passed')
            .map((check) => `${check.kind.replaceAll('_', ' ')} · ${check.status}`)
            .join('\n') || summary
        }
        prefetch={false}
        href={`${repositoryPath ? `${repositoryPath}/pull-requests?` : `/project/${encodeURIComponent(projectId)}?tab=pull-requests&`}pr=${pullRequest.number}&prTab=checks`}
      >
        {summary}
      </Link>
    );
  }

  function renderRow(pullRequest: ProjectPullRequest) {
    const { id, number, title, description, readinessCurrent } = pullRequest;
    const outdated =
      (pullRequest.status === 'ready' || pullRequest.status === 'blocked') &&
      readinessCurrent === false;
    const { status, outcome, note } =
      REVIEW_STATES[outdated ? 'pr_outdated' : (`pr_${pullRequest.status}` as const)];
    const open = openRowId === id;
    return (
      <ItemRow
        key={id}
        name={title}
        value={outcome ?? `${pullRequest.sourceBranch} into ${pullRequest.targetBranch}`}
        quiet={!!outcome}
        who={authorName(pullRequest, actorName)}
        whoTitle={pullRequest.author}
        status={status}
        time={pullRequest.updatedAtIso}
        open={open}
        onOpen={() => setOpenRowId(open ? undefined : id)}
      >
        <div className={listStyles.details}>
          {note && <p>{note}</p>}
          {description && <p className={listStyles.description}>{description}</p>}
          <footer>
            <Button
              size="sm"
              aria-label={`View PR #${number}: ${title}`}
              onClick={() => openPullRequest(pullRequest)}
            >
              Open pull request
              <ArrowRight aria-hidden="true" />
            </Button>
            <span>PR #{number}</span>
            {outcome && (
              <span>
                {pullRequest.sourceBranch} into {pullRequest.targetBranch}
              </span>
            )}
            {renderChecks(pullRequest)}
          </footer>
        </div>
      </ItemRow>
    );
  }

  // Only the unfiltered, repository-wide counts prove that there is no PR
  // history. A blank tab, filtered page or failed read keeps its list controls.
  if (
    view === 'list' &&
    page?.state_counts &&
    !listUnavailable &&
    !hasListFilters &&
    !hasAnyPullRequests &&
    !cursors.length &&
    page.total === 0 &&
    !displayPage?.pull_requests.length
  ) {
    return (
      <section className={listStyles.listPage}>
        <PageTitle title="Pull requests">
          <ReviewSections repositoryPath={repositoryPath} pullRequests />
        </PageTitle>
        {firstPullRequest}
      </section>
    );
  }
  return (
    <section className={listStyles.listPage}>
      <PageTitle
        title="Pull requests"
        action={
          canEdit && !filterUnavailable ? (
            <Button
              aria-label="Create PR"
              size="sm"
              onClick={() => {
                setApiError(null);
                setView('create');
              }}
              type="button"
            >
              New pull request
            </Button>
          ) : !canEdit ? (
            <span className={listStyles.resultCount}>Read-only access</span>
          ) : null
        }
      >
        <ReviewSections repositoryPath={repositoryPath} pullRequests />
      </PageTitle>
      <div className={listStyles.controls}>
        <div
          aria-label="Pull request states"
          className={listStyles.modes}
          onKeyDown={(event) => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            const tabs = Array.from(
              event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')
            );
            const index = tabs.indexOf(event.target as HTMLButtonElement);
            if (index < 0) return;
            event.preventDefault();
            const nextIndex =
              event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? tabs.length - 1
                  : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
            tabs[nextIndex]?.focus();
            tabs[nextIndex]?.click();
          }}
          role="tablist"
        >
          <ModeButton
            active={mode === 'open'}
            controlsId={`${listId}-panel`}
            count={listUnavailable ? null : counts.open}
            id={`${listId}-open`}
            label="Open"
            onClick={() => changeListMode('open')}
          />
          <ModeButton
            active={mode === 'merged'}
            controlsId={`${listId}-panel`}
            count={listUnavailable ? null : counts.merged}
            id={`${listId}-merged`}
            label="Merged"
            onClick={() => changeListMode('merged')}
          />
          <ModeButton
            active={mode === 'closed'}
            controlsId={`${listId}-panel`}
            count={listUnavailable ? null : counts.closed}
            id={`${listId}-closed`}
            label="Closed"
            onClick={() => changeListMode('closed')}
          />
        </div>
        <div className={listStyles.filters}>
          <label className={listStyles.search}>
            <Search aria-hidden="true" />
            <input
              aria-label="Search pull requests"
              disabled={filterUnavailable}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search #number, title, author, or branch"
              ref={searchInput}
              type="search"
              value={query}
            />
          </label>
          {mode === 'open' ? (
            <label className={listStyles.statusSelect}>
              <select
                aria-label="Pull request status"
                disabled={filterUnavailable}
                onChange={(event) => status.select(event.target.value as typeof status.value)}
                value={statusFilter}
              >
                <option value="all">All open PRs</option>
                <option value="ready">Ready</option>
                <option value="checking">Checks running</option>
                <option value="open">Waiting for checks</option>
                <option value="blocked">Blocked</option>
                <option value="draft">Draft</option>
              </select>
            </label>
          ) : null}
          {hasListFilters && !listUnavailable ? (
            <button className={listStyles.clearFilters} onClick={clearListFilters} type="button">
              Clear filters
            </button>
          ) : null}
          <output aria-live="polite" className={listStyles.resultCount}>
            {listLoading
              ? displayPage?.pull_requests.length
                ? 'Updating results…'
                : 'Loading…'
              : listError
                ? ''
                : hasListFilters
                  ? `${page?.total ?? visiblePullRequests.length} of ${listCount}`
                  : `${listCount} pull request${listCount === 1 ? '' : 's'}`}
          </output>
        </div>
      </div>

      <div
        aria-busy={listLoading}
        aria-labelledby={`${listId}-${mode}`}
        className={listStyles.tableWrap}
        id={`${listId}-panel`}
        role="tabpanel"
      >
        {listLoading && !displayPage?.pull_requests.length ? (
          <div aria-hidden="true">
            {[0, 1, 2].map((index) => (
              <div className={listStyles.loadingRow} key={index}>
                <span className={listStyles.skeletonTitle} />
                <span className={listStyles.skeletonMeta} />
              </div>
            ))}
          </div>
        ) : listError ? (
          <section className={listStyles.empty} role="alert">
            <CircleAlert aria-hidden="true" />
            <h2>Could not load pull requests</h2>
            <p>{listError}</p>
            <Button onClick={listRead.refetch} type="button" variant="outline">
              Try again
            </Button>
          </section>
        ) : visiblePullRequests.length > 0 ? (
          <ItemList label="Pull requests" columns={['Name', 'Branches', 'Who', 'Status', 'Time']}>
            {visiblePullRequests.map(renderRow)}
          </ItemList>
        ) : (
          <section className={listStyles.empty}>
            {hasListFilters ? (
              <SearchX aria-hidden="true" />
            ) : (
              <GitPullRequestArrow aria-hidden="true" />
            )}
            <h2>
              {hasListFilters
                ? `No matching ${mode} pull requests`
                : !hasAnyPullRequests
                  ? 'Propose your first change'
                  : `No ${mode} pull requests`}
            </h2>
            <p>
              {hasListFilters
                ? query.trim()
                  ? 'Try a different search or switch tabs to search other pull requests.'
                  : 'Choose another status or clear the filters.'
                : !hasAnyPullRequests
                  ? 'Create a pull request to review changes between branches.'
                  : mode === 'merged'
                    ? 'Merged pull requests will appear here.'
                    : mode === 'closed'
                      ? 'Pull requests closed without merging will appear here.'
                      : 'New proposals will appear here when they are opened.'}
            </p>
          </section>
        )}
      </div>
      {cursors.length > 0 || page?.next_before ? (
        <nav aria-label="Pull request pages" className="flex items-center justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={cursors.length === 0}
            onClick={() => setPath({ scope: listScope, cursors: cursors.slice(0, -1) })}
          >
            Previous page
          </Button>
          <span>Page {cursors.length + 1}</span>
          <Button
            type="button"
            variant="outline"
            disabled={!page?.next_before}
            onClick={() => {
              if (page?.next_before)
                setPath({ scope: listScope, cursors: [...cursors, page.next_before] });
            }}
          >
            Next page
          </Button>
        </nav>
      ) : null}
    </section>
  );
}

function ModeButton({
  active,
  controlsId,
  count,
  id,
  label,
  onClick,
}: {
  active: boolean;
  controlsId: string;
  count: number | null;
  id: string;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      aria-controls={controlsId}
      aria-label={count === null ? label : `${count} ${label}`}
      aria-selected={active}
      className={cn(listStyles.mode, active && listStyles.modeActive)}
      id={id}
      onClick={onClick}
      role="tab"
      tabIndex={active ? 0 : -1}
      type="button"
    >
      <span>{label}</span>
      <span className={listStyles.modeCount}>{count ?? '—'}</span>
    </button>
  );
}

function describeCheckStates(pr: ProjectPullRequest) {
  const states = pr.checkStates ?? pr.checks;
  if (!states) return 'View checks';
  if (!states.length)
    return pr.status === 'open' || pr.status === 'checking' ? 'No results yet' : 'None recorded';
  if (pr.readinessCurrent === false && (pr.status === 'ready' || pr.status === 'blocked'))
    return `${states.length} ${states.length === 1 ? 'check' : 'checks'} from an earlier version`;
  const passed = states.filter((check) => check.status === 'passed').length;
  return `${passed} of ${states.length} checks passed`;
}

/** Demo and older records already hold a display name. */
function authorName(
  pullRequest: ProjectPullRequest,
  actorName: (id: string) => string | undefined
) {
  return actorName(pullRequest.author) ?? pullRequest.author;
}

function compareCommitLabel(hash: string | null | undefined, number?: string): string {
  if (!hash) return 'No commit';
  const normalized = hash.startsWith('sha:') ? `sha256:${hash.slice(4)}` : hash;
  return number ? `#${number} · ${shortHash(normalized)}` : shortHash(normalized);
}

function getCreateComparisonState({
  canCreate,
  compareError,
  compareLoading,
  creating,
  selectedCandidate,
}: {
  canCreate: boolean;
  compareError: string | null;
  compareLoading: boolean;
  creating: boolean;
  selectedCandidate: PullRequestCompareCandidate | null;
}) {
  if (creating) {
    return {
      label: 'Creating pull request',
      detail: 'Opening the pull request with these revisions…',
      tone: 'pending',
    };
  }
  if (compareLoading) {
    return {
      label: 'Comparing branches',
      detail: 'Loading branch comparisons...',
      tone: 'pending',
    };
  }
  if (compareError) {
    return { label: 'Comparison unavailable', detail: compareError, tone: 'warning' };
  }
  if (!selectedCandidate) {
    return {
      label: 'No comparable branches',
      detail: 'No other committed branches can be compared with this base.',
      tone: 'muted',
    };
  }
  if (selectedCandidate.openPullRequestNumber || selectedCandidate.status === 'already_open') {
    return {
      label: selectedCandidate.openPullRequestNumber
        ? `PR #${selectedCandidate.openPullRequestNumber} already open`
        : 'Pull request already open',
      detail: `This source branch already has an open pull request into ${selectedCandidate.baseBranch}.`,
      tone: 'warning',
    };
  }
  if (selectedCandidate.status === 'unavailable') {
    return {
      label: 'Comparison unavailable',
      detail:
        'This comparison includes a State format that pull requests cannot read. Choose a different source or base branch.',
      tone: 'warning',
    };
  }
  if (selectedCandidate.status === 'base_empty' || !selectedCandidate.baseCommitId) {
    return {
      label: 'Base has no commit',
      detail: 'Choose a base branch with a commit to compare these changes.',
      tone: 'warning',
    };
  }
  if (selectedCandidate.aheadBy === null || selectedCandidate.aheadBy <= 0) {
    return {
      label: 'No new commits to propose',
      detail:
        (selectedCandidate.behindBy ?? 0) > 0
          ? `Everything on ${selectedCandidate.branch} is already in ${selectedCandidate.baseBranch}. If ${selectedCandidate.baseBranch} went back since then, “Go back to this commit” in History brings it in again.`
          : `${selectedCandidate.statusLabel}. The source branch has no commits ahead of this base.`,
      tone: 'muted',
    };
  }
  if (selectedCandidate.status === 'no_changes') {
    return {
      label: 'No semantic changes',
      detail: 'These branches have no structured changes to propose.',
      tone: 'muted',
    };
  }
  if (canCreate) {
    return {
      label: 'Ready to create',
      detail: 'Review the changes before opening this pull request.',
      tone: 'ready',
    };
  }
  return {
    label: 'Select branches',
    detail: 'Choose a source and base branch to continue.',
    tone: 'muted',
  };
}

/** The same page for the changes of a copy. They go to the public project that it came from. */
function PullRequestIntoOriginal({
  projectId,
  repositoryPath,
  originalName,
  mainHasChanges,
  startFrom,
  ownBranches,
  onBack,
  onChooseOwn,
}: {
  projectId: string;
  repositoryPath?: string;
  originalName: string;
  mainHasChanges: boolean;
  startFrom?: string;
  /** The branches of the copy besides main. */
  ownBranches: string[];
  onBack: () => void;
  onChooseOwn: () => void;
}) {
  const router = useRouter();
  const [chosen, setBranch] = useState(startFrom);
  const branch = chosen ?? (mainHasChanges ? 'main' : (ownBranches[0] ?? 'main'));
  const main = useProjectOriginal(projectId).data;
  const [typedName, setTypedName] = useState<string>();
  const [text, setText] = useState({ title: '', description: '' });
  const titleEdited = useRef(false);
  const { data, error: unread, isLoading, refetch } = useProjectOriginal(projectId, { branch });
  const { send, sending, error } = useSendToOriginal(projectId);
  // Work on main of the copy gets a branch of its own, so nobody has to choose between two mains.
  const mainName = main?.branch_exists ? main.branch : (typedName ?? main?.branch ?? '');
  const shownName = branch === 'main' ? mainName || 'New branch' : branch;
  const open = data?.pull_request ?? undefined;
  const ready = !!data?.changes && !data.up_to_date;
  const naming = ready && branch === 'main' && !data.branch_exists;
  const nameError = naming ? getBranchNameError(mainName, []) : null;
  const candidate = (name: string): PullRequestCompareCandidate => ({
    id: name,
    branch: name === 'main' ? mainName || 'New branch' : name,
    baseBranch: 'main',
    title: '',
    description: '',
    headCommitId: '',
    baseCommitId: null,
    updatedAt: '',
    aheadBy: 0,
    behindBy: 0,
    yopsChanges: null,
    changedNodes: null,
    outputImpacts: null,
    sourceRefs: null,
    schema: '',
    status: 'no_changes',
    statusLabel: '',
    openPullRequestNumber: null,
  });
  const selected: PullRequestCompareCandidate | null = data
    ? {
        ...candidate(branch),
        headCommitId: data.head,
        baseCommitId: data.base,
        aheadBy: data.changes,
        changedNodes: data.changes,
        status: ready ? 'ready' : data.up_to_date ? 'already_open' : 'no_changes',
        statusLabel: `There is nothing new to send to ${originalName}`,
        openPullRequestNumber: data.up_to_date ? data.pull_request : null,
      }
    : null;
  const openOriginal = (name: string, number: number) =>
    router.push(pullRequestsHref('', `/${name}`, number));
  return (
    <PullRequestCreateView
      acrossProjects={{
        addTo: ready ? open : undefined,
        name: originalName,
        onChooseOwn: ownBranches.length ? onChooseOwn : undefined,
        branchName: naming
          ? { value: mainName, error: nameError, onChange: setTypedName }
          : undefined,
      }}
      comparisonStale={false}
      projectId={projectId}
      repositoryPath={repositoryPath}
      baseBranches={['main']}
      canCreate={ready && !!text.title.trim() && !(naming && (!mainName || nameError))}
      candidates={[...(mainHasChanges || branch === 'main' ? ['main'] : []), ...ownBranches].map(
        candidate
      )}
      compareError={unread ? readFailure(unread) : null}
      compareLoading={isLoading}
      creating={sending}
      error={error ? readFailure(error) : null}
      form={{ ...text, sourceBranch: shownName, targetBranch: 'main' }}
      onBack={onBack}
      onChange={(next) => {
        if (next.title !== text.title) titleEdited.current = true;
        setText({ title: next.title, description: next.description });
      }}
      onCreate={async () => {
        if (!data || sending) return;
        const sent = await send({
          branch,
          new_branch: naming ? mainName : undefined,
          expected_commit: data.head,
          title: text.title.trim(),
          description: text.description,
        });
        if (sent) openOriginal(sent.name, sent.number);
        else void refetch();
      }}
      onOpenExisting={(number) => openOriginal(originalName, number)}
      onRefresh={() => void refetch()}
      onSelectCandidate={(next) => setBranch(next.id)}
      onSuggestTitle={(title) => {
        if (!titleEdited.current) setText((current) => ({ ...current, title }));
      }}
      selectedCandidate={selected}
    />
  );
}

function PullRequestCreateView({
  acrossProjects,
  comparisonStale,
  projectId,
  repositoryPath,
  baseBranches,
  canCreate,
  candidates,
  compareError,
  compareLoading,
  creating,
  error,
  form,
  onBack,
  onChange,
  onCreate,
  onOpenExisting,
  onRefresh,
  onSelectCandidate,
  onSuggestTitle,
  selectedCandidate,
}: {
  /** Set when the changes go to another project, perhaps into a pull request that is open there. */
  acrossProjects?: {
    addTo?: number;
    name: string;
    /** Compare inside the copy instead. */
    onChooseOwn?: () => void;
    /** Names the branch for work that has none yet. */
    branchName?: { value: string; error: string | null; onChange: (name: string) => void };
  };
  projectId: string;
  repositoryPath?: string;
  baseBranches: string[];
  comparisonStale: boolean;
  canCreate: boolean;
  candidates: PullRequestCompareCandidate[];
  compareError: string | null;
  compareLoading: boolean;
  creating: boolean;
  error: string | null;
  form: {
    description: string;
    sourceBranch: string;
    targetBranch: string;
    title: string;
  };
  onBack: () => void;
  onChange: (form: {
    description: string;
    sourceBranch: string;
    targetBranch: string;
    title: string;
  }) => void;
  onCreate: () => void;
  onOpenExisting: (number: number) => void;
  onRefresh: () => void;
  onSelectCandidate: (candidate: PullRequestCompareCandidate) => void;
  /** Names the pull request by what it changes, until a person writes a title. */
  onSuggestTitle: (title: string) => void;
  selectedCandidate: PullRequestCompareCandidate | null;
}) {
  const createId = useId();
  const comparable =
    selectedCandidate &&
    selectedCandidate.status !== 'unavailable' &&
    selectedCandidate.baseCommitId &&
    !compareError &&
    !compareLoading
      ? selectedCandidate
      : null;
  const baseline = comparable?.mergeBaseCommitId ?? comparable?.baseCommitId;
  const diverged = Boolean(baseline && baseline !== comparable?.baseCommitId);
  const fieldPreview = usePullRequestChangePreview(projectId, comparable?.headCommitId, baseline);
  // A branch that was described keeps its own words.
  const suggestion =
    (acrossProjects || selectedCandidate?.title === `Merge ${selectedCandidate?.branch}`) &&
    (fieldPreview.changes?.length || fieldPreview.moves?.length)
      ? changeHeadline(previewChanges(fieldPreview.changes ?? [], fieldPreview.moves))
      : undefined;
  useEffect(() => {
    if (suggestion) onSuggestTitle(suggestion);
  }, [suggestion, form.sourceBranch]);
  const update = (patch: Partial<typeof form>) => onChange({ ...form, ...patch });
  const sourceOptions =
    candidates.length > 0
      ? candidates.map((candidate) => ({ status: candidate.statusLabel, value: candidate.branch }))
      : form.sourceBranch
        ? [{ value: form.sourceBranch }]
        : [];
  const state =
    comparisonStale && !compareLoading && !compareError
      ? {
          label: 'Refresh comparison',
          detail: 'Refresh to check both branches again. Your text will be kept.',
          tone: 'warning',
        }
      : getCreateComparisonState({
          canCreate,
          compareError,
          compareLoading,
          creating,
          selectedCandidate,
        });
  const existingNumber =
    selectedCandidate?.openPullRequestNumber && !compareLoading && !compareError
      ? selectedCandidate.openPullRequestNumber
      : null;
  const previewRows = comparable
    ? [
        {
          label: 'Changed nodes',
          value: comparable.changedNodes,
        },
        {
          label: 'YOps changes',
          value: comparable.yopsChanges,
        },
        {
          label: 'Source references',
          value: comparable.sourceRefs,
        },
      ]
    : [];
  const StateIcon =
    state.tone === 'pending'
      ? RotateCw
      : state.tone === 'ready'
        ? CheckCircle2
        : state.tone === 'warning'
          ? CircleAlert
          : CircleDashed;

  return (
    <section className={createStyles.page}>
      <nav aria-label="Breadcrumb" className={createStyles.breadcrumb}>
        <button disabled={creating} onClick={onBack} type="button">
          Pull requests
        </button>
        <span aria-hidden="true">/</span>
        <span aria-current="page">New</span>
      </nav>
      <PageTitle title="New pull request" />

      <section aria-label="Branch comparison" className={createStyles.comparison}>
        <div className={createStyles.branchBar}>
          <div className={createStyles.branchField}>
            <span id={`${createId}-source-label`}>From</span>
            <CreateBranchSelect
              ariaLabel="From branch"
              disabled={compareLoading || creating || sourceOptions.length === 0}
              onChange={(sourceBranch) => {
                const next = candidates.find((candidate) => candidate.branch === sourceBranch);
                if (next) onSelectCandidate(next);
              }}
              options={sourceOptions}
              placeholder="Choose source branch"
              value={form.sourceBranch}
            />
            <small>
              <span>Source commit</span>
              <code title={selectedCandidate?.headCommitId}>
                {compareLoading
                  ? 'Comparing…'
                  : selectedCandidate
                    ? compareCommitLabel(
                        selectedCandidate.headCommitId,
                        selectedCandidate.sourceNumber ?? fieldPreview.head?.address_number
                      )
                    : '—'}
              </code>
            </small>
          </div>
          <ArrowRight aria-hidden="true" className={createStyles.branchArrow} />
          <div className={createStyles.branchField}>
            <span id={`${createId}-base-label`}>Into</span>
            <CreateBranchSelect
              ariaLabel="Into branch"
              disabled={compareLoading || creating || baseBranches.length === 0}
              onChange={(targetBranch) => update({ sourceBranch: '', targetBranch })}
              options={baseBranches.map((branch) => ({ value: branch }))}
              placeholder="Choose base branch"
              value={form.targetBranch}
            />
            <small>
              <span>Base commit</span>
              <code title={selectedCandidate?.baseCommitId ?? undefined}>
                {compareLoading
                  ? 'Comparing…'
                  : selectedCandidate
                    ? compareCommitLabel(
                        selectedCandidate.baseCommitId,
                        selectedCandidate.targetNumber ??
                          (diverged ? undefined : fieldPreview.baseline?.address_number)
                      )
                    : '—'}
              </code>
            </small>
          </div>
          {!acrossProjects && (
            <Button
              className={createStyles.swapButton}
              disabled={compareLoading || creating || !form.sourceBranch}
              onClick={() =>
                update({ sourceBranch: form.targetBranch, targetBranch: form.sourceBranch })
              }
              type="button"
              variant="canvas-outline"
            >
              <ArrowLeftRight aria-hidden="true" />
              Swap
            </Button>
          )}
          {!compareError && !comparisonStale && (
            <Button
              aria-label="Refresh branch comparisons"
              className={createStyles.refreshButton}
              disabled={compareLoading || creating}
              onClick={onRefresh}
              type="button"
              variant="canvas-ghost"
            >
              <RotateCw
                aria-hidden="true"
                className={compareLoading ? createStyles.spinning : undefined}
              />
              Refresh
            </Button>
          )}
        </div>
        {form.sourceBranch && !compareLoading ? (
          <p className={createStyles.effect}>
            {acrossProjects ? (
              <>
                Into <strong>main</strong> of <strong>{acrossProjects.name}</strong>. Everyone can
                read this pull request, and the people of {acrossProjects.name} decide whether to
                merge it.
              </>
            ) : (
              <>
                Only <strong>{form.targetBranch}</strong> changes.{' '}
                <strong>{form.sourceBranch}</strong> stays as it is.
              </>
            )}
          </p>
        ) : null}
        {comparable && baseline && !acrossProjects ? (
          <div className={createStyles.baseline}>
            <span>
              {diverged ? 'Common ancestor' : 'Comparison baseline'}{' '}
              <code title={baseline}>
                {compareCommitLabel(
                  baseline,
                  comparable.ancestorNumber ?? fieldPreview.baseline?.address_number
                )}
              </code>
            </span>
            <span>
              {comparable.aheadBy} ahead · {comparable.behindBy} behind
            </span>
            {diverged ? <span>Excludes changes made only on {comparable.baseBranch}.</span> : null}
          </div>
        ) : null}
        {state.tone !== 'ready' && (
          <div aria-live="polite" className={createStyles.comparisonMessage} data-tone={state.tone}>
            <StateIcon
              aria-hidden="true"
              className={state.tone === 'pending' ? createStyles.spinning : undefined}
            />
            <div id={`${createId}-reason`}>
              {compareError?.includes('t3x.dev/semantic-content') ? (
                <>
                  <p>
                    {form.sourceBranch
                      ? 'The server cannot compare the State formats on these branches.'
                      : 'Branch comparisons could not load because a State format is unsupported.'}{' '}
                    You can’t create a pull request yet.
                  </p>
                  <details>
                    <summary>Technical details</summary>
                    {compareError}
                  </details>
                </>
              ) : (
                state.detail
              )}
            </div>
            {compareError ? (
              <button onClick={onRefresh} type="button">
                Try again
              </button>
            ) : null}
          </div>
        )}
      </section>

      <div className={createStyles.columns}>
        <div className={createStyles.mainColumn}>
          <section
            aria-labelledby={`${createId}-preview-title`}
            className={createStyles.preview}
            id="change-preview"
            tabIndex={-1}
          >
            <div className={createStyles.sectionHeading}>
              <h2 id={`${createId}-preview-title`}>Change preview</h2>
            </div>
            {!comparable && (
              <p>
                {compareError
                  ? 'Preview unavailable until branch comparisons load.'
                  : selectedCandidate?.status === 'unavailable'
                    ? 'Field changes cannot be determined for this comparison.'
                    : 'Select branches with commits to preview their changes.'}
              </p>
            )}
            {fieldPreview.loading ? (
              <output className={cn('block', createStyles.inlineMessage)}>
                Loading field changes…
              </output>
            ) : null}
            {fieldPreview.error ? (
              <output className={cn('block', createStyles.inlineMessage)}>
                {fieldPreview.error}
              </output>
            ) : null}
            {fieldPreview.changes && fieldPreview.head && fieldPreview.baseline && comparable ? (
              <PullRequestChangePreview
                key={JSON.stringify([baseline, comparable.headCommitId])}
                changes={fieldPreview.changes}
                moves={fieldPreview.moves}
                before={fieldPreview.baseline}
                after={fieldPreview.head}
                repositoryPath={repositoryPath}
              />
            ) : (
              <div className={createStyles.previewList}>
                {previewRows.length > 0
                  ? previewRows.map((row) => (
                      <div className={createStyles.previewRow} key={row.label}>
                        <span className={createStyles.previewLabel}>{row.label}</span>
                        <span className={createStyles.previewValue}>{row.value}</span>
                      </div>
                    ))
                  : null}
              </div>
            )}
          </section>
        </div>

        <aside aria-label="Creation summary" className={createStyles.sidebar}>
          <h2>Pull request details</h2>
          <div
            aria-live="polite"
            className={createStyles.summaryStatus}
            data-tone={state.tone}
            id={`${createId}-status`}
          >
            <StateIcon
              aria-hidden="true"
              className={state.tone === 'pending' ? createStyles.spinning : undefined}
            />
            <strong>{state.label}</strong>
          </div>
          {existingNumber ? (
            <div className={createStyles.existing}>
              <Button onClick={() => onOpenExisting(existingNumber)} type="button">
                View PR #{existingNumber}
                <ArrowRight aria-hidden="true" />
              </Button>
              <p>The text below stays in this form. It won’t change PR #{existingNumber}.</p>
            </div>
          ) : null}
          <div className={createStyles.formFields}>
            <label>
              <span>Title</span>
              <input
                aria-label="Title"
                disabled={creating}
                onChange={(event) => update({ title: event.target.value })}
                value={form.title}
              />
            </label>
            {acrossProjects?.branchName && (
              <label>
                <span>Branch name</span>
                <input
                  aria-invalid={!!acrossProjects.branchName.error}
                  aria-label="Branch name"
                  disabled={creating}
                  onChange={(event) =>
                    acrossProjects.branchName?.onChange(normalizeBranchName(event.target.value))
                  }
                  placeholder="fix/opening-hours"
                  value={acrossProjects.branchName.value}
                />
                <small
                  className="!ml-0 mt-1.5 block"
                  role={acrossProjects.branchName.error ? 'alert' : undefined}
                >
                  {acrossProjects.branchName.error ??
                    'Say what it is, such as fix/opening-hours or feature/food.'}
                </small>
              </label>
            )}
            {!acrossProjects?.addTo && (
              <label>
                <span>
                  Description <small>Optional</small>
                </span>
                <textarea
                  aria-label="Description"
                  disabled={creating}
                  onChange={(event) => update({ description: event.target.value })}
                  placeholder="Describe what changed and why."
                  value={form.description}
                />
              </label>
            )}
          </div>

          {canCreate && (
            <p className={createStyles.checks}>
              Checks run after opening. The server verifies both branch tips before creating the PR.
            </p>
          )}
          <div className={createStyles.actionBar}>
            <p aria-hidden="true" className={createStyles.mobileStatus}>
              {state.label}
            </p>
            {error ? (
              <p className={createStyles.errorMessage} role="alert">
                {error}
              </p>
            ) : null}
            {comparisonStale && !compareError ? (
              <Button
                aria-label="Refresh branch comparisons"
                variant="outline"
                type="button"
                className={createStyles.retry}
                disabled={compareLoading || creating}
                onClick={onRefresh}
              >
                <RotateCw
                  aria-hidden="true"
                  className={compareLoading ? createStyles.spinning : undefined}
                />
                {compareLoading ? 'Refreshing…' : 'Refresh comparison'}
              </Button>
            ) : null}
            <Button
              aria-describedby={
                state.tone === 'ready'
                  ? `${createId}-status`
                  : `${createId}-status ${createId}-reason`
              }
              className={createStyles.createButton}
              disabled={!canCreate || creating || fieldPreview.loading}
              onClick={onCreate}
              type="button"
            >
              {creating ? (
                <RotateCw aria-hidden="true" className={createStyles.spinning} />
              ) : (
                <GitPullRequest aria-hidden="true" />
              )}
              {creating
                ? 'Creating...'
                : acrossProjects?.addTo
                  ? `Add to pull request #${acrossProjects.addTo}`
                  : 'Create pull request'}
            </Button>
            <button
              className={createStyles.backLink}
              disabled={creating}
              onClick={onBack}
              type="button"
            >
              Back to pull requests
            </button>
            {acrossProjects?.onChooseOwn && (
              <button
                className={createStyles.backLink}
                disabled={creating}
                onClick={acrossProjects.onChooseOwn}
                type="button"
              >
                Merge inside my copy instead
              </button>
            )}
          </div>
        </aside>
      </div>
    </section>
  );
}

function CreateBranchSelect({
  ariaLabel,
  disabled,
  onChange,
  options,
  placeholder,
  value,
}: {
  ariaLabel: string;
  disabled?: boolean;
  onChange: (value: string) => void;
  options: Array<{ status?: string; value: string }>;
  placeholder: string;
  value: string;
}) {
  return (
    <Select disabled={disabled} onValueChange={onChange} value={value}>
      <SelectTrigger
        aria-label={ariaLabel}
        className={createStyles.branchSelect}
        title={value || placeholder}
      >
        <GitBranch aria-hidden="true" />
        <span>{value || placeholder}</span>
      </SelectTrigger>
      <SelectContent
        align="start"
        className={createStyles.branchMenu}
        position="popper"
        sideOffset={8}
      >
        {options.map((option) => (
          <SelectItem className={createStyles.branchOption} key={option.value} value={option.value}>
            {option.status ? `${option.value} · ${option.status}` : option.value}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function PullRequestDetailView({
  justMerged,
  initialCheckId,
  reportHref,
  communityHref,
  canEdit,
  verifyVersions,
  onRefresh,
  closeError,
  closing,
  conflictProgress,
  conflictResolved,
  detailError,
  detailLoading,
  detailTab,
  fetchMergeReview,
  mergeError,
  onVerifyError,
  merging,
  onBack,
  onClose,
  onEdit,
  onReopen,
  comments,
  onChangeTab,
  onMerge,
  onRerun,
  onResolutionChange,
  projectId,
  pullRequest,
  readinessError,
  repositoryPath,
  resolutionError,
  rerunning,
  saveMergeDecision,
}: {
  canEdit: boolean;
  verifyVersions?: () => Promise<void>;
  communityHref?: string;
  initialCheckId?: string;
  onRefresh: () => void;
  closeError: CommandProblem | null;
  closing: boolean;
  conflictProgress: MergeResolutionProgress | null;
  conflictResolved: boolean;
  detailError: string | null;
  detailLoading: boolean;
  reportHref?: string;
  /** The merge happened on this page a moment ago. */
  justMerged: boolean;
  detailTab: PullRequestDetailTab;
  fetchMergeReview: PullRequestMergeReviewPanelProps['fetchMergeReview'];
  mergeError: CommandProblem | null;
  onVerifyError: (message: string) => void;
  merging: boolean;
  onBack: () => void;
  onClose: () => void;
  onEdit: (words: { title: string; description: string }) => Promise<void>;
  onReopen: () => Promise<void>;
  comments: CommentActions;
  onChangeTab: (tab: PullRequestDetailTab) => void;
  onMerge: (revision?: number) => void;
  onRerun: () => void;
  onResolutionChange: PullRequestMergeReviewPanelProps['onResolutionChange'];
  projectId: string;
  pullRequest: ProjectPullRequest;
  readinessError: string | null;
  repositoryPath?: string;
  resolutionError: string | null;
  rerunning: boolean;
  saveMergeDecision: PullRequestMergeReviewPanelProps['saveMergeDecision'];
}) {
  const tabsId = useId();
  const [reopening, setReopening] = useState(false);
  const [reopenError, setReopenError] = useState<string>();
  // Keep one review session across tabs so pending decision saves are not discarded.
  // A rerun replaces check IDs even when the heads and the displayed time stay the same.
  const reviewKey = JSON.stringify([
    pullRequest.number,
    pullRequest.mergeDraftId,
    pullRequest.sourceCommitId,
    pullRequest.targetBaseCommitId,
    pullRequest.updatedAtIso,
    pullRequest.checks?.map((check) => check.id),
  ]);
  const [loadedReview, setLoadedReview] = useState<(MergeReviewLoadState & { key: string }) | null>(
    null
  );
  const [savedDecision, setSavedDecision] = useState<{
    key: string;
    state: MergeDecisionSaveState;
    revision: number;
  } | null>(null);
  const onReviewChange = useCallback(
    (state: MergeReviewLoadState) => {
      setLoadedReview({ ...state, key: reviewKey });
    },
    [reviewKey]
  );
  const onSaveStateChange = useCallback(
    (state: MergeDecisionSaveState, revision: number) => {
      setSavedDecision({ state, key: reviewKey, revision });
    },
    [reviewKey]
  );
  const reviewState: MergeReviewLoadState =
    loadedReview?.key === reviewKey
      ? loadedReview
      : {
          review: null,
          loading: Boolean(pullRequest.mergeDraftId),
          error: null,
          requiredAction: null,
        };
  const reading = usePullRequestReading(projectId, pullRequest.number, reviewState.review);
  const saveState = savedDecision?.key === reviewKey ? savedDecision.state : 'idle';
  const terminal = ['merged', 'closed'].includes(pullRequest.status);
  const [sourceDeleted, setSourceDeleted] = useState<{
    pullRequestId: string;
    deleted: boolean;
  }>();
  const sourceHead = pullRequest.currentHeads?.source_commit_id;
  /** The branch of a finished pull request, which nothing needs any more. */
  const tidy =
    terminal && canEdit && pullRequest.currentHeads && pullRequest.sourceBranch !== 'main'
      ? {
          deleted:
            sourceDeleted?.pullRequestId === pullRequest.id ? sourceDeleted.deleted : !sourceHead,
          branch: {
            name: pullRequest.sourceBranch,
            head: sourceHead ?? pullRequest.sourceCommitId,
            parent: pullRequest.targetBranch,
          },
        }
      : null;
  const canRecheck = ['draft', 'open', 'ready', 'blocked'].includes(pullRequest.status);
  const draft = pullRequest.status === 'draft';
  const awaitingResults = pullRequest.status === 'checking';
  const firstCheck = canRecheck && !pullRequest.checks?.length;
  const checkAction = draft
    ? 'Run checks & leave draft'
    : firstCheck
      ? 'Run checks'
      : 'Run checks again';
  const checksOutdated =
    !terminal &&
    (pullRequest.status === 'ready' || pullRequest.status === 'blocked') &&
    pullRequest.readinessCurrent === false;
  // A branch that moved makes the comparison old. Nobody has to ask for the new one.
  // Once for each pull request, so an answer that is old again never starts a loop.
  const rechecked = useRef<number>(undefined);
  const recheck =
    checksOutdated &&
    canEdit &&
    !detailLoading &&
    !closing &&
    !merging &&
    !rerunning &&
    saveState !== 'saving' &&
    saveState !== 'error' &&
    !readinessError;
  useEffect(() => {
    if (!recheck || rechecked.current === pullRequest.number) return;
    rechecked.current = pullRequest.number;
    onRerun();
  });
  const migrationAction = checksOutdated
    ? null
    : (pullRequest.requiredAction ?? reviewState.requiredAction);
  const comparisonBlocker = !terminal
    ? draft
      ? 'Running checks moves this PR out of draft. It will be ready or blocked.'
      : awaitingResults
        ? 'Checks are running. Refresh this PR to see the latest results.'
        : checksOutdated
          ? rerunning
            ? 'A branch moved, so the checks run again.'
            : 'A branch moved after these checks ran. Run them again.'
          : migrationAction
            ? `Schema migration required on ${migrationAction.branch}. Commit a validated Schema on that branch, then rerun checks.`
            : reviewState.error
              ? 'Merge is blocked until the comparison is available. Retry comparison in Changes or rerun readiness.'
              : reviewState.loading
                ? 'Loading the reviewed comparison before merging…'
                : !reviewState.review
                  ? (pullRequest.checks?.find(
                      (check) => check.kind === 'merge_simulation' && check.status === 'failed'
                    )?.detail ??
                    (firstCheck
                      ? 'Run checks to prepare the merge comparison.'
                      : 'Prepare a merge comparison by rerunning readiness.'))
                  : null
    : null;
  const openChange = (path: string, field?: string) => {
    reading.select({ path, field });
    onChangeTab('structured-diff');
  };
  // Leaving is safe while the page only reads, but not while something is being written.
  const writing = closing || merging || rerunning || saveState === 'saving';
  const busy = writing || detailLoading;
  const unblocked = conflictResolved && decisionsCanUnblock(pullRequest);
  const mustFinishChanges = conflictProgress?.requiresRecheck || saveState === 'error';
  const ready =
    !comparisonBlocker &&
    !checksOutdated &&
    saveState !== 'saving' &&
    saveState !== 'error' &&
    (conflictProgress?.unresolved ?? 0) === 0 &&
    (pullRequest.status === 'ready' || unblocked);
  const readinessStatus =
    terminal || draft || awaitingResults || (pullRequest.status === 'open' && firstCheck)
      ? pullRequest.status
      : reviewState.loading
        ? 'checking'
        : comparisonBlocker || (conflictProgress?.unresolved ?? 0) > 0 || saveState === 'error'
          ? 'blocked'
          : saveState === 'saving'
            ? 'checking'
            : ready
              ? 'ready'
              : pullRequest.status;
  const status: ItemStatus | undefined =
    !terminal && ((checksOutdated && !rerunning) || mergeError || closeError || detailError)
      ? 'Blocked'
      : REVIEW_STATES[`pr_${rerunning ? 'checking' : readinessStatus}` as const].status;
  // Everything is fine, but the author cannot be the one who merges.
  const waitsForReviewer = status === 'Ready' && pullRequest.needsAnotherReviewer === true;
  const checks = pullRequest.checks ?? [];
  const pendingConflict = reviewState.review ? conflictProgress?.next : undefined;
  const openConflict = () => {
    const open = document.querySelector<HTMLElement>('[data-decision="open"] fieldset button');
    if (detailTab === 'overview' && open) {
      open.scrollIntoView?.({ block: 'center' });
      open.focus({ preventScroll: true });
    } else if (pendingConflict) openChange(pendingConflict.path, pendingConflict.field);
  };
  // The Overview has every change with its answers, so that is where a conflict is decided.
  const toConflict = () => {
    if (detailTab === 'checks' || detailTab === 'activity') {
      onChangeTab('overview');
      goToConflict.current = true;
    } else openConflict();
  };
  const goToConflict = useRef(false);
  useEffect(() => {
    if (!goToConflict.current || detailTab !== 'overview') return;
    goToConflict.current = false;
    openConflict();
  });
  // Decisions changed the result that was checked.
  const checkResult =
    conflictProgress?.requiresRecheck &&
    !conflictProgress.schemaAttention &&
    !conflictProgress.schemaInvalid &&
    !pendingConflict
      ? reviewState.checkResult
      : undefined;
  // Nothing is left to decide, so the result is checked without another press.
  const checkedRevision = useRef<string>(undefined);
  const decided =
    canEdit && !busy && checkResult && saveState !== 'error'
      ? `${reviewKey} ${savedDecision?.revision ?? ''}`
      : undefined;
  useEffect(() => {
    if (!decided || checkedRevision.current === decided) return;
    checkedRevision.current = decided;
    checkResult?.();
  });
  // The one main button is the next step. Until the PR can merge, that is not the merge.
  const failedCheck = checks.some(({ status }) => status === 'failed' || status === 'blocked');
  // Nothing else explains why it cannot merge.
  const showFailed =
    !ready &&
    !busy &&
    failedCheck &&
    !migrationAction &&
    !reviewState.loading &&
    !conflictProgress?.unresolved &&
    !mustFinishChanges &&
    detailTab !== 'checks';
  const next =
    checksOutdated || draft || (firstCheck && !ready) || checkResult
      ? 'check'
      : pendingConflict
        ? 'conflict'
        : showFailed
          ? 'failed'
          : 'merge';
  const checkButton = {
    label: rerunning ? 'Checking…' : checkResult ? 'Check result' : checkAction,
    name: checkResult ? 'Check result' : draft || firstCheck ? checkAction : 'Rerun readiness',
    icon: <RotateCw aria-hidden="true" className={rerunning ? 'animate-spin' : undefined} />,
    disabled: mustFinishChanges && !checkResult,
    onPress: checkResult ?? onRerun,
  };
  const passedChecks = checks.filter((check) => check.status === 'passed').length;
  const progress = reviewState.review ? conflictProgress : null;
  const unreviewed = useMemo(
    () =>
      reviewState.review
        ? pullRequestChanges(reviewState.review, reviewState.choices).filter(
            ({ decision }) => decision === 'included'
          ).length
        : 0,
    [reviewState.review, reviewState.choices]
  );
  const readinessMessage = terminal
    ? pullRequest.status === 'merged'
      ? `Merged into ${pullRequest.targetBranch}`
      : 'Closed without merging'
    : comparisonBlocker
      ? comparisonBlocker
      : saveState === 'error'
        ? (reviewState.saveError ?? 'Your decisions were not saved. Review the problem in Changes.')
        : progress?.schemaInvalid
          ? 'Fix the invalid Schema or content value in Changes to save.'
          : progress?.schemaAttention || progress?.requiresRecheck
            ? progress.open
              ? 'Resolve the remaining content conflicts, then recheck the combined result.'
              : progress.requiresRecheck
                ? 'Check the result of your decisions, then merge.'
                : 'Review the Schema and content issues in Changes.'
            : unblocked
              ? saveState === 'saving'
                ? 'All conflicts decided. Saving decisions…'
                : 'All conflicts decided. Merge is ready.'
              : progress && progress.unresolved > 0
                ? progress.open === 1
                  ? '1 change still needs a decision.'
                  : `${progress.open} changes still need a decision.`
                : pullRequest.status === 'blocked'
                  ? 'Review the blocked checks and unresolved changes.'
                  : ready
                    ? checks.length
                      ? `${passedChecks} of ${checks.length} checks passed. Ready to merge.`
                      : 'No checks were recorded.'
                    : pullRequest.status === 'checking'
                      ? 'Checks are running.'
                      : 'Run checks to confirm merge readiness.';
  const error = readinessError ?? detailError ?? resolutionError;
  const revision =
    savedDecision?.key === reviewKey && savedDecision.state === 'saved'
      ? savedDecision.revision
      : reviewState.review?.decision_revision;
  const checkSummary = [
    progress?.total
      ? `${progress.total} of ${progress.total} conflicts decided`
      : 'No unresolved conflicts',
    checks.length ? `${passedChecks} of ${checks.length} checks passed` : 'No recorded checks',
    unblocked &&
    checks.some((item) => item.kind === 'conflict_resolution' && item.status === 'blocked')
      ? 'Conflict check blocked earlier · decisions saved since then'
      : '',
    ...checks.filter((item) => item.status === 'warning').map((item) => 'Warning: ' + item.label),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <section className={detailStyles.page}>
      <header className={detailStyles.header}>
        <div className={detailStyles.breadcrumbs}>
          {communityHref && !writing && (
            <Link className={detailStyles.breadcrumb} href={communityHref}>
              <ArrowLeft aria-hidden="true" />
              Back to Community
            </Link>
          )}
          <button
            className={detailStyles.breadcrumb}
            disabled={writing}
            onClick={onBack}
            type="button"
          >
            <ArrowLeft aria-hidden="true" /> Pull requests / <strong>#{pullRequest.number}</strong>
          </button>
        </div>
        <div className={detailStyles.titleRow}>
          <PullRequestTitle
            title={pullRequest.title}
            description={pullRequest.description}
            onSave={canEdit && !detailLoading ? onEdit : undefined}
          >
            {status && <StatusLabel status={waitsForReviewer ? 'Needs decision' : status} />}
          </PullRequestTitle>
        </div>
        <PullRequestByline
          projectId={projectId}
          pullRequest={pullRequest}
          result={terminal ? readinessMessage : undefined}
          commitHref={resultCommitHref(pullRequest, projectId, repositoryPath)}
          celebrate={justMerged}
        />
        {!terminal && !canEdit ? (
          <div className={detailStyles.footerSummary}>
            Read-only access. Project edit permission is required to save choices, run checks, merge
            or close.
          </div>
        ) : null}
      </header>
      {!terminal && canEdit && (
        <PullRequestFinishActions
          key={JSON.stringify([reviewKey, detailTab])}
          number={pullRequest.number}
          source={pullRequest.sourceBranch}
          sourceId={pullRequest.sourceCommitId}
          target={pullRequest.targetBranch}
          targetId={pullRequest.targetBaseCommitId}
          busy={busy}
          merging={merging}
          error={closeError?.message ?? mergeError?.message ?? null}
          onVerifyError={onVerifyError}
          onRefresh={onRefresh}
          mergeAllowed={
            Boolean(ready) &&
            !detailError &&
            !mustFinishChanges &&
            !waitsForReviewer &&
            revision !== undefined
          }
          checkSummary={checkSummary}
          unreviewed={unreviewed}
          localOnly={Boolean(progress?.schemaInvalid || saveState === 'error')}
          verify={verifyVersions}
          onMerge={() => onMerge(revision)}
          tone={
            rerunning || (!status && !terminal)
              ? 'busy'
              : waitsForReviewer
                ? 'wait'
                : status === 'Ready'
                  ? 'ready'
                  : pendingConflict || next === 'check'
                    ? 'wait'
                    : 'stop'
          }
          before={
            next === 'check'
              ? checkButton
              : next === 'conflict'
                ? { label: 'Resolve conflicts', onPress: toConflict }
                : next === 'failed'
                  ? { label: 'See what failed', onPress: () => onChangeTab('checks') }
                  : undefined
          }
        >
          <strong>
            {detailLoading
              ? 'Loading pull request details…'
              : waitsForReviewer
                ? 'Needs another reviewer.'
                : status === 'Ready'
                  ? 'Ready to merge.'
                  : migrationAction
                    ? `Schema migration needed on ${migrationAction.branch}.`
                    : readinessMessage}
          </strong>
          {waitsForReviewer && <span>Somebody else reviews and merges your pull request.</span>}
          {status === 'Ready' && !waitsForReviewer && unreviewed > 0 && (
            <span>
              {unreviewed} {unreviewed === 1 ? 'change was' : 'changes were'} not reviewed yet.
            </span>
          )}
          {!terminal && saveState !== 'idle' ? (
            <small data-state={saveState}>
              {saveState === 'saving'
                ? 'Saving decisions…'
                : saveState === 'saved'
                  ? progress?.requiresRecheck
                    ? 'Draft saved · recheck pending'
                    : 'Decisions saved'
                  : 'Save failed'}
              {saveState === 'error' && detailTab !== 'structured-diff' ? (
                <button onClick={() => onChangeTab('structured-diff')} type="button">
                  Review save error
                </button>
              ) : null}
            </small>
          ) : null}
          {!terminal &&
          (conflictProgress?.schemaAttention || conflictProgress?.schemaInvalid) &&
          detailTab !== 'structured-diff' ? (
            <button type="button" onClick={() => onChangeTab('structured-diff')}>
              Review Schema and content
            </button>
          ) : null}
        </PullRequestFinishActions>
      )}

      {error ? (
        <div className={detailStyles.notice} role="alert">
          {error}
        </div>
      ) : null}
      {migrationAction ? (
        <output className={detailStyles.notice}>
          <span>
            Schema migration required on {migrationAction.branch}.{' '}
            <Link
              href={`/project/${encodeURIComponent(projectId)}?tab=workspaces&branch=${encodeURIComponent(migrationAction.branch)}`}
            >
              Open {migrationAction.branch} Workspace
            </Link>{' '}
            to bind and validate Schema, commit, then rerun checks.
          </span>
        </output>
      ) : null}
      <div aria-label="Pull request detail" className={detailStyles.tabs} role="tablist">
        {DETAIL_TABS.map((tab, index) => (
          <button
            aria-controls={`${tabsId}-panel-${tab.id}`}
            aria-selected={detailTab === tab.id}
            className={detailTab === tab.id ? detailStyles.tabActive : undefined}
            id={`${tabsId}-tab-${tab.id}`}
            key={tab.id}
            onClick={() => onChangeTab(tab.id)}
            onKeyDown={(event) => {
              const next =
                event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? DETAIL_TABS.length - 1
                    : event.key === 'ArrowRight'
                      ? (index + 1) % DETAIL_TABS.length
                      : event.key === 'ArrowLeft'
                        ? (index + DETAIL_TABS.length - 1) % DETAIL_TABS.length
                        : -1;
              if (next < 0) return;
              event.preventDefault();
              onChangeTab(DETAIL_TABS[next].id);
              document.getElementById(`${tabsId}-tab-${DETAIL_TABS[next].id}`)?.focus();
            }}
            role="tab"
            tabIndex={detailTab === tab.id ? 0 : -1}
            type="button"
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className={detailStyles.content}>
        {DETAIL_TABS.map((tab) => (
          <div
            aria-labelledby={`${tabsId}-tab-${tab.id}`}
            hidden={detailTab !== tab.id}
            id={`${tabsId}-panel-${tab.id}`}
            key={tab.id}
            role="tabpanel"
            // biome-ignore lint/a11y/noNoninteractiveTabindex: Tab panels must remain keyboard reachable when their content has no focusable controls.
            tabIndex={0}
          >
            {detailLoading ? (
              detailTab === tab.id ? (
                <DetailLoadingState />
              ) : null
            ) : tab.id === 'overview' ? (
              detailTab === tab.id ? (
                <PullRequestOverview
                  projectId={projectId}
                  repositoryPath={repositoryPath}
                  canDecide={canEdit}
                  outdated={checksOutdated}
                  onOpenChange={openChange}
                  onOpenTab={onChangeTab}
                  pullRequest={pullRequest}
                  reviewState={reviewState}
                  comments={canEdit ? comments : undefined}
                >
                  {!terminal && canEdit && (
                    <PullRequestClose
                      source={pullRequest.sourceBranch}
                      target={pullRequest.targetBranch}
                      busy={busy}
                      closing={closing}
                      unsaved={Boolean(progress?.schemaInvalid || saveState === 'error')}
                      onClose={onClose}
                    />
                  )}
                  {tidy && (pullRequest.status === 'merged' || tidy.deleted) && (
                    <DeleteBranch
                      key={pullRequest.id}
                      projectId={projectId}
                      branch={tidy.branch}
                      deleted={tidy.deleted}
                      onChange={(deleted) =>
                        setSourceDeleted({ pullRequestId: pullRequest.id, deleted })
                      }
                    >
                      This pull request is merged, so {pullRequest.sourceBranch} can go.
                    </DeleteBranch>
                  )}
                  {pullRequest.status === 'closed' && canEdit && !tidy?.deleted && (
                    <PullRequestReopen
                      source={pullRequest.sourceBranch}
                      reopening={reopening}
                      error={reopenError}
                      onReopen={() => {
                        setReopening(true);
                        setReopenError(undefined);
                        onReopen()
                          .catch((cause) =>
                            setReopenError(
                              formatUserFacingError(cause, 'This pull request was not reopened.')
                            )
                          )
                          .finally(() => setReopening(false));
                      }}
                    />
                  )}
                </PullRequestOverview>
              ) : null
            ) : tab.id === 'checks' ? (
              detailTab === tab.id ? (
                <PullRequestChecksPanel
                  initialCheckId={initialCheckId}
                  pr={pullRequest}
                  projectId={projectId}
                  repositoryPath={repositoryPath}
                  reportHref={reportHref}
                  outdated={checksOutdated}
                  canRecheck={canRecheck}
                  recheck={
                    canRecheck && canEdit && next !== 'check' && checks.length > 0
                      ? { ...checkButton, disabled: busy || checkButton.disabled }
                      : undefined
                  }
                  rerunning={rerunning}
                  requiresRecheck={Boolean(conflictProgress?.requiresRecheck)}
                  onConflict={
                    pendingConflict && !terminal && !checksOutdated ? openConflict : undefined
                  }
                />
              ) : null
            ) : tab.id === 'activity' ? (
              detailTab === tab.id ? (
                <PullRequestActivityPanel
                  activity={pullRequest.activity ?? []}
                  number={pullRequest.number}
                  projectId={projectId}
                  repositoryPath={repositoryPath}
                />
              ) : null
            ) : (
              <PullRequestMergeReviewPanel
                reading={reading}
                active={detailTab === 'structured-diff'}
                fetchMergeReview={fetchMergeReview}
                key={reviewKey}
                onRerun={onRerun}
                onResolutionChange={onResolutionChange}
                onReviewChange={onReviewChange}
                onSaveStateChange={onSaveStateChange}
                projectId={projectId}
                repositoryPath={repositoryPath}
                pullRequest={pullRequest}
                readOnly={terminal || !canEdit}
                finalizing={closing || merging}
                rerunning={rerunning}
                saveMergeDecision={saveMergeDecision}
              />
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

function DetailLoadingState() {
  return (
    <div className="flex items-center gap-3 rounded-md border border-[var(--stroke-divider)] bg-[var(--surface-card)] p-4 text-sm text-[var(--text-secondary)]">
      <RotateCw aria-hidden="true" className="h-4 w-4 animate-spin" />
      Loading pull request details...
    </div>
  );
}
