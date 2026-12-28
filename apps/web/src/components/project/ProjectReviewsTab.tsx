'use client';

import {
  CaretDown as PhCaretDown,
  CheckCircle as PhCheckCircle,
  FileText as PhFileText,
  GitBranch as PhGitBranch,
  Tilde as PhTilde,
} from '@phosphor-icons/react';
import type { MergeDecision } from '@t3x-dev/core';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  CircleDashed,
  Clock3,
  Copy,
  GitBranch,
  GitMerge,
  GitPullRequest,
  GitPullRequestArrow,
  PencilLine,
  Plus,
  RefreshCw,
  Search,
  SearchX,
  XCircle,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ReviewSections } from '@/components/reviews/ReviewSections';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import { shortHash } from '@/domain/format/formatters';
import { describePullRequestCheck, isUnverifiedPullRequestCheck } from '@/domain/project/checks';
import { communityLocation } from '@/domain/project/community';
import type { PullRequestActivity } from '@/domain/project/pullRequestActivity';
import { changedSlots, summarizeMergeReview } from '@/domain/project/pullRequestMergeReview';
import {
  getProjectIdHistoryPath,
  getProjectIdRepoPath,
  pullRequestsHref,
} from '@/domain/project/repoPath';
import { prReportHref } from '@/domain/project/runNavigation';
import { useActorName, useRecordedUser } from '@/hooks/accounts/useActorLabel';
import { PR_LIST_FRESH_MS, pullRequestListKey } from '@/hooks/projects/usePrefetchPullRequestList';
import type {
  ApiProjectPullRequest,
  ApiProjectPullRequestActivity,
  ApiProjectPullRequestCompareCandidate,
  ApiProjectPullRequestDetail,
} from '@/hooks/projects/useProjectPullRequestsApi';
import { useProjectPullRequestsApi } from '@/hooks/projects/useProjectPullRequestsApi';
import { usePullRequestChangePreview } from '@/hooks/projects/usePullRequestChangePreview';
import {
  type PullRequestReading,
  usePullRequestReading,
} from '@/hooks/projects/usePullRequestReading';
import { useNavigationReadyTiming } from '@/hooks/shared/useNavigationReadyTiming';
import { invalidateQueries, useQuery } from '@/hooks/shared/useQuery';
import { useSessionReadEpoch, useSessionUserId } from '@/hooks/shared/useSession';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import { useSettingsStore } from '@/store/settingsStore';
import { cn } from '@/utils/cn';
import { FirstPullRequest } from './FirstPullRequest';
import createStyles from './ProjectReviewsCreate.module.css';
import detailStyles from './ProjectReviewsDetail.module.css';
import listStyles from './ProjectReviewsList.module.css';
import { PullRequestActivityPanel } from './PullRequestActivityPanel';
import { PullRequestChangePreview } from './PullRequestChangePreview';
import {
  CHECK_STATUS_LABELS,
  CheckIcon,
  type PullRequestCheck,
  PullRequestChecksPanel,
} from './PullRequestChecksPanel';
import { PullRequestFinishActions } from './PullRequestFinishActions';
import {
  type MergeDecisionSaveState,
  type MergeResolutionProgress,
  type MergeReviewLoadState,
  PullRequestMergeReviewPanel,
  type PullRequestMergeReviewPanelProps,
} from './PullRequestMergeReviewPanel';

type PullRequestStatus = 'draft' | 'open' | 'checking' | 'ready' | 'blocked' | 'merged' | 'closed';
type PullRequestListMode = 'open' | 'merged' | 'closed';
type PullRequestView = 'list' | 'create' | 'detail';
type PullRequestDetailTab = (typeof PR_DETAIL_TABS)[number];
type PullRequestCompareStatus = ApiProjectPullRequestCompareCandidate['status'];
type PullRequestConflictSide = 'main' | 'feature';
const PR_LIST_MODES = ['open', 'merged', 'closed'] as const;
const PR_DETAIL_TABS = ['overview', 'structured-diff', 'checks', 'activity'] as const;

const LIST_STATUS_LABELS: Record<PullRequestStatus, string> = {
  draft: 'Draft',
  open: 'Open',
  checking: 'Checks running',
  ready: 'Ready to merge',
  blocked: 'Needs decision',
  merged: 'Merged',
  closed: 'Closed',
};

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
  currentHeads?: ApiProjectPullRequestDetail['current_heads'];
  checkStates?: ApiProjectPullRequest['check_states'];
  requiredAction?: { kind: 'schema_migration'; branch: string } | null;
  author: string;
  authorKind?: 'human' | 'agent' | 'service';
  steward?: string;
  reviewOwner?: string;
  workspace?: string;
  releaseLane?: string;
  linkedWork?: string;
  readinessLabel: string;
  readinessTone: 'success' | 'pending' | 'warning' | 'muted';
  updatedAt: string;
  updatedAtIso?: string;
  checks?: PullRequestCheck[];
  activity?: PullRequestActivity[];
  diffSummary?: PullRequestDiffSummary;
}

function decisionsCanUnblock(pr: ProjectPullRequest) {
  return (
    pr.status === 'blocked' &&
    Boolean(pr.checks?.length) &&
    pr.checks?.every(
      (check) =>
        check.kind === 'conflict_resolution' ||
        ['passed', 'warning', 'not_verified'].includes(check.status)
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

const INITIAL_PULL_REQUESTS: ProjectPullRequest[] = [
  {
    id: 'pr_release_cleanup',
    number: 17,
    title: 'Release note cleanup',
    description:
      'Prepare release-note state for merge into main while retaining provenance and output impact.',
    sourceBranch: 'release-notes/cleanup',
    targetBranch: 'main',
    sourceCommitId: 'sha:12cc0d4',
    targetBaseCommitId: 'sha:6de18a0',
    status: 'ready',
    author: 'Noah Park',
    steward: 'Noah Park',
    reviewOwner: 'Iris Zhang',
    workspace: 'Product foundation',
    releaseLane: '2026.07',
    linkedWork: 'Release notes cleanup workspace',
    readinessLabel: 'ready to merge',
    readinessTone: 'success',
    updatedAt: 'updated 2 days ago',
  },
  {
    id: 'pr_prd_schema_v3',
    number: 18,
    title: 'PRD Schema v3 rollout',
    description: 'Open the schema rollout PR so review can decide migration coverage before merge.',
    sourceBranch: 'schema/prd-v3',
    targetBranch: 'main',
    sourceCommitId: 'sha:5c10b29',
    targetBaseCommitId: 'sha:6de18a0',
    status: 'blocked',
    author: 'Iris Zhang',
    steward: 'Iris Zhang',
    reviewOwner: 'Maya Chen',
    workspace: 'Product foundation',
    releaseLane: 'Schema track',
    linkedWork: 'PRD schema upgrade',
    readinessLabel: 'needs decision',
    readinessTone: 'warning',
    updatedAt: 'updated 1 day ago',
  },
  {
    id: 'pr_audience_handoff',
    number: 19,
    title: 'Audience handoff updates',
    description: 'Move audience handoff state into a reviewable PR before main branch merge.',
    sourceBranch: 'workspace/audience-handoff',
    targetBranch: 'main',
    sourceCommitId: 'sha:8ab61ef',
    targetBaseCommitId: 'sha:6de18a0',
    status: 'draft',
    author: 'Maya Chen',
    workspace: 'Product foundation',
    linkedWork: 'Audience handoff workspace',
    readinessLabel: 'draft',
    readinessTone: 'muted',
    updatedAt: 'updated 18 minutes ago',
  },
  {
    id: 'pr_limitations_copy',
    number: 14,
    title: 'Limitations wording alignment',
    description: 'Merged wording alignment for the limitations state.',
    sourceBranch: 'docs/limitations-copy',
    targetBranch: 'main',
    sourceCommitId: 'sha:72af006',
    targetBaseCommitId: 'sha:12cc0d4',
    status: 'merged',
    author: 'Iris Zhang',
    steward: 'Iris Zhang',
    reviewOwner: 'Noah Park',
    workspace: 'Product foundation',
    linkedWork: 'Limitations wording cleanup',
    readinessLabel: 'merged',
    readinessTone: 'success',
    updatedAt: 'merged 6 days ago',
  },
];

const DETAIL_TABS: Array<{ id: PullRequestDetailTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'structured-diff', label: 'Changes' },
  { id: 'checks', label: 'Checks' },
  { id: 'activity', label: 'Activity' },
];

const BASE_BRANCHES = ['main', 'release/2026-07'];
const INITIAL_COMPARE_CANDIDATES: PullRequestCompareCandidate[] = [
  {
    id: 'compare_outputs_bundle_refresh',
    branch: 'outputs/bundle-refresh',
    baseBranch: 'main',
    title: 'Output bundle refresh',
    description:
      'Refresh generated output bundle state after the latest release-note source changes.',
    headCommitId: 'sha:31af8d2',
    baseCommitId: 'sha:6de18a0',
    updatedAt: 'updated 5 days ago',
    aheadBy: 3,
    behindBy: 0,
    yopsChanges: 18,
    changedNodes: 11,
    outputImpacts: 4,
    sourceRefs: 5,
    schema: 'Output Bundle Schema v1',
    status: 'ready',
    statusLabel: 'Available',
    openPullRequestNumber: null,
  },
  {
    id: 'compare_yschema_contract_source',
    branch: 'yschema-p0/1145-contract-source',
    baseBranch: 'main',
    title: 'YSchema contract source alignment',
    description: 'Align contract source state before promoting the validation contract branch.',
    headCommitId: 'sha:44d2c0b',
    baseCommitId: 'sha:6de18a0',
    updatedAt: 'updated last week',
    aheadBy: 2,
    behindBy: 1,
    yopsChanges: 9,
    changedNodes: 6,
    outputImpacts: 1,
    sourceRefs: 3,
    schema: 'YSchema Contract v1',
    status: 'ready',
    statusLabel: 'Available',
    openPullRequestNumber: null,
  },
  {
    id: 'compare_dev',
    branch: 'dev',
    baseBranch: 'main',
    title: 'Development branch sync',
    description: 'Review development branch state before deciding whether it should merge.',
    headCommitId: 'sha:92bd3aa',
    baseCommitId: 'sha:6de18a0',
    updatedAt: 'updated last week',
    aheadBy: 5,
    behindBy: 2,
    yopsChanges: 24,
    changedNodes: 16,
    outputImpacts: 3,
    sourceRefs: 8,
    schema: 'Product Foundation Schema v2',
    status: 'ready',
    statusLabel: 'Available',
    openPullRequestNumber: null,
  },
];

function toProjectPullRequest(api: ApiProjectPullRequest): ProjectPullRequest {
  const outdated =
    (api.status === 'ready' || api.status === 'blocked') && api.readiness_current === false;
  const readiness = outdated
    ? ({ label: 'checks outdated', tone: 'warning' } as const)
    : api.status === 'ready'
      ? ({ label: 'ready to merge', tone: 'success' } as const)
      : api.status === 'blocked'
        ? ({ label: 'needs decision', tone: 'warning' } as const)
        : api.status === 'checking'
          ? ({ label: 'checking', tone: 'pending' } as const)
          : api.status === 'draft'
            ? ({ label: 'draft', tone: 'muted' } as const)
            : api.status === 'merged'
              ? ({ label: 'merged', tone: 'success' } as const)
              : api.status === 'closed'
                ? ({ label: 'closed', tone: 'muted' } as const)
                : ({ label: 'open', tone: 'pending' } as const);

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
    readinessLabel: readiness.label,
    readinessTone: readiness.tone,
    releaseLane: api.release_lane_id ?? undefined,
    reviewOwner: api.review_owner_id ?? undefined,
    sourceBranch: api.source_branch,
    sourceCommitId: api.source_commit_id,
    status: api.status,
    readinessCurrent: api.readiness_current,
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
  created: 'Created',
  description_updated: 'Description updated',
  status_changed: 'Status changed',
  checks_reran: 'Readiness rerun',
  commented: 'Commented',
  base_updated: 'Reviewed versions updated',
  merged: 'Merged',
  closed: 'Closed',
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
    checkedDecisionRevision,
    requiredAction: api.required_action,
    currentHeads: api.current_heads,
    activity: api.activity.map((item) => ({
      actor: item.actor_id,
      kind: item.type,
      createdAtIso: item.created_at,
      ...(item.details ? { audit: item.details } : {}),
      createdAt: new Date(item.created_at).toLocaleString(),
      detail: item.message,
      id: item.id,
      label: ACTIVITY_LABELS[item.type] ?? item.type,
    })),
    checks: api.checks.map((check) => ({
      kind: check.kind,
      completedAt: check.completed_at,
      detail: describePullRequestCheck(check.message ?? 'No additional details.'),
      id: check.id,
      label: check.title,
      status:
        check.status === 'passed' && isUnverifiedPullRequestCheck(check.message ?? '')
          ? 'not_verified'
          : check.status,
    })),
    diffSummary: {
      changedNodes: api.diff_summary.changed_nodes,
      outputImpacts: api.diff_summary.output_impacts,
      sourceRefs: api.diff_summary.source_refs,
      yopsOperations: api.diff_summary.yops_operations,
    },
  };
}

function withLocalPullRequestDetail(
  pullRequest: ProjectPullRequest,
  candidate?: PullRequestCompareCandidate
): ProjectPullRequest {
  const mergeStatus =
    pullRequest.status === 'ready' || pullRequest.status === 'merged'
      ? 'passed'
      : pullRequest.status === 'blocked'
        ? 'blocked'
        : pullRequest.status === 'closed'
          ? 'warning'
          : 'pending';
  const activity: PullRequestActivity[] = [
    {
      createdAt: pullRequest.updatedAt,
      detail: `${pullRequest.author} opened this pull request.`,
      id: `${pullRequest.id}:activity:created`,
      label: 'Created',
    },
  ];
  if (pullRequest.status === 'merged') {
    activity.push({
      createdAt: pullRequest.updatedAt,
      detail: 'Pull request merged through deterministic merge.',
      id: `${pullRequest.id}:activity:merged`,
      label: 'Merged',
    });
  } else if (pullRequest.status === 'closed') {
    activity.push({
      createdAt: pullRequest.updatedAt,
      detail: 'Pull request closed without merging.',
      id: `${pullRequest.id}:activity:closed`,
      label: 'Closed',
    });
  }

  return {
    ...pullRequest,
    activity,
    checks: [
      {
        detail: `${pullRequest.sourceCommitId} exists on ${pullRequest.sourceBranch}.`,
        id: `${pullRequest.id}:check:source`,
        label: 'Source commit',
        status: 'passed',
      },
      {
        detail: `${pullRequest.targetBaseCommitId} exists on ${pullRequest.targetBranch}.`,
        id: `${pullRequest.id}:check:target`,
        label: 'Target commit',
        status: 'passed',
      },
      {
        detail:
          mergeStatus === 'blocked'
            ? 'A merge-level decision is still required.'
            : mergeStatus === 'warning'
              ? 'Pull request closed before merge simulation completed.'
              : 'Deterministic merge simulation reflects the current PR status.',
        id: `${pullRequest.id}:check:merge`,
        label: 'Merge simulation',
        status: mergeStatus,
      },
    ],
    diffSummary: {
      changedNodes: candidate?.changedNodes ?? 0,
      outputImpacts: candidate?.outputImpacts ?? 0,
      sourceRefs: candidate?.sourceRefs ?? 0,
      yopsOperations: candidate?.yopsChanges ?? 0,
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

function resultCommitHref(pr: ProjectPullRequest, projectId?: string, repositoryPath?: string) {
  if (!projectId || pr.status !== 'merged' || !pr.mergeCommitId) return undefined;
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
  reviewSource,
  initialDetailTab,
  initialCheckId,
  onDetailTabChange,
  onPullRequestNumberChange,
}: {
  projectId?: string;
  canEdit?: boolean;
  repositoryPath?: string;
  initialPullRequestNumber?: number;
  reviewSource?: string | null;
  initialDetailTab?: string;
  initialCheckId?: string;
  onDetailTabChange?: (tab: PullRequestDetailTab) => void;
  onPullRequestNumberChange?: (number?: number) => void;
} = {}) {
  const {
    closePullRequest: closeProjectPullRequest,
    createPullRequest: createProjectPullRequest,
    fetchCompareCandidates,
    fetchMergeReview,
    fetchPullRequest: fetchProjectPullRequest,
    fetchPullRequests,
    mergePullRequest: mergeProjectPullRequest,
    rerunReadiness: rerunProjectPullRequestReadiness,
    saveMergeDecision,
  } = useProjectPullRequestsApi();
  const [pullRequests, setPullRequests] = useState(() => (projectId ? [] : INITIAL_PULL_REQUESTS));
  const design = useSettingsStore((state) => state.designVariant);
  const [previewId, setPreviewId] = useState<string>();
  const listId = useId();
  const searchInput = useRef<HTMLInputElement>(null);
  const [baseBranches, setBaseBranches] = useState(() => (projectId ? [] : BASE_BRANCHES));
  const [compareCandidates, setCompareCandidates] = useState(() =>
    projectId ? [] : INITIAL_COMPARE_CANDIDATES
  );
  const scope = { projectId: projectId ?? 'preview' };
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
  const [view, setView] = useState<PullRequestView>(initialPullRequestNumber ? 'detail' : 'list');
  const [selectedId, setSelectedId] = useState(
    projectId ? '' : (INITIAL_PULL_REQUESTS[0]?.id ?? '')
  );
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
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
    enabled: Boolean(projectId && view === 'list'),
    queryKey: pullRequestListKey(
      projectId ?? '',
      mode,
      statusFilter,
      listQuery,
      cursors.at(-1),
      listVersion
    ),
    staleTime: PR_LIST_FRESH_MS,
    queryFn: (signal) =>
      fetchPullRequests(projectId!, {
        limit: 20,
        before: cursors.at(-1),
        status: mode === 'open' ? 'active' : 'merged',
        state: mode === 'open' ? (statusFilter === 'all' ? undefined : statusFilter) : mode,
        query: listQuery || undefined,
        signal,
      }),
  });
  const listLoading = listRead.isLoading || (Boolean(projectId) && searchTerm !== listQuery);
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
    if (!projectId) return;
    invalidateQueries(listPrefix);
    setListVersion((version) => version + 1);
    setPath(undefined);
  }
  const [completed, setCompleted] = useState<ProjectPullRequest | null>(null);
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
  const [detailError, setDetailError] = useState<string | null>(null);
  const [createForm, setCreateForm] = useState(() => ({
    title: projectId ? '' : 'Output bundle refresh',
    description: projectId
      ? ''
      : 'Refresh generated output bundle state after the latest release-note source changes.',
    sourceBranch: projectId ? '' : 'outputs/bundle-refresh',
    targetBranch: 'main',
  }));
  const [apiError, setApiError] = useState<string | null>(null);
  const [conflictDecision, setConflictDecision] = useState<MergeDecision | null>(null);
  const [conflictProgress, setConflictProgress] = useState<MergeResolutionProgress | null>(null);
  const [resolutionError, setResolutionError] = useState<string | null>(null);
  const handleResolutionChange = useCallback(
    (decision: MergeDecision | null, progress: MergeResolutionProgress) => {
      setConflictDecision(decision);
      setConflictProgress(progress);
    },
    []
  );
  const openedDeepLink = useRef<string | null>(null);

  useEffect(() => {
    if (!projectId) return;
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
        if (mapped.status === 'blocked' && !requestedTab) setDetailTab('structured-diff');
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
    if (!projectId || view !== 'create') return;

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
    if (!projectId) return;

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
  const filterUnavailable = Boolean(projectId && !everLoaded.current && listUnavailable);
  const changeListMode = (nextMode: PullRequestListMode) => {
    setCompleted(null);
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
    setCompleted(null);
    setHighlightedId(null);
    setCloseError(null);
    setMergeError(null);
    setReadinessError(null);
    setDetailError(null);
    setConflictDecision(null);
    setConflictProgress(null);
    setResolutionError(null);
    if (!refresh) setDetailTab(preferredDetailTab);

    if (!refresh && projectId && onPullRequestNumberChange) {
      // The route loads the full record. A list row cannot authorize detail actions.
      onPullRequestNumberChange(pullRequest.number);
      return;
    }
    setSelectedId(pullRequest.id);
    setView('detail');

    if (!projectId) {
      const candidate = compareCandidates.find(
        (item) =>
          item.branch === pullRequest.sourceBranch && item.baseBranch === pullRequest.targetBranch
      );
      const detailed = withLocalPullRequestDetail(pullRequest, candidate);
      setPullRequests((items) => items.map((item) => (item.id === detailed.id ? detailed : item)));
      return;
    }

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
      .finally(() => {
        setDetailLoadingId(null);
      });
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
    if (!projectId) return;

    setSelectedId('');
    setHighlightedId(null);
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
      .finally(() => setDetailLoadingId(null));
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

  const createLocalPullRequest = () => {
    const nextNumber = Math.max(0, ...pullRequests.map((item) => item.number)) + 1;
    const nowLabel = 'created just now';
    const next: ProjectPullRequest = {
      id: `pr_${nextNumber}`,
      number: nextNumber,
      title: createForm.title.trim() || 'Untitled pull request',
      description: createForm.description,
      sourceBranch: createForm.sourceBranch,
      targetBranch: createForm.targetBranch,
      sourceCommitId: 'sha:pending',
      targetBaseCommitId: 'sha:6de18a0',
      status: 'open',
      author: 'You',
      readinessLabel: 'checks queued',
      readinessTone: 'pending',
      updatedAt: nowLabel,
    };

    editedCreateFields.current = { title: false, description: false };
    setPullRequests((items) => [next, ...items]);
    markCompareCandidateOpened(next.sourceBranch, next.targetBranch, next.number);
    setSelectedId(next.id);
    setHighlightedId(next.id);
    showMode('open');
    status.show('all');
    setQuery('');
    setView('list');
    return next;
  };

  const createPullRequest = () => {
    if (!canCreatePullRequest || creating || !selectedCompareCandidate?.baseCommitId) return;

    if (!projectId) {
      createLocalPullRequest();
      return;
    }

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
        setApiError(null);
        if (mapped.status === 'blocked') {
          openPullRequest(mapped);
          return;
        }
        setSelectedId(mapped.id);
        setHighlightedId(mapped.id);
        showMode('open');
        status.show('all');
        setQuery('');
        setView('list');
        setApiError(null);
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

  const showFinishedPullRequest = (finished: ProjectPullRequest) => {
    invalidateList();
    setPullRequests((items) =>
      items.map((item) =>
        item.id === finished.id || item.number === finished.number ? finished : item
      )
    );
    setCompleted(finished);
    onPullRequestNumberChange?.(undefined);
    setSelectedId(finished.id);
    setHighlightedId(finished.id);
    showMode(finished.status === 'merged' ? 'merged' : 'closed');
    setQuery('');
    setCloseError(null);
    setMergeError(null);
    setReadinessError(null);
    setView('list');
  };

  const canMergePullRequest = (pullRequest: ProjectPullRequest) =>
    pullRequest.readinessCurrent !== false &&
    !pullRequest.requiredAction &&
    (conflictProgress?.unresolved ?? 0) === 0 &&
    (pullRequest.status === 'ready' ||
      (pullRequest.status === 'blocked' &&
        conflictDecision !== null &&
        (!projectId || decisionsCanUnblock(pullRequest))));

  /** Local fixture PRs have no merge draft; one side settles their single sample conflict. */
  const applyResolution = (side: PullRequestConflictSide | null) => {
    setResolutionError(null);
    setConflictDecision(
      side === null
        ? null
        : {
            conflictResolutions: { fixture: side === 'feature' ? 'source' : 'target' },
            keepFromSource: [],
            keepFromTarget: [],
            keepRelationsFromSource: true,
            keepRelationsFromTarget: true,
          }
    );
  };

  const mergePullRequest = (pullRequest: ProjectPullRequest, revision?: number) => {
    if (
      !canEdit ||
      !canMergePullRequest(pullRequest) ||
      mergingId ||
      closingId ||
      (projectId && (!pullRequest.mergeDraftId || revision === undefined))
    )
      return;

    setMergingId(pullRequest.id);
    setMergeError(null);

    if (!projectId) {
      showFinishedPullRequest({
        ...pullRequest,
        readinessLabel: 'merged',
        readinessTone: 'success',
        status: 'merged',
        updatedAt: 'merged just now',
      });
      setMergingId(null);
      return;
    }

    mergeProjectPullRequest(projectId, {
      expected_review: {
        draft_id: pullRequest.mergeDraftId!,
        decision_revision: revision!,
        check_ids: pullRequest.checks?.map((check) => check.id) ?? [],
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

    if (!projectId) {
      showFinishedPullRequest({
        ...pullRequest,
        readinessLabel: 'closed',
        readinessTone: 'muted',
        status: 'closed',
        updatedAt: 'closed just now',
      });
      setClosingId(null);
      return;
    }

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

    if (!projectId) {
      const nextStatus = ['open', 'draft'].includes(pullRequest.status)
        ? 'ready'
        : pullRequest.status;
      const next: ProjectPullRequest = {
        ...pullRequest,
        readinessLabel: nextStatus === 'ready' ? 'ready to merge' : pullRequest.readinessLabel,
        readinessTone: nextStatus === 'ready' ? 'success' : pullRequest.readinessTone,
        status: nextStatus,
        updatedAt: 'readiness checked just now',
      };
      const candidate = compareCandidates.find(
        (item) => item.branch === next.sourceBranch && item.baseBranch === next.targetBranch
      );
      const detailed = withLocalPullRequestDetail(next, candidate);
      detailed.activity = [
        ...(pullRequest.activity ?? detailed.activity ?? []),
        {
          createdAt: 'just now',
          detail: 'Merge readiness checks rerun.',
          id: `${pullRequest.id}:activity:rerun`,
          label: 'Readiness rerun',
        },
      ];
      setPullRequests((items) => items.map((item) => (item.id === detailed.id ? detailed : item)));
      setRerunningId(null);
      return;
    }

    rerunProjectPullRequestReadiness(projectId, { number: pullRequest.number })
      .then((updated) => {
        const mapped = toProjectPullRequestDetail(updated);
        invalidateList();
        setPullRequests((items) => items.map((item) => (item.id === mapped.id ? mapped : item)));
        setConflictDecision(null);
        setConflictProgress(null);
        if (mapped.status === 'blocked')
          setDetailTab((tab) => (tab === 'checks' ? tab : 'structured-diff'));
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

  if (view === 'create') {
    return (
      <PullRequestCreateView
        comparisonStale={comparisonStale}
        projectId={projectId}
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
          projectId &&
          reviewSource ===
            communityLocation(
              projectId,
              repositoryPath ?? getProjectIdRepoPath(projectId),
              'pr-' + selectedPullRequest.number
            )
            ? reviewSource
            : undefined
        }
        reportHref={
          projectId
            ? prReportHref(
                repositoryPath ?? getProjectIdRepoPath(projectId),
                selectedPullRequest.number,
                selectedPullRequest.id,
                reviewSource
              )
            : undefined
        }
        key={selectedPullRequest.id + '-' + detailGeneration}
        canEdit={canEdit}
        onRefresh={() => openPullRequest(selectedPullRequest, true)}
        verifyVersions={
          projectId
            ? async () => {
                const fresh = await fetchProjectPullRequest(projectId, selectedPullRequest.number);
                const ids = new Set(selectedPullRequest.checks?.map((check) => check.id));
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
              }
            : undefined
        }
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
        onApplyResolution={applyResolution}
        onResolutionChange={handleResolutionChange}
        onBack={() => {
          onPullRequestNumberChange?.(undefined);
          setView('list');
        }}
        onClose={() => closePullRequest(selectedPullRequest)}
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

  const resultHref = completed ? resultCommitHref(completed, projectId, repositoryPath) : undefined;
  const preview = visiblePullRequests.find((pr) => pr.id === previewId) ?? visiblePullRequests[0];

  function renderChecks(pullRequest: ProjectPullRequest) {
    const summary = describeCheckStates(pullRequest);
    return projectId ? (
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
    ) : (
      <span className={listStyles.checkSummary}>{summary}</span>
    );
  }

  function renderRow(pullRequest: ProjectPullRequest) {
    return (
      <li className={listStyles.item} key={pullRequest.id}>
        <PullRequestRow
          author={authorName(pullRequest, actorName)}
          highlighted={pullRequest.id === highlightedId}
          onOpen={() => openPullRequest(pullRequest)}
          pullRequest={pullRequest}
        />
        {renderChecks(pullRequest)}
      </li>
    );
  }

  // Only the unfiltered, repository-wide counts prove that there is no PR
  // history. A blank tab, filtered page or failed read keeps its list controls.
  if (
    view === 'list' &&
    projectId &&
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
        <header className={listStyles.pageHeader}>
          <div>
            <h1>Pull requests</h1>
            <ReviewSections repositoryPath={repositoryPath} pullRequests />
          </div>
        </header>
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
      </section>
    );
  }
  return (
    <section className={listStyles.listPage}>
      <header className={listStyles.pageHeader}>
        <div>
          <h1>Pull requests</h1>
          <ReviewSections repositoryPath={repositoryPath} pullRequests />
        </div>
        {canEdit && !filterUnavailable ? (
          <Button
            aria-label="Create PR"
            className={listStyles.newButton}
            onClick={() => {
              setApiError(null);
              setView('create');
            }}
            type="button"
          >
            <Plus aria-hidden="true" />
            New pull request
          </Button>
        ) : !canEdit ? (
          <span className={listStyles.resultCount}>Read-only access</span>
        ) : null}
      </header>
      {completed &&
        !hasListFilters &&
        completed.id === highlightedId &&
        mode === completed.status && (
          <output aria-live="polite" className={listStyles.receipt}>
            <span>
              PR #{completed.number}{' '}
              {completed.status === 'merged'
                ? `merged into ${completed.targetBranch}.`
                : `closed without merging. ${completed.targetBranch} was not changed by this PR.`}
            </span>
            {resultHref && completed.mergeCommitId && (
              <Link href={resultHref} title={completed.mergeCommitId}>
                Result commit <code>{shortHash(completed.mergeCommitId)}</code>{' '}
                <ArrowRight aria-hidden="true" />
              </Link>
            )}
            <button onClick={() => openPullRequest(completed)} type="button">
              View PR #{completed.number}
            </button>
          </output>
        )}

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
                <option value="ready">Ready to merge</option>
                <option value="checking">Checks running</option>
                <option value="open">Open · awaiting checks</option>
                <option value="blocked">Needs decision</option>
                <option value="draft">Draft</option>
              </select>
              <ChevronDown aria-hidden="true" />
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
          design === 'design3' && mode === 'open' ? (
            <div className={listStyles.reviewBoard}>
              {[
                { label: 'Needs attention', bucket: 'attention' },
                { label: 'In progress', bucket: 'progress' },
                { label: 'Ready', bucket: 'ready' },
              ].map(({ label, bucket }) => {
                const items = visiblePullRequests.filter((pr) => readinessLane(pr) === bucket);
                return (
                  <section key={bucket} aria-label={label} data-lane={bucket}>
                    <header>
                      <h2>{label}</h2>
                      <span>{items.length}</span>
                    </header>
                    {items.length ? (
                      <PullRequestList>{items.map(renderRow)}</PullRequestList>
                    ) : (
                      <p className={listStyles.blankLane}>No matching PRs</p>
                    )}
                  </section>
                );
              })}
            </div>
          ) : design === 'design2' && preview ? (
            <div className={listStyles.reviewBrowser}>
              <nav aria-label="Pull request index">
                {visiblePullRequests.map((pr) => (
                  <button
                    key={pr.id}
                    type="button"
                    aria-pressed={pr.id === preview.id}
                    onClick={() => setPreviewId(pr.id)}
                  >
                    <small>
                      #{pr.number}
                      {pr.id === highlightedId && ' · New'}
                    </small>
                    <strong>{pr.title}</strong>
                  </button>
                ))}
              </nav>
              <article aria-label="Pull request preview">
                <div className={listStyles.previewBranches}>
                  <ListReadinessBadge pullRequest={preview} />
                  {renderChecks(preview)}
                </div>
                <h2>{preview.title}</h2>
                <p className={listStyles.previewBranches}>
                  <code>{preview.sourceBranch}</code>
                  <ArrowRight size={14} aria-hidden="true" />
                  <code>{preview.targetBranch}</code>
                </p>
                {preview.description && <p>{preview.description}</p>}
                <p className={listStyles.previewBranches}>
                  {preview.author && (
                    <span title={preview.author}>{authorName(preview, actorName)} · </span>
                  )}
                  <time dateTime={preview.updatedAtIso}>{preview.updatedAt}</time>
                </p>
                <Button variant="outline" onClick={() => openPullRequest(preview)}>
                  Open PR #{preview.number}
                  <ArrowRight size={14} aria-hidden="true" />
                </Button>
              </article>
            </div>
          ) : (
            <PullRequestList>{visiblePullRequests.map(renderRow)}</PullRequestList>
          )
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

function readinessLane(pr: ProjectPullRequest) {
  if (pr.status === 'blocked' || (pr.status === 'ready' && pr.readinessCurrent === false))
    return 'attention';
  return pr.status === 'ready' ? 'ready' : 'progress';
}

function describeCheckStates(pr: ProjectPullRequest) {
  const states = pr.checkStates ?? pr.checks;
  if (!states) return 'View checks';
  if (!states.length)
    return pr.status === 'open' || pr.status === 'checking' ? 'No results yet' : 'None recorded';
  if (pr.readinessCurrent === false && (pr.status === 'ready' || pr.status === 'blocked')) {
    return `${states.length} previous`;
  }
  for (const status of ['failed', 'blocked', 'running', 'pending', 'warning'] as const) {
    const matches = states.filter((check) => check.status === status);
    if (matches.length) {
      if (pr.status === 'merged' || pr.status === 'closed') return `${states.length} recorded`;
      return `${matches.length} ${status}${status === 'warning' && matches.length !== 1 ? 's' : ''} · ${states.length} total`;
    }
  }
  return `${states.length} recorded`;
}

function PullRequestList({ children }: { children: React.ReactNode }) {
  return (
    <div className={listStyles.listFrame}>
      <div className={listStyles.columnHeaders} aria-hidden="true">
        <span>Pull request</span>
        <span>Author</span>
        <span>Source → Target</span>
        <span>Checks</span>
        <span>Status</span>
        <span>Updated</span>
      </div>
      <ul className={listStyles.rows}>{children}</ul>
    </div>
  );
}

/** Demo and older records already hold a display name. */
function authorName(
  pullRequest: ProjectPullRequest,
  actorName: (id: string) => string | undefined
) {
  return actorName(pullRequest.author) ?? pullRequest.author;
}

function PullRequestRow({
  author,
  highlighted,
  onOpen,
  pullRequest,
}: {
  author: string;
  highlighted: boolean;
  onOpen: () => void;
  pullRequest: ProjectPullRequest;
}) {
  const metaId = useId();
  return (
    <button
      aria-label={`View PR #${pullRequest.number}: ${pullRequest.title}`}
      aria-describedby={`${metaId}-by ${metaId}-direction ${metaId}`}
      className={listStyles.row}
      onClick={onOpen}
      type="button"
    >
      <span className={listStyles.title}>
        <small>#{pullRequest.number}</small>
        <span>
          {pullRequest.title}
          {highlighted ? (
            <em>
              {pullRequest.status === 'merged'
                ? 'Just merged'
                : pullRequest.status === 'closed'
                  ? 'Just closed'
                  : 'New'}
            </em>
          ) : null}
        </span>
      </span>
      <span className={listStyles.author} title={pullRequest.author} id={`${metaId}-by`}>
        <span className="sr-only">By </span>
        {author || '—'}
      </span>
      <span className={listStyles.branches} id={`${metaId}-direction`}>
        <code>{pullRequest.sourceBranch}</code>
        <span className={listStyles.branchTarget}>
          <ArrowRight aria-hidden="true" />
          <span className="sr-only">into </span>
          <code>{pullRequest.targetBranch}</code>
        </span>
      </span>
      <span id={metaId} className={listStyles.rowMeta}>
        <ListReadinessBadge pullRequest={pullRequest} />
        <time
          className={listStyles.updated}
          dateTime={pullRequest.updatedAtIso}
          title={pullRequest.updatedAt}
        >
          {pullRequest.updatedAtIso
            ? new Date(pullRequest.updatedAtIso).toLocaleString('en-US', {
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                hour12: false,
              })
            : pullRequest.updatedAt}
        </time>
      </span>
    </button>
  );
}

function ListReadinessBadge({
  pullRequest,
  checkingLabel,
}: {
  pullRequest: ProjectPullRequest;
  checkingLabel?: string;
}) {
  const icons = {
    ready: CheckCircle2,
    blocked: CircleAlert,
    checking: RefreshCw,
    open: Clock3,
    draft: CircleDashed,
    merged: GitMerge,
    closed: XCircle,
  };
  const outdated =
    (pullRequest.status === 'ready' || pullRequest.status === 'blocked') &&
    pullRequest.readinessCurrent === false;
  const Icon = outdated ? Clock3 : icons[pullRequest.status];

  return (
    <span
      className={cn(
        listStyles.readiness,
        outdated && listStyles.outdated,
        pullRequest.status === 'merged'
          ? listStyles.readinessMerged
          : pullRequest.status === 'ready' && !outdated
            ? listStyles.readinessSuccess
            : pullRequest.status === 'blocked'
              ? listStyles.readinessWarning
              : listStyles.readinessMuted
      )}
    >
      <Icon
        aria-hidden="true"
        className={pullRequest.status === 'checking' ? listStyles.checking : undefined}
      />
      {outdated ? (
        <>
          <span>Checks outdated</span>
          <span aria-hidden="true">·</span>
          <span>{pullRequest.status === 'ready' ? 'Previously ready' : 'Previously blocked'}</span>
        </>
      ) : pullRequest.status === 'open' && pullRequest.readinessLabel === 'checks queued' ? (
        'Checks queued'
      ) : pullRequest.status === 'checking' && checkingLabel ? (
        checkingLabel
      ) : (
        LIST_STATUS_LABELS[pullRequest.status]
      )}
    </span>
  );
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
      detail: `${selectedCandidate.statusLabel}. The source branch has no commits ahead of this base.`,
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

function PullRequestCreateView({
  comparisonStale,
  projectId,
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
  selectedCandidate,
}: {
  projectId?: string;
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
      ? RefreshCw
      : state.tone === 'ready'
        ? CheckCircle2
        : state.tone === 'warning'
          ? CircleAlert
          : CircleDashed;

  return (
    <section className={createStyles.page}>
      <header className={createStyles.header}>
        <nav aria-label="Breadcrumb" className={createStyles.breadcrumb}>
          <button disabled={creating} onClick={onBack} type="button">
            Pull requests
          </button>
          <span aria-hidden="true">/</span>
          <span aria-current="page">New</span>
        </nav>
        <h1>New pull request</h1>
      </header>

      <section aria-label="Branch comparison" className={createStyles.comparison}>
        <div className={createStyles.branchBar}>
          <div className={createStyles.branchField}>
            <span id={`${createId}-source-label`}>Source branch</span>
            <CreateBranchSelect
              ariaLabel="Source branch"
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
                        selectedCandidate.sourceNumber ?? fieldPreview.headNumber
                      )
                    : '—'}
              </code>
            </small>
          </div>
          <ArrowRight aria-hidden="true" className={createStyles.branchArrow} />
          <div className={createStyles.branchField}>
            <span id={`${createId}-base-label`}>Base branch</span>
            <CreateBranchSelect
              ariaLabel="Base branch"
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
                          (diverged ? undefined : fieldPreview.baselineNumber)
                      )
                    : '—'}
              </code>
            </small>
          </div>
          {!compareError && !comparisonStale && (
            <Button
              aria-label="Refresh branch comparisons"
              className={createStyles.refreshButton}
              disabled={compareLoading || creating}
              onClick={onRefresh}
              type="button"
              variant="canvas-ghost"
            >
              <RefreshCw
                aria-hidden="true"
                className={compareLoading ? createStyles.spinning : undefined}
              />
              Refresh
            </Button>
          )}
        </div>
        {comparable && baseline ? (
          <div className={createStyles.baseline}>
            <span>
              {diverged ? 'Common ancestor' : 'Comparison baseline'}{' '}
              <code title={baseline}>
                {compareCommitLabel(
                  baseline,
                  comparable.ancestorNumber ?? fieldPreview.baselineNumber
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
              <span>Read only</span>
            </div>
            <p>
              {comparable
                ? `What differs between ${diverged ? 'the common ancestor' : comparable.baseBranch} and ${comparable.branch}.`
                : compareError
                  ? 'Preview unavailable until branch comparisons load.'
                  : selectedCandidate?.status === 'unavailable'
                    ? 'Field changes cannot be determined for this comparison.'
                    : 'Select branches with commits to preview their changes.'}
            </p>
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
            {fieldPreview.changes && !fieldPreview.error && comparable ? (
              <PullRequestChangePreview
                key={JSON.stringify([baseline, comparable.headCommitId])}
                baseBranch={diverged ? 'Common ancestor' : comparable.baseBranch}
                changes={fieldPreview.changes}
                sourceBranch={comparable.branch}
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
            {!projectId ? <p className={createStyles.author}>Author · YOps (demo)</p> : null}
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
                <RefreshCw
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
                <RefreshCw aria-hidden="true" className={createStyles.spinning} />
              ) : (
                <GitPullRequest aria-hidden="true" />
              )}
              {creating ? 'Creating...' : 'Create pull request'}
            </Button>
            <button
              className={createStyles.backLink}
              disabled={creating}
              onClick={onBack}
              type="button"
            >
              Back to pull requests
            </button>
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
  onApplyResolution,
  onBack,
  onClose,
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
  detailTab: PullRequestDetailTab;
  fetchMergeReview: PullRequestMergeReviewPanelProps['fetchMergeReview'];
  mergeError: CommandProblem | null;
  onVerifyError: (message: string) => void;
  merging: boolean;
  onApplyResolution: (side: PullRequestConflictSide | null) => void;
  onBack: () => void;
  onClose: () => void;
  onChangeTab: (tab: PullRequestDetailTab) => void;
  onMerge: (revision?: number) => void;
  onRerun: () => void;
  onResolutionChange: PullRequestMergeReviewPanelProps['onResolutionChange'];
  projectId?: string;
  pullRequest: ProjectPullRequest;
  readinessError: string | null;
  repositoryPath?: string;
  resolutionError: string | null;
  rerunning: boolean;
  saveMergeDecision: PullRequestMergeReviewPanelProps['saveMergeDecision'];
}) {
  const [copied, setCopied] = useState(false);
  const tabsId = useId();
  // Keep one review session across tabs so pending decision saves are not discarded.
  const recordedUser = useRecordedUser(
    pullRequest.authorKind === 'human' ? pullRequest.author : undefined
  );
  const actorName = useActorName([pullRequest.author], projectId);
  const authorLabel = recordedUser ?? authorName(pullRequest, actorName);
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
  const reviewState =
    loadedReview?.key === reviewKey
      ? loadedReview
      : {
          review: null,
          loading: Boolean(projectId && pullRequest.mergeDraftId),
          error: null,
          requiredAction: null,
        };
  const reading = usePullRequestReading(projectId, pullRequest.number, reviewState.review);
  const saveState = savedDecision?.key === reviewKey ? savedDecision.state : 'idle';
  const terminal = ['merged', 'closed'].includes(pullRequest.status);
  const canRecheck = ['draft', 'open', 'ready', 'blocked'].includes(pullRequest.status);
  const draft = pullRequest.status === 'draft';
  const awaitingResults = pullRequest.status === 'checking';
  const firstCheck = canRecheck && !pullRequest.checks?.length;
  const checkAction = draft
    ? 'Run checks & leave draft'
    : firstCheck
      ? 'Run checks'
      : 'Rerun checks';
  const checksOutdated =
    !terminal &&
    (pullRequest.status === 'ready' || pullRequest.status === 'blocked') &&
    pullRequest.readinessCurrent === false;
  const migrationAction = checksOutdated
    ? null
    : (pullRequest.requiredAction ?? reviewState.requiredAction);
  const comparisonBlocker =
    projectId && !terminal
      ? draft
        ? 'Running checks moves this PR out of draft. It will be ready or blocked.'
        : awaitingResults
          ? 'Checks are running. Refresh this PR to see the latest results.'
          : checksOutdated
            ? 'Recorded checks apply to old branch versions. Rerun checks for the current heads.'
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
  const busy = closing || merging || rerunning || detailLoading || saveState === 'saving';
  const unblocked = conflictResolved && (!projectId || decisionsCanUnblock(pullRequest));
  const mustFinishChanges =
    conflictProgress?.incompleteObject ||
    conflictProgress?.requiresRecheck ||
    saveState === 'error';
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
  const checks = pullRequest.checks ?? [];
  const pendingConflict = reviewState.review?.nodes.find((node) =>
    conflictProgress?.unresolvedPaths?.includes(node.path)
  );
  const passedChecks = checks.filter((check) => check.status === 'passed').length;
  const unverified = checks.filter((check) => check.status === 'not_verified');
  const progress = projectId && !reviewState.review ? null : conflictProgress;
  const readinessMessage = terminal
    ? pullRequest.status === 'merged'
      ? `Merged into ${pullRequest.targetBranch}.`
      : 'Closed without merging.'
    : comparisonBlocker
      ? comparisonBlocker
      : saveState === 'error'
        ? 'Local decisions have not been saved. Review the problem in Changes.'
        : progress?.schemaInvalid
          ? 'Fix the invalid Schema or content value in Changes to save.'
          : progress?.schemaAttention || progress?.requiresRecheck
            ? progress.unresolvedPaths?.length
              ? 'Resolve the remaining content conflicts, then recheck the combined result.'
              : progress.requiresRecheck
                ? 'Recheck the combined Schema and content in Changes.'
                : 'Review the Schema and content issues in Changes.'
            : progress?.incompleteObject
              ? 'Finish all conflicting fields in this object to save its choices.'
              : unblocked
                ? saveState === 'saving'
                  ? 'All conflicts decided. Saving decisions…'
                  : 'All conflicts decided. Merge is ready.'
                : progress && progress.unresolved > 0
                  ? progress.total === 1
                    ? 'One conflict still needs a decision.'
                    : `${progress.unresolved} of ${progress.total} conflicts still need a decision.`
                  : pullRequest.status === 'blocked'
                    ? 'Review the blocked checks and unresolved changes.'
                    : ready
                      ? unverified.length
                        ? `The server reports this PR as ready. No verification was recorded for ${unverified.map((c) => c.label).join(', ')}.`
                        : checks.length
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
    unverified.length ? `Not verified: ${unverified.map((item) => item.label).join(', ')}` : '',
    ...checks.filter((item) => item.status === 'warning').map((item) => 'Warning: ' + item.label),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <section className={detailStyles.page}>
      <header className={detailStyles.header}>
        {communityHref && !busy && (
          <Link className={detailStyles.breadcrumb} href={communityHref}>
            <ArrowLeft aria-hidden="true" />
            Back to Community
          </Link>
        )}
        <button className={detailStyles.breadcrumb} disabled={busy} onClick={onBack} type="button">
          <ArrowLeft aria-hidden="true" /> Pull requests / <strong>#{pullRequest.number}</strong>
        </button>
        <div className={detailStyles.titleRow}>
          <h1>{pullRequest.title}</h1>
          {!terminal && (mergeError || closeError || detailError) ? (
            <span className={cn(listStyles.readiness, listStyles.readinessWarning)}>
              <CircleAlert aria-hidden="true" />
              {closeError?.denied
                ? 'Project edit permission required'
                : mergeError?.denied
                  ? 'Merge permission required'
                  : 'Refresh required'}
            </span>
          ) : (
            <ListReadinessBadge
              checkingLabel={
                awaitingResults || rerunning
                  ? undefined
                  : reviewState.loading
                    ? 'Loading comparison'
                    : saveState === 'saving'
                      ? 'Saving choices'
                      : undefined
              }
              pullRequest={{
                ...pullRequest,
                status: checksOutdated ? pullRequest.status : readinessStatus,
              }}
            />
          )}
        </div>
        <fieldset className={detailStyles.refs} aria-label="Merge direction">
          <span>
            <GitBranch aria-hidden="true" />
            <b>{pullRequest.sourceBranch}</b>
            <code>{shortHash(pullRequest.sourceCommitId)}</code>
          </span>
          <ArrowRight aria-label="into" />
          <span>
            <GitBranch aria-hidden="true" />
            <b>{pullRequest.targetBranch}</b>
            <code>{shortHash(pullRequest.targetBaseCommitId)}</code>
          </span>
        </fieldset>
        <div className={detailStyles.metadata}>
          <span title={pullRequest.author}>Opened by {authorLabel ?? pullRequest.author}</span>
          <span>
            Updated <time dateTime={pullRequest.updatedAtIso}>{pullRequest.updatedAt}</time>
          </span>
          {reviewState.review ? (
            <span>
              Common ancestor{' '}
              <code>
                {reviewState.review.merge_base_commit_id
                  ? shortHash(reviewState.review.merge_base_commit_id)
                  : 'None'}
              </code>
            </span>
          ) : null}
        </div>
      </header>

      {error ? (
        <div className={detailStyles.notice} role="alert">
          {error}
        </div>
      ) : null}
      {projectId && migrationAction ? (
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
                <OverviewPanel
                  authorLabel={authorLabel}
                  reading={reading}
                  progress={progress}
                  outdated={checksOutdated}
                  resultHref={resultCommitHref(pullRequest, projectId, repositoryPath)}
                  onChangeTab={onChangeTab}
                  pullRequest={pullRequest}
                  reviewState={reviewState}
                  readinessMessage={
                    closeError?.denied || mergeError?.denied
                      ? 'Permission is required to complete this action.'
                      : mergeError || closeError || detailError
                        ? 'Refresh this PR before relying on the previous checks.'
                        : readinessMessage
                  }
                />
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
                  rerunning={rerunning}
                  requiresRecheck={Boolean(conflictProgress?.requiresRecheck)}
                  onConflict={
                    pendingConflict && !terminal && !checksOutdated
                      ? () => {
                          reading.select({
                            path: pendingConflict.path,
                            field: conflictProgress?.pendingFields?.[pendingConflict.path],
                          });
                          onChangeTab('structured-diff');
                        }
                      : undefined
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
            ) : projectId ? (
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
                pullRequest={pullRequest}
                readOnly={terminal || !canEdit}
                finalizing={closing || merging}
                rerunning={rerunning}
                saveMergeDecision={saveMergeDecision}
              />
            ) : detailTab === tab.id ? (
              <StructuredDiffPanel
                applyingResolution={false}
                conflictResolved={conflictResolved}
                copied={copied}
                onApplyResolution={onApplyResolution}
                onCopy={() => {
                  void navigator.clipboard?.writeText('release_plan.rollout.branch');
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1200);
                }}
                pullRequest={pullRequest}
              />
            ) : null}
          </div>
        ))}
      </div>

      <footer className={detailStyles.footer} hidden={terminal && detailTab !== 'structured-diff'}>
        {terminal ? (
          <div className={detailStyles.footerSummary}>{readinessMessage}</div>
        ) : !canEdit ? (
          <div className={detailStyles.footerSummary}>
            Read-only access. Project edit permission is required to save choices, run checks, merge
            or close.
          </div>
        ) : (
          <PullRequestFinishActions
            key={JSON.stringify([reviewKey, detailTab])}
            number={pullRequest.number}
            source={pullRequest.sourceBranch}
            sourceId={pullRequest.sourceCommitId}
            target={pullRequest.targetBranch}
            targetId={pullRequest.targetBaseCommitId}
            busy={busy}
            closing={closing}
            merging={merging}
            error={closeError?.message ?? mergeError?.message ?? null}
            onVerifyError={onVerifyError}
            onRefresh={onRefresh}
            mergeAllowed={
              Boolean(ready) &&
              !detailError &&
              !mustFinishChanges &&
              (!projectId || revision !== undefined)
            }
            checkSummary={checkSummary}
            localOnly={Boolean(
              progress?.incompleteObject || progress?.schemaInvalid || saveState === 'error'
            )}
            verify={verifyVersions}
            onMerge={() => onMerge(revision)}
            onClose={onClose}
            recheck={
              canRecheck ? (
                <button
                  aria-label={draft || firstCheck ? checkAction : 'Rerun readiness'}
                  className={detailStyles.secondaryAction}
                  disabled={busy || mustFinishChanges}
                  onClick={onRerun}
                  type="button"
                >
                  <RefreshCw
                    aria-hidden="true"
                    className={rerunning ? 'animate-spin' : undefined}
                  />
                  {rerunning ? 'Checking…' : checkAction}
                </button>
              ) : null
            }
          >
            <span>
              {detailLoading
                ? 'Loading pull request details…'
                : detailTab === 'overview' && !terminal && !busy && !error
                  ? `${pullRequest.sourceBranch} → ${pullRequest.targetBranch}`
                  : readinessMessage}
            </span>
            {!terminal && saveState !== 'idle' ? (
              <small data-state={saveState}>
                {saveState === 'saving'
                  ? 'Saving decisions…'
                  : saveState === 'saved'
                    ? progress?.incompleteObject
                      ? 'Partial choices only on this page'
                      : progress?.requiresRecheck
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
            {!terminal && conflictProgress?.requiresRecheck && detailTab !== 'structured-diff' ? (
              <button type="button" onClick={() => onChangeTab('structured-diff')}>
                Review Schema and content
              </button>
            ) : null}
          </PullRequestFinishActions>
        )}
      </footer>
    </section>
  );
}

function OverviewPanel({
  authorLabel,
  reading,
  progress,
  outdated,
  resultHref,
  onChangeTab,
  pullRequest,
  reviewState,
  readinessMessage,
}: {
  onChangeTab: (tab: PullRequestDetailTab) => void;
  pullRequest: ProjectPullRequest;
  reviewState: MergeReviewLoadState;
  reading: PullRequestReading;
  authorLabel?: string;
  progress: MergeResolutionProgress | null;
  outdated: boolean;
  resultHref?: string;
  readinessMessage: string;
}) {
  const review = reviewState.review;
  const summary = review ? summarizeMergeReview(review) : null;
  const terminal = pullRequest.status === 'closed' || pullRequest.status === 'merged';
  const participants = [
    ['Author', authorLabel ?? pullRequest.author],
    ['Review owner', pullRequest.reviewOwner],
    ['Steward', pullRequest.steward],
    ['Linked work', pullRequest.linkedWork],
  ].filter(([, value]) => value);
  const { position } = reading;
  const firstConflict = review?.nodes.find((node) =>
    progress?.unresolvedPaths?.includes(node.path)
  );
  const openChange = (path: string, field?: string) => {
    reading.select({ path, field });
    onChangeTab('structured-diff');
  };
  const checks = pullRequest.checks ?? [];
  const passed = checks.filter((check) => check.status === 'passed').length;
  const readiness = (
    <section className={detailStyles.overviewSection}>
      <h2>{['merged', 'closed'].includes(pullRequest.status) ? 'Outcome' : 'Merge readiness'}</h2>
      <p>{readinessMessage}</p>
      {pullRequest.status === 'closed' && (
        <p className={detailStyles.muted}>This PR did not change {pullRequest.targetBranch}.</p>
      )}
      {!terminal && !outdated && progress && progress.unresolved > 0 ? (
        <button
          type="button"
          className={detailStyles.textButton}
          onClick={() =>
            firstConflict
              ? openChange(firstConflict.path, progress.pendingFields?.[firstConflict.path])
              : onChangeTab('structured-diff')
          }
        >
          {firstConflict ? 'Review conflicts' : 'Review changes'} <ArrowRight aria-hidden="true" />
        </button>
      ) : null}
      {resultHref && pullRequest.mergeCommitId && (
        <Link
          href={resultHref}
          title={pullRequest.mergeCommitId}
          className={detailStyles.textButton}
        >
          Result commit <code>{shortHash(pullRequest.mergeCommitId)}</code>
          <ArrowRight aria-hidden="true" />
        </Link>
      )}
    </section>
  );
  return (
    <div className={detailStyles.overviewGrid}>
      <div className={detailStyles.overviewMain}>
        {terminal && readiness}
        <section className={detailStyles.overviewSection}>
          <h2>Description</h2>
          <p className={!pullRequest.description ? detailStyles.muted : undefined}>
            {pullRequest.description || 'No description provided.'}
          </p>
        </section>
        <section className={detailStyles.overviewSection}>
          <div className={detailStyles.sectionHeading}>
            <h2>{terminal ? 'Reviewed changes' : 'Change summary'}</h2>
            {(!terminal || review) && (
              <button
                className={detailStyles.textButton}
                onClick={() => onChangeTab('structured-diff')}
                type="button"
              >
                {terminal ? 'View recorded changes' : position ? 'Continue review' : 'View changes'}{' '}
                <ArrowRight aria-hidden="true" />
              </button>
            )}
          </div>
          {summary && review ? (
            <>
              <p>
                {summary.nodes} changed node{summary.nodes === 1 ? '' : 's'} · {summary.fields}{' '}
                changed field{summary.fields === 1 ? '' : 's'}
              </p>
              <dl className={detailStyles.summaryStats}>
                <div>
                  <dt>Added</dt>
                  <dd>{summary.added}</dd>
                </div>
                <div>
                  <dt>Automatic</dt>
                  <dd>{summary.autoMerged}</dd>
                </div>
                <div>
                  <dt>{terminal ? 'Original conflicts' : 'Conflicts'}</dt>
                  <dd>{summary.conflicts}</dd>
                </div>
              </dl>
              {review.schema_merge?.changes.length || review.relations?.length ? (
                <div className={detailStyles.extraChanges}>
                  {review.schema_merge?.changes.length ? (
                    <span>Schema changes · {review.schema_merge.changes.length}</span>
                  ) : null}
                  {review.relations?.length ? (
                    <span>Relations in result · {review.relations.length}</span>
                  ) : null}
                </div>
              ) : null}
              {reading.total ? (
                <p className={detailStyles.resume}>
                  {reading.count} of {reading.total} {reading.unit} read · Only in this tab for
                  these versions
                </p>
              ) : null}
              {position ? (
                <p className={detailStyles.resume}>
                  Last viewed{' '}
                  <code>
                    {position.path.replaceAll('/', '.')}
                    {position.field !== undefined ? `.${position.field}` : ''}
                  </code>
                </p>
              ) : null}
              {review.nodes.length ? (
                <ul className={detailStyles.scopeList}>
                  {review.nodes.slice(0, 4).map((node) => {
                    const fields = changedSlots(node);
                    const path = node.path.replaceAll('/', '.');
                    return (
                      <li key={node.path}>
                        <button
                          type="button"
                          aria-label={`View changes in ${path}`}
                          onClick={() => openChange(node.path)}
                        >
                          <code>{path}</code>
                        </button>
                        <span>
                          {fields.slice(0, 3).map((slot) => (
                            <button
                              type="button"
                              key={slot.key}
                              data-conflict={(!terminal && slot.conflict) || undefined}
                              aria-label={`Review ${path}.${slot.key}`}
                              aria-description={
                                slot.conflict
                                  ? terminal
                                    ? 'Original conflict'
                                    : 'Conflicting edits'
                                  : undefined
                              }
                              onClick={() => openChange(node.path, slot.key)}
                            >
                              {slot.conflict && !terminal ? (
                                <CircleAlert size={13} aria-hidden="true" />
                              ) : null}
                              {slot.key}
                            </button>
                          ))}
                          {fields.length > 3 ? <span>+{fields.length - 3}</span> : null}
                        </span>
                        <span data-status={terminal ? undefined : node.status}>
                          {node.status === 'conflict'
                            ? terminal
                              ? 'Original conflict'
                              : 'Conflicting edits'
                            : node.status === 'source_only'
                              ? 'Source only'
                              : node.status === 'target_only'
                                ? 'Base only'
                                : 'Automatic'}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
              {review.nodes.length > 4 ? (
                <button
                  type="button"
                  className={detailStyles.textButton}
                  onClick={() => onChangeTab('structured-diff')}
                >
                  View all {review.nodes.length} nodes <ArrowRight aria-hidden="true" />
                </button>
              ) : null}
            </>
          ) : (
            <p className={detailStyles.muted}>
              {reviewState.loading
                ? 'Loading the merge comparison…'
                : reviewState.error
                  ? `Comparison unavailable: ${reviewState.error}`
                  : terminal
                    ? 'No historical comparison is available for this pull request.'
                    : 'A prepared merge comparison is not available yet.'}
            </p>
          )}
        </section>
        {!terminal && readiness}
      </div>
      <aside className={detailStyles.overviewAside}>
        <section className={detailStyles.overviewSection}>
          <div className={detailStyles.sectionHeading}>
            <h2>Participants</h2>
            <button
              type="button"
              onClick={() => onChangeTab('activity')}
              className={detailStyles.textButton}
            >
              View activity <ArrowRight aria-hidden="true" />
            </button>
          </div>
          <dl className={detailStyles.participants}>
            {participants.map(([name, value]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd title={name === 'Author' ? pullRequest.author : undefined}>{value}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section className={detailStyles.overviewSection}>
          <div className={detailStyles.sectionHeading}>
            <h2>
              {terminal
                ? pullRequest.status === 'merged'
                  ? 'Checks before merge'
                  : 'Checks before closure'
                : outdated
                  ? 'Previous checks'
                  : 'Recorded checks'}
            </h2>
            {checks.length ? (
              <span>
                {passed} of {checks.length} passed
              </span>
            ) : null}
          </div>
          {terminal &&
            checks.some(
              (item) => item.kind === 'conflict_resolution' && item.status === 'blocked'
            ) && (
              <p className={detailStyles.muted}>
                {pullRequest.status === 'merged'
                  ? 'The recorded check predates the final merge decision.'
                  : 'These results describe the comparison before this PR was closed.'}
              </p>
            )}
          {checks.length ? (
            <ul className={detailStyles.checkSummary}>
              {checks.map((check) => (
                <li key={check.id}>
                  <CheckIcon status={check.status} />
                  <span>{check.label}</span>
                  <span className={detailStyles.checkStatus} data-status={check.status}>
                    {CHECK_STATUS_LABELS[check.status]}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className={detailStyles.muted}>No readiness checks recorded.</p>
          )}
          <button
            className={detailStyles.textButton}
            onClick={() => onChangeTab('checks')}
            type="button"
          >
            View all checks <ArrowRight aria-hidden="true" />
          </button>
        </section>
      </aside>
    </div>
  );
}

function DetailLoadingState() {
  return (
    <div className="flex items-center gap-3 rounded-md border border-[var(--stroke-divider)] bg-[var(--surface-card)] p-5 text-sm text-[var(--text-secondary)]">
      <RefreshCw aria-hidden="true" className="h-4 w-4 animate-spin" />
      Loading pull request details...
    </div>
  );
}

interface PullRequestTreeRow {
  depth: number;
  feature: string;
  id: string;
  key: string;
  main: string;
  merged: string;
  path: string;
  status: 'same' | 'merged' | 'conflict';
  type: 'object' | 'string' | 'number' | 'boolean';
}

function StructuredDiffPanel({
  applyingResolution,
  conflictResolved,
  copied,
  onApplyResolution,
  onCopy,
  pullRequest,
}: {
  applyingResolution: boolean;
  conflictResolved: boolean;
  copied: boolean;
  onApplyResolution: (side: PullRequestConflictSide | null) => void;
  onCopy: () => void;
  pullRequest: ProjectPullRequest;
}) {
  const conflict = pullRequest.status === 'blocked' && !conflictResolved;
  const canEditMergedValue = pullRequest.status === 'blocked';
  const [selectedId, setSelectedId] = useState(conflict ? 'branch' : 'commit');
  const [choice, setChoice] = useState<PullRequestConflictSide | null>(null);
  const [editingMergedValue, setEditingMergedValue] = useState(false);
  const rows = useMemo<PullRequestTreeRow[]>(() => {
    const summary = pullRequest.diffSummary;
    return [
      {
        depth: 0,
        feature: 'object',
        id: 'root',
        key: 'release_plan',
        main: 'object',
        merged: 'object',
        path: 'release_plan',
        status: 'same',
        type: 'object',
      },
      {
        depth: 1,
        feature: 'object',
        id: 'summary',
        key: 'summary',
        main: 'object',
        merged: 'object',
        path: 'release_plan.summary',
        status: 'same',
        type: 'object',
      },
      {
        depth: 2,
        feature: pullRequest.title,
        id: 'title',
        key: 'title',
        main: pullRequest.title,
        merged: pullRequest.title,
        path: 'release_plan.summary.title',
        status: 'same',
        type: 'string',
      },
      {
        depth: 2,
        feature: pullRequest.description,
        id: 'description',
        key: 'description',
        main: pullRequest.description,
        merged: pullRequest.description,
        path: 'release_plan.summary.description',
        status: 'same',
        type: 'string',
      },
      {
        depth: 1,
        feature: 'object',
        id: 'rollout',
        key: 'rollout',
        main: 'object',
        merged: 'object',
        path: 'release_plan.rollout',
        status: 'same',
        type: 'object',
      },
      {
        depth: 2,
        feature: pullRequest.sourceBranch,
        id: 'branch',
        key: 'branch',
        main: pullRequest.targetBranch,
        merged:
          choice === 'main'
            ? pullRequest.targetBranch
            : conflict
              ? 'Choose value'
              : pullRequest.sourceBranch,
        path: 'release_plan.rollout.branch',
        status: conflict ? 'conflict' : 'merged',
        type: 'string',
      },
      {
        depth: 2,
        feature: shortHash(pullRequest.sourceCommitId),
        id: 'commit',
        key: 'revision',
        main: shortHash(pullRequest.targetBaseCommitId),
        merged: shortHash(pullRequest.sourceCommitId),
        path: 'release_plan.rollout.revision',
        status: 'merged',
        type: 'string',
      },
      {
        depth: 1,
        feature: 'object',
        id: 'requirements',
        key: 'requirements',
        main: 'object',
        merged: 'object',
        path: 'release_plan.requirements',
        status: 'same',
        type: 'object',
      },
      {
        depth: 2,
        feature: String(summary?.changedNodes ?? 0),
        id: 'changedNodes',
        key: 'changedNodes',
        main: '0',
        merged: String(summary?.changedNodes ?? 0),
        path: 'release_plan.requirements.changedNodes',
        status: 'merged',
        type: 'number',
      },
      {
        depth: 2,
        feature: String((pullRequest.checks ?? []).every((check) => check.status === 'passed')),
        id: 'checks',
        key: 'checksPassed',
        main: 'false',
        merged: String((pullRequest.checks ?? []).every((check) => check.status === 'passed')),
        path: 'release_plan.requirements.checksPassed',
        status: 'merged',
        type: 'boolean',
      },
    ];
  }, [choice, conflict, pullRequest]);
  const selected = rows.find((row) => row.id === selectedId) ?? rows[0];
  const showingChoices = selected.id === 'branch' && (conflict || editingMergedValue);
  const mergedCount = rows.filter((row) => row.status === 'merged').length;
  const conflictCount = rows.filter((row) => row.status === 'conflict').length;
  const passedChecks = (pullRequest.checks ?? []).filter(
    (check) => check.status === 'passed'
  ).length;

  return (
    <div className={detailStyles.changesLayout}>
      <section className={detailStyles.diffPanel}>
        <div className={detailStyles.diffToolbar}>
          <div>
            <span className={detailStyles.addedCount}>
              ＋ {pullRequest.diffSummary?.sourceRefs ?? 0} added
            </span>
            <span className={detailStyles.modifiedCount}>∿ {mergedCount} auto-merged</span>
            <span className={detailStyles.conflictCount}>! {conflictCount} conflict</span>
          </div>
          <div className={detailStyles.viewSwitch}>
            <button className={detailStyles.viewActive} type="button">
              Structure
            </button>
            <button type="button">YAML</button>
          </div>
        </div>
        <div className={detailStyles.treeWrap}>
          <table className={detailStyles.tree}>
            <colgroup>
              <col className={detailStyles.pathColumn} />
              <col />
              <col />
              <col />
            </colgroup>
            <thead>
              <tr>
                <th>Path</th>
                <th>
                  {pullRequest.targetBranch}
                  <code>@ {shortHash(pullRequest.targetBaseCommitId)}</code>
                </th>
                <th>
                  {pullRequest.sourceBranch}
                  <code>@ {shortHash(pullRequest.sourceCommitId)}</code>
                </th>
                <th>Merged result</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  className={cn(
                    row.id === selected.id && detailStyles.treeSelected,
                    row.status === 'conflict' && detailStyles.treeConflict
                  )}
                  key={row.id}
                  onClick={() => setSelectedId(row.id)}
                >
                  <td>
                    <span
                      className={detailStyles.treeField}
                      style={{ paddingLeft: row.depth * 22 }}
                    >
                      {row.type === 'object' ? (
                        <PhCaretDown aria-hidden="true" />
                      ) : (
                        <span style={{ width: 14, flex: 'none' }} />
                      )}
                      <span className={detailStyles.typeIcon} data-type={row.type}>
                        {row.type === 'object'
                          ? '{ }'
                          : row.type === 'number'
                            ? '123'
                            : row.type === 'boolean'
                              ? 'T/F'
                              : 'abc'}
                      </span>
                      <b>{row.key}</b>
                      <em>{row.type}</em>
                    </span>
                  </td>
                  <td title={row.main}>
                    {row.type !== 'object' && (
                      <span className={detailStyles.treeValue}>{row.main}</span>
                    )}
                  </td>
                  <td title={row.feature}>
                    {row.type !== 'object' && (
                      <span className={detailStyles.treeValue}>{row.feature}</span>
                    )}
                  </td>
                  <td title={row.merged}>
                    {row.status === 'merged' ? (
                      <PhCheckCircle
                        aria-hidden="true"
                        className={detailStyles.okIcon}
                        weight="fill"
                      />
                    ) : null}
                    {row.status === 'conflict' ? (
                      <PhTilde aria-hidden="true" className={detailStyles.warnIcon} weight="bold" />
                    ) : null}
                    {row.type !== 'object' && (
                      <span className={detailStyles.treeValue}>{row.merged}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className={detailStyles.previewBar}>
          <span>
            <PhFileText aria-hidden="true" />
            Merged result preview {conflict ? '(partial)' : ''}
          </span>
          <code>{selected.path}</code>
          <button type="button">View as YAML</button>
        </div>
      </section>

      <aside className={detailStyles.inspector}>
        <section className={detailStyles.inspectorCard}>
          <div className={detailStyles.inspectorHeader}>
            <h2>{showingChoices ? 'Selected conflict' : 'Selected change'}</h2>
            <button onClick={onCopy} type="button">
              <Copy aria-hidden="true" />
              {copied ? 'Copied' : 'Copy path'}
            </button>
          </div>
          <div className={detailStyles.inspectorBody}>
            <code className={detailStyles.selectedPath}>{selected.path}</code>
            <span
              className={showingChoices ? detailStyles.decisionBadge : detailStyles.changeBadge}
            >
              <PhTilde aria-hidden="true" />
              {showingChoices ? (choice ? 'Edit merged value' : 'Needs decision') : 'Modified'}
            </span>
            {showingChoices ? (
              <>
                <span className={detailStyles.fieldLabel}>Ancestor (base)</span>
                <div className={detailStyles.ancestorValue}>{pullRequest.targetBranch}</div>
                <div className={detailStyles.choiceGrid}>
                  <label className={choice === 'main' ? detailStyles.choiceActive : undefined}>
                    <input
                      aria-label="Keep main"
                      checked={choice === 'main'}
                      disabled={applyingResolution}
                      onChange={() => {
                        const next = choice === 'main' ? null : 'main';
                        setChoice(next);
                        setEditingMergedValue(false);
                        onApplyResolution(next);
                      }}
                      type="checkbox"
                    />
                    Keep main <code>{shortHash(pullRequest.targetBaseCommitId)}</code>
                    <strong>{selected.main}</strong>
                    <small>Use the current target value.</small>
                  </label>
                  <label className={choice === 'feature' ? detailStyles.choiceActive : undefined}>
                    <input
                      aria-label="Use feature"
                      checked={choice === 'feature'}
                      disabled={applyingResolution}
                      onChange={() => {
                        const next = choice === 'feature' ? null : 'feature';
                        setChoice(next);
                        setEditingMergedValue(false);
                        onApplyResolution(next);
                      }}
                      type="checkbox"
                    />
                    Use feature <code>{shortHash(pullRequest.sourceCommitId)}</code>
                    <strong>{selected.feature}</strong>
                    <small>Apply the proposed branch value.</small>
                  </label>
                </div>
              </>
            ) : (
              <div className={detailStyles.beforeAfter}>
                <div>
                  Before<span>{selected.main}</span>
                </div>
                <div>
                  After<span>{choice === 'main' ? selected.main : selected.feature}</span>
                </div>
              </div>
            )}
            <h3>Why / Source</h3>
            <div className={detailStyles.sourceRow}>
              <PhGitBranch aria-hidden="true" />
              <b>{pullRequest.targetBranch}</b>
              <code>{shortHash(pullRequest.targetBaseCommitId)}</code>
              <span>Current reviewed base.</span>
            </div>
            <div className={detailStyles.sourceRow}>
              <PhGitBranch aria-hidden="true" />
              <b>{pullRequest.sourceBranch}</b>
              <code>{shortHash(pullRequest.sourceCommitId)}</code>
              <span>{pullRequest.description}</span>
            </div>
            {canEditMergedValue && !showingChoices ? (
              <button
                className={detailStyles.editButton}
                onClick={() => {
                  setSelectedId('branch');
                  setEditingMergedValue(true);
                }}
                type="button"
              >
                <PencilLine aria-hidden="true" />
                Edit merged value
              </button>
            ) : null}
          </div>
        </section>
        <section className={detailStyles.checkCard}>
          <div className={detailStyles.checkHeader}>
            <PhCaretDown aria-hidden="true" />
            <b>Branch checks</b>
            <span>
              <PhCheckCircle aria-hidden="true" weight="fill" />
              {passedChecks} passed
            </span>
          </div>
          {(pullRequest.checks ?? []).slice(0, 3).map((check) => (
            <div className={detailStyles.compactCheck} key={check.id}>
              <CheckIcon status={check.status} />
              <span>
                <b>{check.label}</b>
                <small>{check.detail}</small>
              </span>
            </div>
          ))}
        </section>
      </aside>
    </div>
  );
}
